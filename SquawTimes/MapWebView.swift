import Foundation
import SwiftUI
import WebKit
import UIKit

/// Only the original public endpoints may receive a request, including on redirects.
private final class LiftEndpointDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private enum ForecastFeed {
    static func payload(using session: URLSession) async -> Data? {
        guard let url = URL(string: "https://snowlist.org/api/resorts/palisades-tahoe/queues") else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.httpShouldHandleCookies = false
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("KTTimes-iOS/1.0 (+https://github.com/grays6789/squaw-times)", forHTTPHeaderField: "User-Agent")
        let limit = 64 * 1024
        do {
            let (bytes, response) = try await session.bytes(for: request)
            defer { bytes.task.cancel() }
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  response.expectedContentLength <= Int64(limit) else { return nil }
            // Enforce the same limit even with compression or no Content-Length.
            var data = Data()
            for try await byte in bytes {
                guard !Task.isCancelled, data.count < limit else { return nil }
                data.append(byte)
            }
            return SnowlistReport.filtered(data)
        } catch {
            return nil
        }
    }
}

private func freshObservation(_ stamp: String, now: Date) -> Bool {
    let precise = ISO8601DateFormatter()
    precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let observed = precise.date(from: stamp) ?? ISO8601DateFormatter().date(from: stamp)
    else { return false }
    return (-30.0..<900.0).contains(now.timeIntervalSince(observed))
}

/// Forecasts are separate from operating status and timed waits. Never pass the
/// provider's status HTML, free-form labels or other response fields to WebKit.
private struct SnowlistReport: Codable {
    struct Lift: Codable {
        let id: Int
        let minutes: Double?
        let model: Double?
        let source: String?
        let windHold: Bool?

        var valid: Bool {
            guard (1...9_007_199_254_740_991).contains(id) else { return false }
            if let minutes, !(0.0...180.0).contains(minutes) { return false }
            if let model, !(0.0...180.0).contains(model) { return false }
            if let source, source.range(of: #"^[a-zA-Z][a-zA-Z0-9_-]{0,31}$"#, options: .regularExpression) == nil {
                return false
            }
            return true
        }
    }
    struct Queues: Codable {
        let at: String
        let open: Bool
        let simulated: Bool
        let lifts: [Lift]
    }
    let queues: Queues

    static func filtered(_ data: Data, now: Date = Date()) -> Data? {
        guard let report = try? JSONDecoder().decode(Self.self, from: data) else { return nil }
        let q = report.queues
        guard q.open, !q.simulated, freshObservation(q.at, now: now),
              (1...130).contains(q.lifts.count),
              q.lifts.allSatisfy({ $0.valid }),
              Set(q.lifts.map { $0.id }).count == q.lifts.count,
              q.lifts.contains(where: { $0.minutes != nil || $0.model != nil }) else { return nil }
        return try? JSONEncoder().encode(report)
    }
}

struct MapWebView: UIViewRepresentable {
    let recorder: Recorder
    let index: URL

    func makeCoordinator() -> Coordinator { Coordinator(recorder: recorder) }

