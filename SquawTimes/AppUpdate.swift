import StoreKit
import UIKit

/// Shows Apple's own App Store sheet, with its Update button, each time the app is
/// opened on a version older than the one on the App Store. Closing it keeps the
/// installed version working. Offline, or if Apple doesn't answer, nothing appears.
@MainActor
final class AppUpdate: NSObject, SKStoreProductViewControllerDelegate {
    static let shared = AppUpdate()

    private var freshlyOpened = true
    private var checking = false

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 10
        return URLSession(configuration: config)
    }()

    /// Returning from Control Center or a banner isn't a new open. Leaving the app is.
    func leftApp() { freshlyOpened = true }

    func opened(_ recorder: Recorder) {
        #if !targetEnvironment(simulator) // The Simulator has no App Store.
        guard freshlyOpened, !checking else { return }
        freshlyOpened = false
        checking = true
        Task {
            defer { checking = false }
            guard await isOutOfDate(), mayInterrupt(recorder) else { return }
            let store = SKStoreProductViewController()
            store.delegate = self
            let item = [SKStoreProductParameterITunesItemIdentifier: NSNumber(value: StoreListing.appID)]
            let loaded = await withCheckedContinuation { done in
                store.loadProduct(withParameters: item) { ok, _ in done.resume(returning: ok) }
            }
            // The skier may have started recording or left while the page loaded.
            guard loaded, mayInterrupt(recorder) else { return }
            root?.present(store, animated: true)
        }
        #endif
    }

    func productViewControllerDidFinish(_ controller: SKStoreProductViewController) {
        controller.dismiss(animated: true)
    }

    private func isOutOfDate() async -> Bool {
        guard let bundle = Bundle.main.bundleIdentifier,
              let installed = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              let url = URL(string: "https://itunes.apple.com/lookup?id=\(StoreListing.appID)"),
              let (data, response) = try? await Self.session.data(from: url),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let listing = StoreListing(reply: data, bundle: bundle) else { return false }
        return listing.updates(installed: installed, system: UIDevice.current.systemVersion)
    }

    /// Installing an update closes the app, so never offer one during a recording.
    /// Never cover another sheet or alert either.
    private func mayInterrupt(_ recorder: Recorder) -> Bool {
        guard !recorder.running, UIApplication.shared.applicationState == .active, let root else { return false }
        return root.presentedViewController == nil
    }

    private var root: UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController
    }
}
