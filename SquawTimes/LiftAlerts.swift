import Foundation
import UIKit
import UserNotifications

/// APNs tokens are obtained on each launch and forwarded directly to the invited
/// group. They are never passed through the web view or saved on the phone.
@MainActor
final class LiftNotificationDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // Arriving at the mountain can launch the app without a window. The
        // recorder has to exist to hear why.
        _ = Recorder.shared
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        LiftAlerts.shared.registered(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        LiftAlerts.shared.registrationFailed()
    }
}

final class GroupEndpoint: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class LiftAlerts {
    static let shared = LiftAlerts()
    var report: ((String, Bool, Bool, String) -> Void)?
    private let preference = "SquawTimes.liftAlerts.host"
    private let removal = "SquawTimes.liftAlerts.pendingRemoval"
    private let defaults = UserDefaults.standard
    private var enabledHost: String? { defaults.string(forKey: preference) }
    private var pendingHost: String? { defaults.string(forKey: removal) }
    private var registering: String?
    private var generation = UUID()
    private var renewed: Date?
    private var submission: Task<Void, Never>?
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

    func status(_ host: String) {
        guard BoardCredentials.accepts(host) else { return }
        report?(host, enabledHost == host, true, "")
    }

    /// No prompt on launch or group connection. Only an explicit user action
    /// can start a new subscription. Check iOS revocations on each foreground.
    func restore() {
        guard registering == nil, submission == nil else { return }
        if let host = pendingHost {
            disable(host)
        } else if let host = enabledHost {
            enable(host, interactive: false)
        }
    }

    func set(_ host: String, enabled: Bool) {
        guard BoardCredentials.accepts(host) else { return }
        if enabled { enable(host, interactive: true) }
        else { disable(host) }
    }

    private func enable(_ host: String, interactive: Bool) {
        guard BoardCredentials.accepts(host),
              enabledHost == nil || enabledHost == host,
              pendingHost == nil || pendingHost == host else {
            report?(host, false, false, "Finish turning off the previous group’s alerts first.")
            return
        }
        let id = UUID()
        generation = id
        registering = host
        Task { @MainActor in
            let invitation = await credential(host)
            guard generation == id else { return }
            guard !invitation.isEmpty else {
                registrationFailed("Reconnect your group to enable alerts.")
                return
            }
            let center = UNUserNotificationCenter.current()
            let settings = await center.notificationSettings()
            guard generation == id else { return }
            var allowed = settings.authorizationStatus == .authorized ||
                          settings.authorizationStatus == .provisional
            if interactive && settings.authorizationStatus == .notDetermined {
                do { allowed = try await center.requestAuthorization(options: [.alert, .sound]) }
                catch { allowed = false }
            }
            guard generation == id else { return }
            guard allowed else {
                let reason = "Allow notifications for KT Times in iPhone Settings."
                if enabledHost == host { disable(host, reason: reason) }
                else { registrationFailed(reason) }
                return
            }
            if !interactive, let renewed, Date().timeIntervalSince(renewed) < 86400 {
                registering = nil
                return
            }
            defaults.removeObject(forKey: removal)
            UIApplication.shared.registerForRemoteNotifications()
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
                guard let self, self.generation == id, self.registering == host else { return }
                self.registrationFailed("No reply from Apple. Try again when connected.")
            }
        }
    }

    func registrationFailed(_ message: String = "Apple could not register this iPhone for alerts. Try again later.") {
        guard let host = registering else { return }
        registering = nil
        report?(host, enabledHost == host, false, message)
    }

    func registered(_ token: Data) {
        guard let host = registering ?? enabledHost, pendingHost == nil else { return }
        guard (16...256).contains(token.count) else { registrationFailed(); return }
        registering = nil
        let device = token.map { String(format: "%02x", $0) }.joined()
        let id = generation
        enqueue(host, device: device) { [weak self] success in
            guard let self, self.generation == id else { return }
            if success {
                let first = self.enabledHost == nil
                self.defaults.set(host, forKey: self.preference)
                self.renewed = Date()
                self.report?(host, true, true, first ? "Lift activity alerts are on." : "")
            } else {
                if self.enabledHost == nil { UIApplication.shared.unregisterForRemoteNotifications() }
                self.report?(host, self.enabledHost == host, false,
                             "Couldn’t confirm alerts. Check the group server and try again.")
            }
        }
    }

    /// Disable delivery immediately. A failed server deletion retries on the
    /// next foreground while this group is still connected.
    private func disable(_ host: String, reason: String = "", forget: Bool = false) {
        let relevant = host == enabledHost || host == registering || host == pendingHost || host == submittingHost
        guard relevant else {
            if forget { BoardCredentials.queue.async { BoardCredentials.remove(host) } }
            else { status(host) }
            return
        }
        let id = UUID()
        generation = id
        registering = nil
        renewed = nil
        defaults.removeObject(forKey: preference)
        if forget { defaults.removeObject(forKey: removal) }
        else { defaults.set(host, forKey: removal) }
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        enqueue(host, device: nil, forget: forget) { [weak self] success in
            guard let self, self.generation == id else { return }
            if success { self.defaults.removeObject(forKey: self.removal) }
            let message = success ? (reason.isEmpty ? "Lift activity alerts are off." : reason)
                : "Alerts are off on this iPhone. Group removal could not be confirmed."
            self.report?(host, false, success && reason.isEmpty, message)
        }
    }

    func disconnect(_ host: String) {
        guard BoardCredentials.accepts(host) else { return }
        disable(host, forget: true)
    }

    private func credential(_ host: String, forget: Bool = false) async -> String {
        await withCheckedContinuation { continuation in
            BoardCredentials.queue.async {
                let token = BoardCredentials.open(host)
                if forget { BoardCredentials.remove(host) }
                continuation.resume(returning: token)
            }
        }
    }

    // Serialize updates so an in-flight enable cannot undo a later opt-out.
    private var submittingHost: String?
    private var submissionID = UUID()
    private func enqueue(_ host: String, device: String?, forget: Bool = false,
                         completion: @escaping (Bool) -> Void) {
        let prior = submission
        let id = UUID()
        submissionID = id
        submittingHost = host
        submission = Task { @MainActor in
            let token = await credential(host, forget: forget)
            await prior?.value
            let success = await update(host: host, token: token, device: device)
            if submissionID == id {
                submission = nil
                submittingHost = nil
            }
            completion(success)
        }
    }

    private func update(host: String, token: String, device: String?) async -> Bool {
        guard BoardCredentials.accepts(host), token.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil,
              let url = URL(string: "https://" + host + "/api/alerts") else { return false }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["enabled": device != nil]
        if let device { body["device"] = device }
        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            let (stream, response) = try await session.bytes(for: request)
            defer { stream.task.cancel() }
            guard let http = response as? HTTPURLResponse else { return false }
            return (200...299).contains(http.statusCode)
        } catch { return false }
    }
}
