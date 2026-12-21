import Foundation
import JavaScriptCore

/// WebKit can be suspended while the phone is locked. Run the same bundled
/// detector on native Core Location events, with no web or network access in
/// the JS context. Its only output is a narrow, explicitly selected summary.
/// The recorder and this object run on the main run loop.
final class QueueSharing {
    private var host: String?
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
    /// Reading it at the start allows the Keychain item to stay WhenUnlocked.
    func enable(_ host: String) {
        clear()
        guard BoardCredentials.accepts(host) else { return }
        self.host = host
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
        host = nil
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
              let result = context.evaluateScript(Self.program)?.call(withArguments: [geometry]),
              !result.isUndefined, context.exception == nil else { return nil }
        return result
    }

    /// Foreground locations only prime the detector. WebKit handles foreground
    /// contributions. Restrict every native request to the paired server.
    func receive(_ point: TrackPoint, background: Bool) {
        guard let host else { return }
        if processor == nil {
            processor = makeProcessor()
            if processor == nil { clear(); return }
        }
        let now = background && invitation != nil ? Date().timeIntervalSince1970 * 1000 : 0
        guard let result = processor?.call(withArguments: [point.bridgeValue, now]),
              result.isString, let summary = result.toString(), !summary.isEmpty,
              summary.utf8.count < 4096, summary != confirmed, background, let invitation,
              let url = URL(string: "https://" + host + "/api/board") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer " + invitation, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(summary.utf8)
        let client = session, expected = revision
        transmission = Task { @MainActor [weak self, request] in
            guard !Task.isCancelled, self?.revision == expected else { return }
            do {
                let (bytes, response) = try await client.bytes(for: request)
                defer { bytes.task.cancel() }
                guard let self, !Task.isCancelled, self.revision == expected,
                      let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode)
                else { return }
                self.confirmed = summary
            } catch {
                // Subsequent fixes retry only while the observations are fresh.
            }
        }
    }

    static let program = """
    json => {
      const mountain = { lifts: JSON.parse(json).lifts };
      let tracker = new SkiEngine(mountain), last = 0, wasQueued = false;
      return (fix, now) => {
        if (!tracker.add(fix)) return '';
        // Keep the longest supported line plus boarding history, even on long days.
        if (tracker.points.length > 16000) {
          tracker = new SkiEngine(mountain, tracker.points.filter(p => p.t >= fix.t - 6000000));
        }
        if (!now || now < fix.t || now - fix.t > 30000 || now - last < 20000) return '';
        last = now;
        const {queue, ascents, waits} = tracker.summary();
        const body = {};
        if (queue && !queue.partial && !queue.personal && queue.quality >= 0.65 && queue.seconds >= 20 &&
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
        return Object.keys(body).length ? JSON.stringify(body) : '';
      };
    }
    """
}