    func makeUIView(context: Context) -> WKWebView {
        let options = WKWebViewConfiguration()
        let userContent = options.userContentController
        userContent.addUserScript(WKUserScript(source: Coordinator.script,
                                              injectionTime: .atDocumentStart,
                                              forMainFrameOnly: true))
        userContent.add(context.coordinator, name: "squaw")
        let view = WKWebView(frame: .zero, configuration: options)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.scrollView.bounces = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.overrideUserInterfaceStyle = .light
        view.isOpaque = true
        view.backgroundColor = .white
        context.coordinator.web = view
        LiftAlerts.shared.report = { [weak coordinator = context.coordinator] host, enabled, ok, message in
            coordinator?.alertResult(host, enabled: enabled, ok: ok, message: message)
        }
        LiftAlerts.shared.restore()
        recorder.sink = context.coordinator
        view.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "squaw")
        view.navigationDelegate = nil
        view.uiDelegate = nil
        coordinator.recorder.sink = nil
        coordinator.cancelLifts()
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, RecorderSink {
        weak var web: WKWebView?
        let recorder: Recorder
        private var ready = false
        private var hasListeners = false
        private var sessionID: UUID?
        private var cursor = 0
        private var flushing = false
        /// The recording the page knows is under way. It must get every fix before it hears the end.
        private var openSession: UUID?
        private var endPending = false
        private var forecastTask: Task<Void, Never>?
        private static let liftSession: URLSession = {
            let config = URLSessionConfiguration.ephemeral
            config.httpShouldSetCookies = false
            config.httpCookieAcceptPolicy = .never
            config.httpCookieStorage = nil
            config.urlCredentialStorage = nil
            config.urlCache = nil
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            config.waitsForConnectivity = false
            config.timeoutIntervalForRequest = 8
            config.timeoutIntervalForResource = 10
            return URLSession(configuration: config, delegate: LiftEndpointDelegate(), delegateQueue: nil)
        }()

        init(recorder: Recorder) { self.recorder = recorder }

        static let script = """
        (() => {
          const send = (action, extras = {}) =>
            window.webkit.messageHandlers.squaw.postMessage({action, ...extras});
          const api = Object.freeze({
            lifts: () => send('lifts'),
            saveBoardToken: (host, token) => send('saveBoardToken', {host, token}),
            openBoardToken: host => send('openBoardToken', {host}),
            removeBoardToken: host => send('removeBoardToken', {host}),
            joinCommunity: host => send('joinCommunity', {host}),
            setQueueSharing: (host, waits, passes) => send('setQueueSharing', {host, waits, passes}),
            getLiftAlerts: host => send('getLiftAlerts', {host}),
            setLiftAlerts: (host, enabled) => send('setLiftAlerts', {host, enabled}),
            start: () => send('start'),
            pause: () => send('pause'),
            resume: () => send('resume'),
            stop: () => send('stop'),
            setAutoStart: (enabled, host, waits, passes) => send('setAutoStart', {enabled, host, waits, passes}),
            openSettings: () => send('openSettings'),
            latest: () => send('latest'),
            exportGPX: () => send('exportGPX'),
            openRecorder: () => send('openRecorder'),
            removeRecording: id => send('removeRecording', {id: String(id)}),
            importGPX: () => send('importGPX'),
            share: (name,text) => send('share', {name:String(name), text:String(text)})
          });
          Object.defineProperty(window,'SquawNative',{value:api});
        })();
        """

        private func isLocalMap(_ url: URL?) -> Bool {
            guard let url, url.isFileURL,
                  let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") else {
                return false
            }
            return url.resolvingSymlinksInPath().path == index.resolvingSymlinksInPath().path
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.webView === web,
                  isLocalMap(message.frameInfo.request.url ?? web?.url),
                  let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
            switch action {
            case "lifts": requestLifts()
            case "setQueueSharing":
                recorder.setSharing(sharing(body))
            case "getLiftAlerts", "setLiftAlerts", "removeBoardToken":
                guard let host = body["host"] as? String, BoardCredentials.accepts(host) else { return }
                if action == "removeBoardToken" {
                    recorder.forgetSharing()
                    LiftAlerts.shared.disconnect(host)
                }
                else if action == "getLiftAlerts" { LiftAlerts.shared.status(host) }
                else if let enabled = body["enabled"] as? Bool { LiftAlerts.shared.set(host, enabled: enabled) }
            case "joinCommunity":
                let host = body["host"] as? String ?? ""
                Task { @MainActor [weak self] in
                    let result = await CommunityJoin.join(host)
                    guard let self, self.isLocalMap(self.web?.url) else { return }
                    switch result {
                    case .success(let token): self.emit("squaw-join", detail: ["host": host, "token": token, "error": ""])
                    case .failure(let reason): self.emit("squaw-join", detail: ["host": host, "token": "", "error": reason.rawValue])
                    }
                }
            case "saveBoardToken", "openBoardToken":
                let host = body["host"] as? String ?? ""
                let token = body["token"] as? String ?? ""
                handleCredential(action: action, host: host, token: token)
            case "start", "resume": hasListeners = true; recorder.start()
            case "pause": recorder.pause()
            case "stop": recorder.stop()
            case "setAutoStart":
                if let enabled = body["enabled"] as? Bool { hasListeners = true; recorder.setAutoStart(enabled, sharing: sharing(body)) }
            case "openSettings":
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            case "latest": hasListeners = true; stateChanged(); fixesAvailable()
            case "exportGPX": recorder.export(nil)
            case "openRecorder": recorder.showRecorder = true
            case "removeRecording":
                if let id = body["id"] as? String { recorder.remove(id: id) }
            case "share":
                if let name = body["name"] as? String, let text = body["text"] as? String {
                    recorder.shareFile(name: name, text: text)
                }
            case "importGPX": recorder.showImport = true
            default: break
            }
        }

