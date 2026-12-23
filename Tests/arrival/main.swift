import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) {
    if !ok { failures += 1; print("FAILED: " + what) }
}
let iso = ISO8601DateFormatter()
func at(_ text: String) -> Date { iso.date(from: text)! }

let area = MountainArea(json: try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!

let morning = at("2026-12-22T16:00:00Z") // 8 AM

/// Walk through the points at a steady speed, one fix a second with a few meters
/// of GPS noise, then stand still at the last one.
func outcome(_ route: [(Double, Double)], speed: Double = 1.4, still: Double = 0) -> (ArrivalCheck.Verdict, Double) {
    var test = ArrivalCheck(), t = 0.0, seed = 7.0
    func noise() -> Double { seed = (seed * 16807).truncatingRemainder(dividingBy: 2147483647); return (seed / 2147483647 - 0.5) * 12 }
    func fix(_ lat: Double, _ lng: Double) -> ArrivalCheck.Verdict {
        t += 1
        return test.receive(area, lat: lat + noise() / 111_132, lng: lng + noise() / 86_250, at: morning.addingTimeInterval(t))
    }
    for i in 1..<max(route.count, 2) where route.count > 1 {
        let a = route[i - 1], b = route[i]
        let steps = max(1, Int(hypot((b.0 - a.0) * 111_132, (b.1 - a.1) * 86_250) / speed))
        for k in 0..<steps {
            let f = Double(k) / Double(steps)
            let v = fix(a.0 + (b.0 - a.0) * f, a.1 + (b.1 - a.1) * f)
            if v != .looking { return (v, t) }
        }
    }
    for _ in 0..<Int(still) {
        let v = fix(route.last!.0, route.last!.1)
        if v != .looking { return (v, t) }
    }
    return (.looking, t)
}
func started(_ v: ArrivalCheck.Verdict) -> Date? { if case .start(let since) = v { return since } else { return nil } }

let kt = (39.19519, -120.23667)
// Motionless in the KT line from the first fix. Nothing about standing still may delay it.
var (result, seconds) = outcome([kt], still: 600)
check(started(result) != nil && seconds <= 185, "Motionless in the KT line starts within about 3 minutes")
check(started(result).map { $0.timeIntervalSince(morning) <= 2 } == true, "and counts from the first moment in line")
// The back of a long KT line, 80 m from the chair.
check(started(outcome([(39.19591, -120.23667)], still: 600).0) != nil, "Motionless at the back of the KT line")
// Slept in the village, walks 250 m to KT and stands still.
(result, seconds) = outcome([(39.1972, -120.2352), kt], still: 600)
check(started(result) != nil, "Village to the KT line")
// Every lift that can start a day does, for someone standing still at it.
let raw = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
var ridden = 0
for lift in raw["lifts"] as! [[String: Any]] where (lift["lengthM"] as! NSNumber).doubleValue >= 260 {
    let path = (lift["path"] as! [[Any]]).map { (($0[1] as! NSNumber).doubleValue, ($0[0] as! NSNumber).doubleValue) }
    let name = lift["name"] as! String
    check(started(outcome([path[0]], still: 300).0) != nil, "Standing at " + name)
    // Straight onto the chair, with the app woken partway up.
    let late = Array(path[(path.count / 4)...])
    if late.count > 1 {
        let ride = outcome(late, speed: 5)
        check(started(ride.0) != nil, "Riding " + name)
    }
    ridden += 1
}
check(ridden > 25, "Lifts were checked")

// A chair that stops for four minutes soon after loading.
var chair = ArrivalCheck(), boarded: Date?
let ktLine = ((raw["lifts"] as! [[String: Any]]).first { $0["id"] as? String == "l-kt-22" }!["path"] as! [[Any]])
    .map { (($0[1] as! NSNumber).doubleValue, ($0[0] as! NSNumber).doubleValue) }
let from = ktLine[2], to = ktLine[12]
for t in 0..<700 where boarded == nil {
    let moving = Double(t < 40 ? t : t < 280 ? 40 : t - 240)
    let f = moving * 2.5 / hypot((to.0 - from.0) * 111_132, (to.1 - from.1) * 86_250)
    guard f < 1 else { break }
    boarded = started(chair.receive(area, lat: from.0 + (to.0 - from.0) * f, lng: from.1 + (to.1 - from.1) * f,
                                    at: morning.addingTimeInterval(Double(t))))
}
check(boarded != nil, "A stopped chair still counts")

// Nothing below is a ski day.
check(started(outcome([(39.1972, -120.2352), (39.1952, -120.2366), (39.1950, -120.2392)]).0) == nil, "Walking past KT")
check(started(outcome([(39.1990, -120.2290), (39.1978, -120.2330)], still: 3000).0) == nil, "Breakfast away from the lifts")
check(started(outcome([(39.2115, -120.1995), (39.1990, -120.2190), (39.1972, -120.2310)], speed: 9, still: 1200).0) == nil, "Driving in and parking")
check(started(outcome([(39.1880, -120.2411), (39.1950, -120.2370), (39.1975, -120.2345)], speed: 8).0) == nil, "Skiing down past KT")
check(outcome([(39.1677, -120.1452)], still: 5).0 == .elsewhere, "Tahoe City")
check(outcome([(39.3280, -120.1833)], still: 5).0 == .elsewhere, "Truckee")

// Every base area loader sits in a zone, so arriving there wakes the app.
for (name, lat, lng) in [("KT-22", 39.19519, -120.23667), ("Funitel", 39.19582, -120.23559),
                         ("Aerial Tram", 39.19681, -120.23596), ("Red Dog", 39.19553, -120.23257),
                         ("Far East", 39.19610, -120.23050), ("Wa She Shu", 39.19520, -120.23774),
                         ("Roundhouse", 39.16377, -120.23878), ("Treeline Cirque", 39.16435, -120.23750),
                         ("Summit Six", 39.16361, -120.23927)] {
    check(Arrival.zones.contains { hypot(($0.lat - lat) * 111_132, ($0.lng - lng) * 86_250) < $0.radius - 50 }, name + " zone")
}

// Tahoe clock and season, in winter and daylight time.
check(!Arrival.canStart(at("2026-12-22T13:59:00Z")), "5:59 AM")
check(Arrival.canStart(at("2026-12-22T14:00:00Z")), "6 AM")
check(Arrival.canStart(at("2026-12-22T23:59:00Z")), "3:59 PM")
check(!Arrival.canStart(at("2026-12-23T00:00:00Z")), "4 PM")
check(Arrival.canStart(at("2027-04-10T14:30:00Z")), "7:30 AM in April")
check(Arrival.canStart(at("2027-05-31T18:00:00Z")), "May")
check(!Arrival.canStart(at("2027-07-10T18:00:00Z")), "July")
check(Arrival.opening(on: at("2026-12-22T15:10:00Z")) == at("2026-12-22T17:00:00Z"), "Opens at 9 AM")
check(Arrival.opening(on: at("2027-04-10T20:00:00Z")) == at("2027-04-10T16:00:00Z"), "9 AM in daylight time")
let closing = at("2026-12-23T00:30:00Z")
check(Arrival.closing(for: at("2026-12-22T17:00:00Z")) == closing, "A morning start ends at 4:30 PM")
check(Arrival.closing(for: at("2026-12-23T00:29:00Z")) == closing, "4:29 PM start")
check(Arrival.closing(for: closing) == nil, "Started by hand after closing")
check(Arrival.closing(for: at("2027-04-10T16:00:00Z")) == at("2027-04-10T23:30:00Z"), "Daylight time")
check(Arrival.dayKey(at("2026-12-23T05:00:00Z")) == "2026-12-22", "The Tahoe day, not the UTC day")

let noon = at("2026-12-22T20:00:00Z")
func minutes(_ m: Double) -> Date { noon.addingTimeInterval(m * 60) }

var day = AutoDay()
check(day.step(distance: 20, at: noon) == .record, "Skiing records")
check(day.step(distance: 700, at: minutes(1)) == .hold, "Off the map waits")
check(day.step(distance: 100, at: minutes(6)) == .returned(keepHeld: true), "An off-piste line is kept")
check(day.step(distance: 100, at: minutes(7)) == .record, "Then records as usual")

day = AutoDay()
check(day.step(distance: 600, at: noon) == .hold, "Leaving")
check(day.step(distance: 4000, at: minutes(10)) == .hold, "Driving to Alpine")
check(day.step(distance: 50, at: minutes(18)) == .returned(keepHeld: false), "The drive is dropped")
check(day.step(distance: 600, at: minutes(19)) == .hold, "Leaving again starts a new countdown")
check(day.step(distance: 9000, at: minutes(38)) == .hold, "19 minutes away")
check(day.step(distance: 9000, at: minutes(39)) == .end, "20 minutes away ends the day")

day = AutoDay()
check(day.step(distance: 5, atLift: true, skied: false, at: noon) == .record, "In line")
check(day.step(distance: 5, atLift: false, skied: false, at: minutes(44)) == .record, "44 minutes in the village")
check(day.step(distance: 5, atLift: false, skied: false, at: minutes(45)) == .end, "Not skiing today")
day = AutoDay()
check(day.step(distance: 5, atLift: true, skied: false, at: noon) == .record, "In line")
check(day.step(distance: 5, atLift: true, skied: false, at: minutes(90)) == .record, "Motionless in line for 90 minutes keeps recording")

check(!AutoDay.worthKeeping(rides: 0, descent: 12), "Coffee in the village")
check(AutoDay.worthKeeping(rides: 1, descent: 0), "One ride")
check(AutoDay.worthKeeping(rides: 0, descent: 300), "A run without a detected ride")

if failures > 0 { exit(1) }
print("Automatic start checks passed.")
