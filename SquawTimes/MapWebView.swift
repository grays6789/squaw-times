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

private enum LiftFeed: String, Sendable {
    case snowy = "https://snowyroads.app/api/v2/resort?destination=palisades"
    case snowlist = "https://snowlist.org/api/resorts/palisades-tahoe/queues"
    case palisades = "https://liftie.info/api/resort/palisades"
    case alpine = "https://liftie.info/api/resort/alpine"

    func payload(using session: URLSession) async -> Data? {
        guard let url = URL(string: rawValue) else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.httpShouldHandleCookies = false
        // Request revalidation. A cached provider response can already be
        // older than the app's validity window even on the first fetch.
        if self == .snowy { request.setValue("no-cache", forHTTPHeaderField: "Cache-Control") }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("KTTimes-iOS/1.0 (+https://github.com/grays6789/squaw-times)", forHTTPHeaderField: "User-Agent")
        let limit = self == .snowlist ? 64 * 1024 : 512 * 1024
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
            switch self {
            case .snowy: return MountainReport.filtered(data)
            case .snowlist: return SnowlistReport.filtered(data)
            case .palisades, .alpine: return data
            }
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

/// Decode and re-encode only these fields. The full response also includes unrelated
/// sections such as webcams and weather, which never cross into the web view.
private struct MountainReport: Codable {
    struct Lift: Codable { let Id: Int; let Status: String }
    struct Trail: Codable { let Name: String; let Status: String }
    struct Area: Codable { let Name: String; let Lifts: [Lift]; let Trails: [Trail] }
    struct Powder: Codable { let MountainAreas: [Area] }
    struct Freshness: Codable { let state: String; let lastSuccessAt: String; let sourceStale: Bool }
    struct Lifts: Codable { let freshness: Freshness }
    struct Resort: Codable {
        let destinationKey: String
        let mtnPowderFetchedAt: String
        let mtnPowder: Powder
        let lifts: Lifts
    }
    struct Resorts: Codable { let palisades: Resort }
    let resorts: Resorts

    static func filtered(_ data: Data, now: Date = Date()) -> Data? {
        guard let report = try? JSONDecoder().decode(Self.self, from: data) else { return nil }
        let source = report.resorts.palisades
        let state = source.lifts.freshness
        let areas = source.mtnPowder.MountainAreas
        guard source.destinationKey == "palisades", state.state == "live", !state.sourceStale,
              freshObservation(state.lastSuccessAt, now: now),
              freshObservation(source.mtnPowderFetchedAt, now: now),
              areas.count <= 50, areas.contains(where: { !$0.Lifts.isEmpty }),
              areas.allSatisfy({ $0.Lifts.count <= 100 && $0.Trails.count <= 500 })
        else { return nil }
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
        coordinator.recorder.setQueueSharing("", enabled: false)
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
        private var lookupID: UUID?
        private var fallbackStarted = false
        private var lookups: [LiftFeed: Task<Void, Never>] = [:]
        private var replies: [String: Any] = [:]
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
            setQueueSharing: (host, enabled) => send('setQueueSharing', {host, enabled}),
            getLiftAlerts: host => send('getLiftAlerts', {host}),
            setLiftAlerts: (host, enabled) => send('setLiftAlerts', {host, enabled}),
            start: () => send('start'),
            pause: () => send('pause'),
            resume: () => send('resume'),
            stop: () => send('stop'),
            latest: () => send('latest'),
            exportGPX: () => send('exportGPX'),
            openRecorder: () => send('openRecorder'),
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
                recorder.setQueueSharing(body["host"] as? String ?? "", enabled: body["enabled"] as? Bool == true)
            case "getLiftAlerts", "setLiftAlerts", "removeBoardToken":
                guard let host = body["host"] as? String, BoardCredentials.accepts(host) else { return }
                if action == "removeBoardToken" {
                    recorder.setQueueSharing("", enabled: false)
                    LiftAlerts.shared.disconnect(host)
                }
                else if action == "getLiftAlerts" { LiftAlerts.shared.status(host) }
                else if let enabled = body["enabled"] as? Bool { LiftAlerts.shared.set(host, enabled: enabled) }
            case "saveBoardToken", "openBoardToken":
                let host = body["host"] as? String ?? ""
                let token = body["token"] as? String ?? ""
                handleCredential(action: action, host: host, token: token)
            case "start", "resume": hasListeners = true; recorder.start()
            case "pause": recorder.pause()
            case "stop": recorder.stop()
            case "latest": hasListeners = true; stateChanged(); fixesAvailable()
            case "exportGPX": recorder.export(nil)
            case "openRecorder": recorder.showRecorder = true
            case "share":
                if let name = body["name"] as? String, let text = body["text"] as? String {
                    recorder.shareFile(name: name, text: text)
                }
            case "importGPX": recorder.showImport = true
            default: break
            }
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

        // The caller supplies no URLs, headers or payload. Reserve eight seconds for
        // the concurrent fallback and two seconds for delivery to the page.
        private func requestLifts() {
            guard lookupID == nil else { return }
            let id = UUID()
            lookupID = id
            let start = DispatchTime.now()
            fetch(.snowy, id: id)
            fetch(.snowlist, id: id)
            DispatchQueue.main.asyncAfter(deadline: start + 5) { [weak self] in
                guard let self, self.lookupID == id,
                      let queued = self.lookups.removeValue(forKey: .snowlist) else { return }
                queued.cancel()
                if self.lookups.isEmpty { self.finishLifts(id) }
            }
            DispatchQueue.main.asyncAfter(deadline: start + 6) { [weak self] in
                self?.beginLiftie(id)
            }
            DispatchQueue.main.asyncAfter(deadline: start + 14) { [weak self] in
                self?.finishLifts(id)
            }
        }

        private func beginLiftie(_ id: UUID) {
            // Race a slow primary against the fallback. The six-second
            // deadline should never discard a valid report arriving later.
            guard lookupID == id, lookups[.snowy] != nil, !fallbackStarted else { return }
            fallbackStarted = true
            fetch(.palisades, id: id)
            fetch(.alpine, id: id)
        }

        private func fetch(_ feed: LiftFeed, id: UUID) {
            let session = Self.liftSession
            lookups[feed] = Task<Void, Never> { @MainActor [weak self] in
                let payload = await feed.payload(using: session)
                guard !Task.isCancelled else { return }
                self?.accept(payload, from: feed, id: id)
            }
        }

        private func accept(_ payload: Data?, from feed: LiftFeed, id: UUID) {
            guard lookupID == id, lookups[feed] != nil else { return }
            let report = payload.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            switch feed {
            case .snowy:
                if let report {
                    replies["snowy"] = report
                    for source in [LiftFeed.palisades, .alpine] {
                        lookups.removeValue(forKey: source)?.cancel()
                        replies.removeValue(forKey: source == .palisades ? "palisades" : "alpine")
                    }
                } else {
                    beginLiftie(id)
                }
            case .snowlist:
                if let report { replies["snowlist"] = report }
            case .palisades, .alpine:
                if let report { replies[feed == .palisades ? "palisades" : "alpine"] = report }
            }
            lookups.removeValue(forKey: feed)
            if lookups.isEmpty { finishLifts(id) }
        }

        private func finishLifts(_ id: UUID) {
            guard lookupID == id else { return }
            var reports = replies
            if reports["snowy"] == nil {
                reports["palisades"] = replies["palisades"] ?? NSNull()
                reports["alpine"] = replies["alpine"] ?? NSNull()
            }
            cancelLifts()
            emit("squaw-lifts", detail: reports)
        }

        func cancelLifts() {
            lookupID = nil
            fallbackStarted = false
            lookups.values.forEach { $0.cancel() }
            lookups.removeAll()
            replies.removeAll()
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            cursor = 0
            sessionID = nil
            flushing = false
            stateChanged()
            fixesAvailable()
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            recorder.setQueueSharing("", enabled: false)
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
            let state: [String: Any] = [
                "status": recorder.status, "message": recorder.note, "samples": recorder.points.count,
                "start": (recorder.today?.start.timeIntervalSince1970 ?? 0) * 1000,
                "session": recorder.today?.id.uuidString ?? ""
            ]
            emit("squaw-state", detail: state)
        }

        func imported(name: String, text: String) { emit("squaw-gpx", detail: ["name": name, "text": text]) }

        private func emit(_ name: String, detail: [String: Any]) {
            guard ready || name == "squaw-lifts" || name == "squaw-token" || name == "squaw-alerts", let web else { return }
            web.callAsyncJavaScript(
                "window.dispatchEvent(new CustomEvent(eventName, {detail}));",
                arguments: ["eventName": name, "detail": detail], in: nil, in: .page, completionHandler: nil
            )
        }

        /// Only feed JS while foregrounded. A suspended WebKit process can catch up from the native log.
        func fixesAvailable() {
            guard ready, hasListeners, !flushing, let web, UIApplication.shared.applicationState == .active,
                  let day = recorder.today, !recorder.points.isEmpty else { return }
            if sessionID != day.id { cursor = 0; sessionID = day.id }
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
                if self.sessionID == day.id { self.cursor = limit }
                self.fixesAvailable()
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
