import Foundation
import JavaScriptCore
import UIKit

/// Used on the main thread only.
private final class ExtraTime {
    private var id = UIBackgroundTaskIdentifier.invalid
    init() {
        id = UIApplication.shared.beginBackgroundTask { [weak self] in self?.end() }
    }
    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

/// WebKit can be suspended while the phone is locked. Run the same bundled
/// detector on native Core Location events, with no web or network access in
/// the JS context. Its only output is a narrow, explicitly selected summary.
/// The recorder and this object run on the main run loop.
final class QueueSharing {
    private var sharing: Sharing?
    private var recording: String?
    private var invitation: String?
    private var processor: JSValue?
    private var transmission: Task<Void, Never>?
    private var confirmed: String?
    private var revision = UUID()
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 12
        return URLSession(configuration: config, delegate: GroupEndpoint(), delegateQueue: nil)
    }()

    /// Keep the invitation in memory only for the current opt-in recording.
    func enable(_ sharing: Sharing, recording: String?) {
        clear()
        let host = sharing.host
        guard BoardCredentials.accepts(host) else { return }
        self.sharing = sharing
        self.recording = recording
        let current = revision
        BoardCredentials.queue.async { [weak self] in
            let key = BoardCredentials.open(host)
            DispatchQueue.main.async { [weak self] in
                guard let self, self.revision == current else { return }
                guard key.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
                    self.clear()
                    return
                }
                self.invitation = key
            }
        }
    }

    func pause() {
        transmission?.cancel()
        transmission = nil
        processor = nil
        confirmed = nil
    }

    func clear() {
        pause()
        revision = UUID()
        sharing = nil
        recording = nil
        invitation = nil
    }

    private func makeProcessor() -> JSValue? {
        guard let engine = Bundle.main.url(forResource: "engine", withExtension: "js", subdirectory: "Web"),
              let map = Bundle.main.url(forResource: "mountain", withExtension: "json", subdirectory: "Web"),
              let code = try? String(contentsOf: engine, encoding: .utf8),
              let geometry = try? String(contentsOf: map, encoding: .utf8),
              let context = JSContext() else { return nil }
        context.evaluateScript(code)
        guard context.exception == nil,
              let result = context.evaluateScript(Self.program)?.call(withArguments: [geometry, [
                  "waits": sharing?.waits == true,
                  "passes": sharing?.passes == true && recording != nil,
                  "recording": recording ?? ""
              ] as [String: Any]]),
              !result.isUndefined, context.exception == nil else { return nil }
        return result
    }

    /// Foreground locations only prime the detector. WebKit handles foreground
    /// contributions. Restrict every native request to the paired server.
    /// `history` holds the day's earlier fixes, for sharing that starts partway
    /// through or carries on after iOS restarted the app.
    func receive(_ point: TrackPoint, background: Bool, history: [TrackPoint]) {
        guard sharing != nil else { return }
        if processor == nil {
            processor = makeProcessor()
            if processor == nil { clear(); return }
            var last: TrackPoint?
            let earlier: [[String: Any]] = history.map { point in
                var item = point.bridgeValue
                if let last, last.segment != point.segment { item["break"] = true }
                last = point
                return item
            }
            if !earlier.isEmpty { processor?.invokeMethod("load", withArguments: [earlier]) }
        }
        let now = background && invitation != nil ? Date().timeIntervalSince1970 * 1000 : 0
        var item = point.bridgeValue
        if let last = history.last, last.segment != point.segment { item["break"] = true }
        guard let result = processor?.call(withArguments: [item, now]), background,
              let summary = Self.text(result), summary != confirmed,
              let request = request(for: summary) else { return }
        let client = session, expected = revision
        transmission = Task { @MainActor [weak self, request] in
            guard !Task.isCancelled, self?.revision == expected else { return }
            // Subsequent fixes retry a failure while the observations are fresh.
            guard await Self.deliver(request, client), let self,
                  !Task.isCancelled, self.revision == expected else { return }
            self.confirmed = summary
            self.processor?.invokeMethod("confirm", withArguments: [summary])
        }
    }

    /// The day is over. Send the last run too, then forget the invitation. With the
    /// app open the page does this itself.
    func finish(background: Bool) {
        defer { clear() }
        guard background, invitation != nil, let processor,
              let result = processor.invokeMethod("finish", withArguments: [Date().timeIntervalSince1970 * 1000]),
              let summary = Self.text(result), let request = request(for: summary) else { return }
        let client = session
        // GPS is off now, so ask iOS for the few seconds this takes.
        let extra = ExtraTime()
        Task { @MainActor in
            _ = await Self.deliver(request, client)
            extra.end()
        }
    }

    private static func text(_ value: JSValue) -> String? {
        guard value.isString, let text = value.toString(), !text.isEmpty,
              text.utf8.count < 240 * 1024 else { return nil }
        return text
    }

    private func request(for summary: String) -> URLRequest? {
        guard let host = sharing?.host, let invitation,
              let url = URL(string: "https://" + host + "/api/board") else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer " + invitation, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(summary.utf8)
        return request
    }

    private static func deliver(_ request: URLRequest, _ client: URLSession) async -> Bool {
        guard let (bytes, response) = try? await client.bytes(for: request) else { return false }
        bytes.task.cancel()
        guard let http = response as? HTTPURLResponse else { return false }
        return (200...299).contains(http.statusCode)
    }

    static let program = """
    (json, options = {}) => {
      const mountain = JSON.parse(json), trails = mountain.trails || [];
      const {waits: shareWaits = true, passes: sharePasses = false, recording} = options;
      const first = new Map(), aliases = new Map();
      for (const {id, name, side} of trails) {
        const key = side + '/' + name;
        if (!first.has(key)) first.set(key, id);
        aliases.set(id, first.get(key));
      }
      const canonical = id => aliases.get(id) || id;
      let tracker = new SkiEngine(mountain), last = 0, lastPasses = 0, delivered = '', wasQueued = false;
      const report = (now, ending) => {
        const q = tracker.summary(), {queue, ascents, waits} = q, body = {};
        if (shareWaits) {
          if (!ending && queue && !queue.partial && !queue.personal && queue.quality >= 0.65 && queue.seconds >= 20 &&
              queue.seconds <= 5400 && now - queue.end < 90000) {
            const {liftId, start, end, seconds, quality, partial} = queue;
            body.queue = {liftId, start, end, seconds, quality, partial};
            if (queue.stalled === true) body.queue.stalled = true;
            else if (queue.advancing === true) body.queue.advancing = true;
          } else if (wasQueued) body.queue = null;
          wasQueued = !!body.queue;
          const proof = ascents[ascents.length - 1];
          const measured = waits[waits.length - 1];
          // Retry for a short time during intermittent coverage. The original
          // observation time is immutable so a retry cannot add a vote.
          if (measured?.verified && measured.accepted && !measured.partial && !measured.personal &&
              now - measured.end < (measured.liftId === 'l-base-to-base-alpine' ? 480000 : 240000)) {
            const {liftId, end, seconds, quality} = measured;
            body.waits = [{liftId, end, seconds, quality, method:'gps'}];
          }
          if (proof && now - proof.observedAt < 240000) {
            const {liftId, boardedAt, observedAt, riseM, progressM, durationSec, quality, queueSec} = proof;
            body.ascents = [{liftId, boardedAt, observedAt, riseM, progressM, durationSec, quality, queueSec}];
          }
        }
        // Counts for the whole day so far. Repeating them adds nothing, so a
        // missed upload is made up by the next one.
        if (sharePasses && (ending || q.state !== 'ski' && now - lastPasses >= 120000)) {
          const {date} = SkiEngine.clock(now);
          const hits = SkiEngine.passes(q, canonical).filter(h => h.date === date);
          if (hits.length && JSON.stringify(hits) !== delivered) {
            lastPasses = now;
            body.hits = hits;
            body.recording = recording;
          }
        }
        return Object.keys(body).length ? JSON.stringify(body) : '';
      };
      const step = (fix, now) => {
        if (!tracker.add(fix)) return '';
        // Longer than any ski day. Only guards against running out of memory.
        if (tracker.points.length > 60000) {
          tracker = new SkiEngine(mountain, tracker.points.filter(p => p.t >= fix.t - 6000000));
        }
        if (!now || now < fix.t || now - fix.t > 30000 || now - last < 20000) return '';
        last = now;
        return report(now, false);
      };
      step.load = fixes => { for (const fix of fixes) tracker.add(fix); };
      step.confirm = text => {
        const {hits} = JSON.parse(text);
        if (hits) delivered = JSON.stringify(hits);
      };
      step.finish = now => report(now, true);
      return step;
    }
    """
}
