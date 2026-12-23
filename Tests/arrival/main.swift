import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) {
    if !ok { failures += 1; print("FAILED: " + what) }
}
let iso = ISO8601DateFormatter()
func at(_ text: String) -> Date { iso.date(from: text)! }

let area = MountainArea(json: try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!

// Where a day starts, and where it must not.
let places: [(String, Double, Double, Bool)] = [
    ("KT-22 line", 39.1953, -120.2366, true),
    ("Funitel", 39.1958, -120.2356, true),
    ("Far East", 39.1961, -120.2305, true),
    ("Roundhouse at Alpine", 39.1638, -120.2388, true),
    ("halfway up KT-22", 39.1890, -120.2397, true),
    ("Olympic Valley Road at Highway 89", 39.2115, -120.1995, false),
    ("Tahoe City", 39.1677, -120.1452, false),
    ("Truckee", 39.3280, -120.1833, false)
]
for (name, lat, lng, starts) in places {
    check((area.toLift(lat: lat, lng: lng) <= Arrival.nearLift) == starts, name)
}
check(area.toLift(lat: 39.1677, lng: -120.1452) > Arrival.elsewhere, "Tahoe City is elsewhere")
check(area.toLift(lat: 39.1965, lng: -120.2330) < Arrival.elsewhere, "The parking lot keeps looking")

// Every base area loader sits in a zone, so arriving there wakes the app.
for (name, lat, lng) in [("KT-22", 39.19519, -120.23667), ("Funitel", 39.19582, -120.23559),
                         ("Aerial Tram", 39.19681, -120.23596), ("Red Dog", 39.19553, -120.23257),
                         ("Far East", 39.19610, -120.23050), ("Wa She Shu", 39.19520, -120.23774),
                         ("Roundhouse", 39.16377, -120.23878), ("Treeline Cirque", 39.16435, -120.23750),
                         ("Summit Six", 39.16361, -120.23927)] {
    check(Arrival.zones.contains { hypot(($0.lat - lat) * 111_132, ($0.lng - lng) * 86_250) < $0.radius - 50 }, name + " zone")
}

// Tahoe clock and season, in winter and daylight time.
check(!Arrival.canStart(at("2026-12-22T14:59:00Z")), "6:59 AM")
check(Arrival.canStart(at("2026-12-22T15:00:00Z")), "7 AM")
check(Arrival.canStart(at("2026-12-22T23:59:00Z")), "3:59 PM")
check(!Arrival.canStart(at("2026-12-23T00:00:00Z")), "4 PM")
check(Arrival.canStart(at("2027-04-10T14:30:00Z")), "7:30 AM in April")
check(Arrival.canStart(at("2027-05-31T18:00:00Z")), "May")
check(!Arrival.canStart(at("2027-07-10T18:00:00Z")), "July")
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

check(!AutoDay.worthKeeping(rides: 0, descent: 12), "Coffee in the village")
check(AutoDay.worthKeeping(rides: 1, descent: 0), "One ride")
check(AutoDay.worthKeeping(rides: 0, descent: 300), "A run without a detected ride")

if failures > 0 { exit(1) }
print("Automatic start checks passed.")
