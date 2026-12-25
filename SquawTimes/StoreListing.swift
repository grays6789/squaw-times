import Foundation

/// What Apple's public lookup service says is live on the App Store.
struct StoreListing: Equatable {
    static let appID = 6850002835

    let version: String
    let minimumOS: String

    /// Nil unless the reply describes this app.
    init?(reply: Data, bundle: String) {
        struct Reply: Decodable {
            struct App: Decodable {
                let trackId: Int
                let bundleId: String
                let version: String
                let minimumOsVersion: String?
            }
            let results: [App]
        }
        guard let app = (try? JSONDecoder().decode(Reply.self, from: reply))?.results.first,
              app.trackId == Self.appID, app.bundleId == bundle,
              Self.parts(app.version) != nil else { return nil }
        version = app.version
        minimumOS = app.minimumOsVersion ?? "0"
    }

    /// True when the App Store has a newer version that this iPhone can install.
    /// TestFlight builds ahead of the App Store are never out of date.
    func updates(installed: String, system: String) -> Bool {
        Self.isOlder(installed, than: version) && !Self.isOlder(system, than: minimumOS)
    }

    /// Compares number by number, so 1.9 is older than 1.10 and 1.3 equals 1.3.0.
    static func isOlder(_ a: String, than b: String) -> Bool {
        guard var left = parts(a), var right = parts(b) else { return false }
        while left.count < right.count { left.append(0) }
        while right.count < left.count { right.append(0) }
        return left.lexicographicallyPrecedes(right)
    }

    private static func parts(_ version: String) -> [Int]? {
        let pieces = version.split(separator: ".", omittingEmptySubsequences: false)
        let numbers = pieces.compactMap { Int($0) }
        return numbers.count == pieces.count ? numbers : nil
    }
}
