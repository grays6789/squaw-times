import Foundation

/// Decides when a ski day may start and end without a tap. Only geometry and the
/// clock live here, so Tests/arrival can check the rules without an iPhone.
struct MountainArea {
    private struct Feature: Decodable { var path: [[Double?]] }
    private struct File: Decodable { var lifts: [Feature]; var trails: [Feature] }
    private typealias Spot = (x: Double, y: Double)
    private typealias Line = [Spot]
    private let lifts: [Line]
    private let trails: [Line]

    /// Local meters. The whole map is about 10 km across, so flat is accurate enough.
    private static func spot(_ lat: Double, _ lng: Double) -> Spot {
        ((lng + 120.25) * 86_250, (lat - 39.175) * 111_132)
    }

    init?(json: Data) {
        guard let file = try? JSONDecoder().decode(File.self, from: json) else { return nil }
        func lines(_ features: [Feature]) -> [Line] {
            features.compactMap { feature in
                let line = feature.path.compactMap { p -> Spot? in
                    guard p.count >= 2, let lng = p[0], let lat = p[1] else { return nil }
                    return Self.spot(lat, lng)
                }
                return line.count > 1 ? line : nil
            }
        }
        lifts = lines(file.lifts)
        trails = lines(file.trails)
        guard !lifts.isEmpty else { return nil }
    }

    private static func distance(_ p: Spot, _ lines: [Line]) -> Double {
        var best = Double.infinity
        for line in lines {
            for i in 1..<line.count {
                let a = line[i - 1], dx = line[i].x - a.x, dy = line[i].y - a.y
                let length = dx * dx + dy * dy
                let t = length > 0 ? min(1, max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
                best = min(best, hypot(a.x + t * dx - p.x, a.y + t * dy - p.y))
            }
        }
        return best
    }

    func toLift(lat: Double, lng: Double) -> Double { Self.distance(Self.spot(lat, lng), lifts) }

    /// Distance to the nearest lift or run.
    func toMountain(lat: Double, lng: Double) -> Double {
        let p = Self.spot(lat, lng)
        return min(Self.distance(p, lifts), Self.distance(p, trails))
    }
}

enum Arrival {
    struct Zone { let name: String; let lat: Double; let lng: Double; let radius: Double }
    /// iOS wakes the app when the phone crosses one of these circles. Crossing out
    /// counts too: someone who slept in the village crosses on the first chair.
    static let zones = [
        Zone(name: "village", lat: 39.1956, lng: -120.2360, radius: 350),
        Zone(name: "far-east", lat: 39.1962, lng: -120.2300, radius: 250),
        Zone(name: "alpine", lat: 39.1641, lng: -120.2382, radius: 350)
    ]

    /// Close enough to a lift to call it a ski day.
    static let nearLift = 150.0
    /// Beyond this the skier is not here. Stop looking.
    static let elsewhere = 3000.0
    static let longestLook: TimeInterval = 40 * 60

    private static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        return c
    }()

    static func dayKey(_ date: Date) -> String {
        let p = calendar.dateComponents([.year, .month, .day], from: date)
        return "\(p.year!)-\(p.month!)-\(p.day!)"
    }

    /// 7 AM to 4 PM Tahoe time, November through May.
    static func canStart(_ date: Date) -> Bool {
        let p = calendar.dateComponents([.month, .hour], from: date)
        return !(6...10).contains(p.month!) && (7..<16).contains(p.hour!)
    }

    /// Every recording ends at 4:30 PM Tahoe time. One started or resumed by hand
    /// after that was a deliberate choice, so it has no closing time.
    static func closing(for start: Date) -> Date? {
        guard let end = calendar.date(bySettingHour: 16, minute: 30, second: 0, of: start),
              start < end else { return nil }
        return end
    }
}

/// Follows an automatically started day and ends it once the skier has left.
struct AutoDay {
    enum Step: Equatable {
        case record
        /// Off the mapped mountain. Set the fix aside instead of recording a drive.
        case hold
        /// Back again. Keep what was set aside only if it was an off-piste line.
        case returned(keepHeld: Bool)
        case end
    }
    static let away = 500.0
    static let far = 1500.0
    static let patience: TimeInterval = 20 * 60
    private var awaySince: Date?
    private var wentFar = false

    mutating func step(distance: Double, at date: Date) -> Step {
        guard distance > Self.away else {
            guard awaySince != nil else { return .record }
            let keep = !wentFar
            awaySince = nil
            wentFar = false
            return .returned(keepHeld: keep)
        }
        if distance > Self.far { wentFar = true }
        let since = awaySince ?? date
        awaySince = since
        return date.timeIntervalSince(since) >= Self.patience ? .end : .hold
    }

    /// A trip to the village for coffee is not a ski day.
    static func worthKeeping(rides: Int, descent: Double) -> Bool { rides > 0 || descent >= 40 }
}
