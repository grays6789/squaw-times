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
    /// Lifts that can start a day, with the distance uphill to each point. Beginner
    /// carpets are left out because the village paths run past them.
    private let rides: [(line: Line, along: [Double])]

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
        rides = lifts.map { line in
            var along = [0.0]
            for i in 1..<line.count {
                along.append(along[i - 1] + hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y))
            }
            return (line, along)
        }.filter { $0.along.last! >= 200 }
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

    struct Place {
        /// Straight distance to where people board.
        let loader: Double
        /// Distance to the side of the cable, and how far up it.
        let side: Double
        let along: Double
    }

    /// Where the skier is relative to each lift that can start a day.
    func places(lat: Double, lng: Double) -> [Place] {
        let p = Self.spot(lat, lng)
        return rides.map { ride in
            var side = Double.infinity, along = 0.0
            for i in 1..<ride.line.count {
                let a = ride.line[i - 1], dx = ride.line[i].x - a.x, dy = ride.line[i].y - a.y
                let length = dx * dx + dy * dy
                let t = length > 0 ? min(1, max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
                let d = hypot(a.x + t * dx - p.x, a.y + t * dy - p.y)
                if d < side { side = d; along = ride.along[i - 1] + t * length.squareRoot() }
            }
            return Place(loader: hypot(ride.line[0].x - p.x, ride.line[0].y - p.y), side: side, along: along)
        }
    }

    /// Distance to the nearest lift or run.
    func toMountain(lat: Double, lng: Double) -> Double {
        let p = Self.spot(lat, lng)
        return min(Self.distance(p, lifts), Self.distance(p, trails))
    }
}

enum Arrival {
    struct Zone { let name: String; let lat: Double; let lng: Double; let radius: Double }
    /// iOS wakes the app when the phone crosses one of these circles, in or out. The
    /// wide ones catch arrivals early. The small ones around each line catch someone
    /// who was already in the village and walks over to a lift.
    static let zones = [
        Zone(name: "village", lat: 39.1956, lng: -120.2360, radius: 350),
        Zone(name: "far-east-base", lat: 39.1962, lng: -120.2300, radius: 250),
        Zone(name: "alpine", lat: 39.1641, lng: -120.2382, radius: 350),
        Zone(name: "kt-22", lat: 39.19519, lng: -120.23667, radius: 150),
        Zone(name: "wa-she-shu", lat: 39.19520, lng: -120.23774, radius: 150),
        Zone(name: "funitel", lat: 39.19582, lng: -120.23559, radius: 150),
        Zone(name: "aerial-tram", lat: 39.19681, lng: -120.23596, radius: 150),
        Zone(name: "base-to-base-palisades", lat: 39.19566, lng: -120.23479, radius: 150),
        Zone(name: "red-dog", lat: 39.19553, lng: -120.23257, radius: 150),
        Zone(name: "far-east", lat: 39.19610, lng: -120.23050, radius: 150),
        Zone(name: "resort-chair", lat: 39.19792, lng: -120.21891, radius: 150),
        Zone(name: "summit-six", lat: 39.16361, lng: -120.23927, radius: 150),
        Zone(name: "treeline-cirque", lat: 39.16435, lng: -120.23750, radius: 150)
    ]

    /// Beyond this the skier is not here. Stop looking.
    static let elsewhere = 3000.0
    static let longestLook: TimeInterval = 60 * 60

    private static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        return c
    }()

    static func dayKey(_ date: Date) -> String {
        let p = calendar.dateComponents([.year, .month, .day], from: date)
        return "\(p.year!)-\(p.month!)-\(p.day!)"
    }

    /// When to look for the skier: 6 AM to 4 PM Tahoe time, November through May. Lines
    /// form early, and someone standing still at 9 AM gives iOS nothing to notice.
    static func canStart(_ date: Date) -> Bool {
        let p = calendar.dateComponents([.month, .hour], from: date)
        return !(6...10).contains(p.month!) && (6..<16).contains(p.hour!)
    }

    /// Nothing is recorded before 9 AM Tahoe time, however early the skier starts.
    static func opening(on date: Date) -> Date {
        calendar.date(bySettingHour: 9, minute: 0, second: 0, of: date) ?? date
    }

    /// Every recording ends at 4:30 PM Tahoe time. One started or resumed by hand
    /// after that was a deliberate choice, so it has no closing time.
    static func closing(for start: Date) -> Date? {
        guard let end = calendar.date(bySettingHour: 16, minute: 30, second: 0, of: start),
              start < end else { return nil }
        return end
    }
}

/// Judges the fixes after iOS wakes the app. A day starts only for someone who stays
/// in one lift's line, moving or not, or who is riding a lift. Passing by isn't enough.
struct ArrivalCheck {
    enum Verdict: Equatable {
        case looking
        case elsewhere
        /// Count the day from when the skier joined the line, not from now.
        case start(since: Date)
    }
    static let line = 100.0
    /// Drift allowed before someone who was in line counts as gone.
    static let left = 130.0
    static let stay: TimeInterval = 3 * 60
    static let cable = 40.0
    static let climb = 120.0
    private struct Wait { var since: Date; var last: Date }
    private struct Ride { var since: Date; var from: Double; var top: Double }
    private var waits: [Int: Wait] = [:]
    private var rides: [Int: Ride] = [:]
    private var last: Date?

    mutating func receive(_ area: MountainArea, lat: Double, lng: Double, at date: Date) -> Verdict {
        if area.toLift(lat: lat, lng: lng) > Arrival.elsewhere { return .elsewhere }
        // After a long silence there is no telling where the phone was in between.
        if let last, date.timeIntervalSince(last) > 5 * 60 { waits = [:]; rides = [:] }
        last = date
        for (i, place) in area.places(lat: lat, lng: lng).enumerated() {
            if place.side <= Self.cable {
                var ride = rides[i] ?? Ride(since: date, from: place.along, top: place.along)
                // Going back down is a walk or a run, not a ride.
                if place.along < ride.top - 30 { ride = Ride(since: date, from: place.along, top: place.along) }
                ride.top = max(ride.top, place.along)
                rides[i] = ride
                let seconds = date.timeIntervalSince(ride.since), meters = ride.top - ride.from
                // Faster than walking alongside, unless a stopping lift is already well up.
                if meters >= Self.climb, seconds >= 10, meters / seconds < 14,
                   meters / seconds >= 1.9 || meters >= 400 {
                    return .start(since: min(ride.since, waits[i]?.since ?? ride.since))
                }
            } else { rides[i] = nil }

            if place.loader <= Self.line {
                waits[i, default: Wait(since: date, last: date)].last = date
                if let wait = waits[i], date.timeIntervalSince(wait.since) >= Self.stay {
                    return .start(since: waits.values.map(\.since).min() ?? wait.since)
                }
            } else if place.loader > Self.left, place.side > Self.cable { waits[i] = nil }
        }
        return .looking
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
    /// Someone who hasn't skied and hasn't been at a lift for this long isn't about to.
    static let idle: TimeInterval = 45 * 60
    private var lastAtLift: Date?
    private var awaySince: Date?
    private var wentFar = false

    mutating func step(distance: Double, atLift: Bool = true, skied: Bool = true, at date: Date) -> Step {
        if atLift || skied || lastAtLift == nil { lastAtLift = date }
        if let lastAtLift, date.timeIntervalSince(lastAtLift) >= Self.idle { return .end }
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