        private func sharing(_ body: [String: Any]) -> Sharing? {
            Sharing(host: body["host"] as? String ?? "", waits: body["waits"] as? Bool == true,
                    passes: body["passes"] as? Bool == true)
        }

        func alertResult(_ host: String, enabled: Bool, ok: Bool, message: String) {
            guard isLocalMap(web?.url) else { return }
            emit("squaw-alerts", detail: ["host": host, "enabled": enabled, "ok": ok, "message": message])
        }

        private func handleCredential(action: String, host: String, token: String) {
            BoardCredentials.queue.async { [weak self] in
                let result = action == "saveBoardToken"
                    ? BoardCredentials.save(token, host: host)
                    : BoardCredentials.open(host)
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.isLocalMap(self.web?.url) else { return }
                    self.emit("squaw-token", detail: ["host": host, "token": result])
                }
            }
        }

        // The app only asks Snowlist for forecasts. Icecoast credentials stay on the Worker.
        private func requestLifts() {
            guard forecastTask == nil else { return }
            let session = Self.liftSession
            forecastTask = Task<Void, Never> { @MainActor [weak self] in
                let payload = await ForecastFeed.payload(using: session)
                guard !Task.isCancelled, let self else { return }
                self.forecastTask = nil
                let report = payload.flatMap { try? JSONSerialization.jsonObject(with: $0) }
                self.emit("squaw-lifts", detail: ["snowlist": report ?? NSNull()])
            }
        }

        func cancelLifts() {
            forecastTask?.cancel()
            forecastTask = nil
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            cursor = 0
            sessionID = nil
            openSession = nil
            endPending = false
            flushing = false
            stateChanged()
            fixesAvailable()
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // The day keeps the skier's choice. iOS often ends this process in a
            // pocket, and sharing carries on natively.
            cancelLifts()
            ready = false
            hasListeners = false
            webView.reload()
        }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            recorder.showRecorder = true
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) { recorder.showRecorder = true }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if url.isFileURL, let home = Bundle.main.resourceURL?.appendingPathComponent("Web"),
               url.resolvingSymlinksInPath().path.hasPrefix(home.resolvingSymlinksInPath().path + "/") {
                if action.navigationType == .linkActivated && url.lastPathComponent == "mountain.json" {
                    decisionHandler(.cancel)
                    do {
                        let text = try String(contentsOf: url, encoding: .utf8)
                        recorder.shareFile(name: "mountain.json", text: text)
                    } catch { recorder.alertMessage = error.localizedDescription }
                    return
                }
                decisionHandler(isLocalMap(url) ? .allow : .cancel)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated, url.scheme == "https" {
                    UIApplication.shared.open(url)
                }
            }
        }

        func stateChanged() {
            guard ready, hasListeners, UIApplication.shared.applicationState == .active else { return }
            if recorder.today != nil {
                openSession = recorder.sessionID
                endPending = false
            } else if openSession != nil {
                if openSession == recorder.sessionID,
                   sessionID != openSession || cursor < recorder.points.count, !recorder.points.isEmpty {
                    endPending = true
                    fixesAvailable()
                    return
                }
                if let id = openSession { recorder.markSeen(id) }
                openSession = nil
                endPending = false
            } else if let day = recorder.loadUnseenDay() {
                // Replay it as a paused recording. The page saves it once every fix has arrived.
                openSession = day.id
                sessionID = nil
                endPending = true
                emitState(status: "paused", day: day)
                fixesAvailable()
                return
            }
            emitState(status: recorder.status, day: recorder.today)
        }

        private func emitState(status: String, day: SkiDay?) {
            let state: [String: Any] = [
                "status": status, "message": recorder.note, "samples": recorder.points.count,
                "start": (day?.start.timeIntervalSince1970 ?? 0) * 1000,
                "session": day?.id.uuidString ?? "",
                "auto": day?.auto == true,
                "recording": day?.passKey ?? "",
                "sharing": ["waits": day?.sharing?.waits == true, "passes": day?.sharing?.passes == true],
                "discarded": recorder.discarded?.uuidString ?? "",
                "autoStart": ["enabled": recorder.autoStart, "access": recorder.locationAccess,
                              "waits": recorder.autoSharing?.waits == true,
                              "passes": recorder.autoSharing?.passes == true] as [String: Any]
            ]
            emit("squaw-state", detail: state)
        }

        func imported(name: String, text: String) { emit("squaw-gpx", detail: ["name": name, "text": text]) }

        private func emit(_ name: String, detail: [String: Any]) {
            guard ready || name == "squaw-lifts" || name == "squaw-token" || name == "squaw-join" || name == "squaw-alerts", let web else { return }
            web.callAsyncJavaScript(
                "window.dispatchEvent(new CustomEvent(eventName, {detail}));",
                arguments: ["eventName": name, "detail": detail], in: nil, in: .page, completionHandler: nil
            )
        }

        /// Only feed JS while foregrounded. A suspended WebKit process can catch up from the native log.
        func fixesAvailable() {
            guard ready, hasListeners, !flushing, let web, UIApplication.shared.applicationState == .active,
                  let current = recorder.sessionID, recorder.today != nil || endPending,
                  !recorder.points.isEmpty else { return }
            if sessionID != current { cursor = 0; sessionID = current }
            guard cursor < recorder.points.count else { return }
            let limit = min(cursor + 120, recorder.points.count)
            let recovering = !recorder.running
            let batch: [[String: Any]] = (cursor..<limit).map { i in
                let value = recorder.points[i]
                var item = value.bridgeValue
                if recovering { item["recovered"] = true }
                if i > 0 && value.segment != recorder.points[i-1].segment { item["break"] = true }
                return item
            }
            flushing = true
            web.callAsyncJavaScript(
                """
                for (const detail of positions) {
                    window.dispatchEvent(new CustomEvent('squaw-gps', {detail}));
                }
                return positions.length;
                """, arguments: ["positions": batch], in: nil, in: .page
            ) { [weak self] result in
                guard let self else { return }
                self.flushing = false
                guard case .success = result else { return }
                if self.sessionID == current { self.cursor = limit }
                if self.endPending && self.cursor >= self.recorder.points.count { self.stateChanged() }
                else { self.fixesAvailable() }
            }
        }

        private func presenter(_ webView: WKWebView) -> UIViewController? {
            var result = webView.window?.rootViewController
            while let next = result?.presentedViewController { result = next }
            return result
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
            guard let vc = presenter(webView) else { completionHandler(); return }
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            vc.present(alert, animated: true)
        }
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
            guard let vc = presenter(webView) else { completionHandler(false); return }
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            vc.present(alert, animated: true)
        }
    }
}
