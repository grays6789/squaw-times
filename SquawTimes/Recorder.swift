import Foundation
import CoreLocation
import UIKit
import Combine

protocol RecorderSink: AnyObject {
    func stateChanged()
    func fixesAvailable()
    func imported(name: String, text: String)
}

struct ExportedTrack: Identifiable {
    let id = UUID()
    let url: URL
}

/// Core Location delivers on the run loop where this object was created (the main run loop).
final class Recorder: NSObject, ObservableObject, CLLocationManagerDelegate {
    /// Created at launch, including when iOS wakes the app at the mountain with no window.
    static let shared = Recorder()
    @Published private(set) var today: SkiDay?
    @Published private(set) var previous: [SkiDay] = []
    @Published private(set) var status = "idle"
    @Published private(set) var note = ""
    @Published var showRecorder = false
    @Published var shared: ExportedTrack?
    @Published var showImport = false
    @Published var alertMessage: String?
    private(set) var points: [TrackPoint] = []
    private(set) var sessionID: UUID?
    weak var sink: RecorderSink?

    private let manager = CLLocationManager()
    private let store = TrackStore()
    private var detector = LiftDetector()
    private let queueSharing = QueueSharing()

    /// Chosen on the setup screen before the day exists, while iOS asks for location.
    private var nextSharing: Sharing?

    func setSharing(_ sharing: Sharing?) {
        guard var day = today else {
            nextSharing = wantsStart ? sharing : nil
            return
        }
        guard day.sharing != sharing else { return }
        day.sharing = sharing
        today = day
        do { try store.save(day) } catch { failSaving(error); return }
        if let sharing { queueSharing.enable(sharing, recording: day.passKey) }
        else { queueSharing.clear() }
    }

    /// The group was disconnected. Automatic days must not share with it either.
    func forgetSharing() {
        setSharing(nil)
        defaults.removeObject(forKey: sharingPreference)
    }

    private(set) var autoSharing: Sharing? {
        get {
            defaults.data(forKey: sharingPreference).flatMap { try? JSONDecoder().decode(Sharing.self, from: $0) }
        }
        set { defaults.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: sharingPreference) }
    }

    private var wantsStart = false
    private var startsAutomatically = false
    private var asksForAlways = false
    /// GPS is on, but only to see whether the skier has reached the lifts. Nothing is saved.
    private var lookingSince: Date?
    private var arrival = ArrivalCheck()
    /// Held in memory while looking, so a day can count from when the skier joined the line.
    private var arrivalFixes: [CLLocation] = []
    private var arrivedAt: Date?
    private var autoDay = AutoDay()
    private var heldFixes: [CLLocation] = []
    private var savedArea: MountainArea?
    /// The page drops its copy of this day too.
    private(set) var discarded: UUID?
    private let defaults = UserDefaults.standard
    private let autoPreference = "KTTimes.autoStart"
    private let endedPreference = "KTTimes.endedDay"
    private let sharingPreference = "KTTimes.autoSharing"
    private var closesAt: Date?
    private var closingTimer: Timer?
    private var opensAt = Date.distantPast
    private var openingTimer: Timer?
    private var elevationAnchor: Double?
    private var filteredElevation: Double?
    private var minFixDate = Date.distantPast
    private var startedWithoutFixAt: Date?

    var running: Bool { status == "recording" }
    var autoStart: Bool { defaults.bool(forKey: autoPreference) }
    var locationAccess: String {
        if manager.authorizationStatus == .notDetermined { return "ask" }
        if hasPermissionIssue { return "off" }
        return manager.authorizationStatus == .authorizedAlways ? "always" : "open"
    }
    var hasPermissionIssue: Bool {
        manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted ||
            (manager.authorizationStatus != .notDetermined && manager.accuracyAuthorization != .fullAccuracy)
    }

    override init() {
        super.init()
        var recoveredSince: Date?
        manager.delegate = self
        manager.activityType = .fitness
        UIDevice.current.isBatteryMonitoringEnabled = true
        chooseAccuracy()
        NotificationCenter.default.addObserver(self, selector: #selector(batteryChanged),
            name: UIDevice.batteryLevelDidChangeNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(batteryChanged),
            name: UIDevice.batteryStateDidChangeNotification, object: nil)
        manager.distanceFilter = kCLDistanceFilterNone
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        store.clearSharedCopies()
        do {
            try store.prepare()
            let days = try store.days()
            previous = days.filter { $0.end != nil }
            if var open = days.first(where: { $0.end == nil }) {
                points = store.points(open)
                sessionID = open.id
                open.count = points.count
                open.lastFix = points.last?.date
                // iOS can end the app in a pocket. That was not a pause, so carry on
                // as soon as the app is open again instead of waiting for Resume.
                recoveredSince = open.activeSince
                if let since = open.activeSince, case let last = open.lastFix ?? since, -last.timeIntervalSinceNow < 90 * 60 {
                    wantsStart = true
                }
                open.suspend(at: open.lastFix ?? open.start)
                try store.save(open)
                today = open
                status = "paused"
                note = "Recovered a paused recording. Resume or finish your day."
            }
        } catch { self.alertMessage = "The local archive could not be opened. " + error.localizedDescription }
        // iOS closed the app during a recording that has since reached closing time.
        if let day = today, let since = recoveredSince,
           let closing = Arrival.closing(for: since), Date() >= closing {
            finish(at: day.lastFix ?? day.start)
        }
        watchZones()
    }

    /// The navigation setting also uses the motion sensors, which helps in trees and
    /// cabins but costs power. Fall back to plain GPS before the battery runs out.
    private func chooseAccuracy() {
        let device = UIDevice.current
        let low = device.batteryState == .unplugged && device.batteryLevel >= 0 && device.batteryLevel < 0.3
        // Until 9 AM the fixes are thrown away. GPS only has to keep the app awake.
        let wanted = Date() < opensAt ? kCLLocationAccuracyNearestTenMeters
            : low ? kCLLocationAccuracyBest : kCLLocationAccuracyBestForNavigation
        if manager.desiredAccuracy != wanted { manager.desiredAccuracy = wanted }
    }

    @objc private func batteryChanged() {
        DispatchQueue.main.async { [weak self] in self?.chooseAccuracy() }
    }

    func start() {
        guard !running else { sink?.stateChanged(); return }
        nextSharing = nil
        wantsStart = true
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
            return
        }
        beginWhenAllowed()
    }

    // MARK: Automatic start

    func setAutoStart(_ enabled: Bool, sharing: Sharing?) {
        let changed = enabled != autoStart
        autoSharing = enabled ? sharing : nil
        defaults.set(enabled, forKey: autoPreference)
        guard changed else { sink?.stateChanged(); return }
        watchZones()
        if enabled {
            // iOS asks for While Using first, then offers Always.
            asksForAlways = true
            if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
            else { askForAlways() }
            lookForLifts()
        } else {
            asksForAlways = false
            stopLooking()
        }
        sink?.stateChanged()
    }

    private func askForAlways() {
        guard asksForAlways, manager.authorizationStatus != .notDetermined else { return }
        asksForAlways = false
        if manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
    }

    private func watchZones() {
        guard CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) else { return }
        guard autoStart else {
            for region in manager.monitoredRegions { manager.stopMonitoring(for: region) }
            return
        }
        for zone in Arrival.zones {
            let region = CLCircularRegion(center: .init(latitude: zone.lat, longitude: zone.lng),
                                          radius: zone.radius, identifier: zone.name)
            region.notifyOnEntry = true
            region.notifyOnExit = true
            manager.startMonitoring(for: region)
        }
    }

    private func area() -> MountainArea? {
        if savedArea == nil,
           let url = Bundle.main.url(forResource: "mountain", withExtension: "json", subdirectory: "Web"),
           let json = try? Data(contentsOf: url) { savedArea = MountainArea(json: json) }
        return savedArea
    }

    private var mayUseLocationNow: Bool {
        UIApplication.shared.applicationState == .active || manager.authorizationStatus == .authorizedAlways
    }

    private func lookForLifts() {
        let now = Date()
        guard autoStart, !running, !wantsStart, lookingSince == nil, mayUseLocationNow,
              manager.authorizationStatus != .notDetermined, !hasPermissionIssue,
              Arrival.canStart(now), defaults.string(forKey: endedPreference) != Arrival.dayKey(now),
              area() != nil else { return }
        if let day = today {
            // A paused day from today is the skier's choice. One left over from
            // an earlier day would block this one, so save it.
            guard Arrival.dayKey(day.start) != Arrival.dayKey(now) else { return }
            finish(at: day.lastFix ?? day.start)
            guard today == nil else { return }
        }
        lookingSince = now
        arrival = ArrivalCheck()
        arrivalFixes.removeAll()
        minFixDate = now
        manager.allowsBackgroundLocationUpdates = true
        manager.startUpdatingLocation()
    }

    private func stopLooking() {
        guard lookingSince != nil else { return }
        lookingSince = nil
        arrivalFixes.removeAll()
        guard !running else { return }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    private func look(at fixes: [CLLocation]) {
        guard let since = lookingSince, let area = area() else { return }
        let now = Date()
        guard Arrival.canStart(now), now.timeIntervalSince(since) < Arrival.longestLook else {
            stopLooking()
            return
        }
        let usable = fixes.filter { $0.timestamp >= minFixDate && (0.0...50.0).contains($0.horizontalAccuracy) }
        for (i, fix) in usable.enumerated() {
            arrivalFixes.append(fix)
            switch arrival.receive(area, lat: fix.coordinate.latitude, lng: fix.coordinate.longitude, at: fix.timestamp) {
            case .looking: continue
            case .elsewhere: stopLooking(); return
            case .start(let since):
                // Keep the walk up to the line, so it doesn't look like a recording that began in it.
                let from = max(since.addingTimeInterval(-120), arrivalFixes[0].timestamp)
                let earlier = (arrivalFixes + usable[(i + 1)...]).filter { $0.timestamp >= from }
                arrivedAt = from
                wantsStart = true
                startsAutomatically = true
                beginWhenAllowed()
                // The time already spent in line belongs to the day.
                if running { locationManager(manager, didUpdateLocations: earlier) }
                return
            }
        }
    }

    private func crossedZone() {
        // iOS may have closed the app during a recording and just woken it again.
        if wantsStart { beginWhenAllowed() } else { lookForLifts() }
    }

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) { crossedZone() }
    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) { crossedZone() }

    /// Leave out the drive away from an automatic day, and report when it is over.
    private func keep(_ fixes: [CLLocation]) -> (fixes: [CLLocation], ended: Bool) {
        let closing = closesAt ?? .distantFuture
        let onTime = fixes.filter { $0.timestamp < closing }, ended = onTime.count < fixes.count
        guard today?.auto == true, let area = area() else { return (onTime, ended) }
        var kept: [CLLocation] = []
        for fix in onTime {
            // Indoors the position is too vague to judge.
            guard (0.0...100.0).contains(fix.horizontalAccuracy) else { continue }
            let distance = area.toMountain(lat: fix.coordinate.latitude, lng: fix.coordinate.longitude)
            let atLift = area.places(lat: fix.coordinate.latitude, lng: fix.coordinate.longitude)
                .contains { $0.loader <= ArrivalCheck.left || $0.side <= ArrivalCheck.cable }
            let skied = today.map { AutoDay.worthKeeping(rides: $0.liftNames.count, descent: $0.descent) } ?? false
            switch autoDay.step(distance: distance, atLift: atLift, skied: skied, at: fix.timestamp) {
            case .record: kept.append(fix)
            case .hold: heldFixes.append(fix)
            case .returned(let keepHeld):
                if keepHeld { kept += heldFixes }
                heldFixes.removeAll()
                kept.append(fix)
            case .end: return (kept, true)
            }
        }
        return (kept, ended)
    }

    /// Fixes normally arrive every second and end the day on time. The timer covers
    /// a phone without a signal at closing time.
    private func scheduleClosing(from date: Date) {
        closesAt = Arrival.closing(for: date)
        closingTimer?.invalidate()
        closingTimer = closesAt.map { closing in
            Timer.scheduledTimer(withTimeInterval: max(1, closing.timeIntervalSinceNow), repeats: false) { [weak self] _ in
                guard let self, self.running else { return }
                self.finishAutomatically()
            }
        }
    }

    private func finishAutomatically() {
        guard let day = today else { return }
        guard day.auto != true || !AutoDay.worthKeeping(rides: day.liftNames.count, descent: day.descent) else {
            finish(at: day.lastFix ?? Date())
            return
        }
        queueSharing.clear()
        closeSensor()
        do { try store.remove(day) } catch { failSaving(error); return }
        discarded = day.id
        today = nil
        points.removeAll()
        sessionID = nil
        status = "idle"
        note = ""
        sink?.stateChanged()
    }

    /// A day that ended while the page was closed still has to reach My day.
    /// Load it so the page can replay it like a recovered recording.
    func loadUnseenDay() -> SkiDay? {
        guard today == nil, let day = previous.last(where: { $0.handed == false }) else { return nil }
        if sessionID != day.id || points.isEmpty {
            points = store.points(day)
            sessionID = day.id
        }
        guard !points.isEmpty else { markSeen(day.id); return nil }
        return day
    }

    func markSeen(_ id: UUID) {
        guard let i = previous.firstIndex(where: { $0.id == id && $0.handed == false }) else { return }
        previous[i].handed = true
        try? store.save(previous[i])
    }

    // MARK: Recording

    private func beginWhenAllowed() {
        guard wantsStart else { return }
        // GPS that is already looking for the lifts may carry on in the background.
        guard mayUseLocationNow || lookingSince != nil else { return }
        let automatic = startsAutomatically, arrived = arrivedAt
        startsAutomatically = false
        arrivedAt = nil
        lookingSince = nil
        arrivalFixes.removeAll()
        wantsStart = false
        guard !hasPermissionIssue else {
            queueSharing.clear()
            status = "denied"
            note = "Enable While Using the App and Precise Location in iPhone Settings to record."
            showRecorder = true
            sink?.stateChanged()
            return
        }
        // Before 9 AM the phone waits with GPS on, and the day begins by itself at 9.
        let now = Date(), date = max(automatic ? arrived ?? now : now, Arrival.opening(on: now))
        let resuming = today != nil
        var day = today ?? SkiDay(id: UUID(), start: date)
        if resuming { day.segment += 1 }
        else {
            if automatic { day.auto = true }
            day.sharing = automatic ? autoSharing : nextSharing
            day.passKey = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        }
        nextSharing = nil
        day.activeSince = date
        do { try store.prepare(); try store.save(day) }
        catch { failSaving(error); return }
        if !resuming { points.removeAll(keepingCapacity: true) }
        detector.reset()
        elevationAnchor = nil
        filteredElevation = nil
        sessionID = day.id
        today = day
        status = "recording"
        note = date > now ? "Recording starts at 9:00 AM" : "Looking for a GPS signal"
        opensAt = date
        chooseAccuracy()
        openingTimer?.invalidate()
        openingTimer = date <= now ? nil : Timer.scheduledTimer(withTimeInterval: date.timeIntervalSince(now), repeats: false) { [weak self] _ in
            guard let self, self.running else { return }
            self.note = "Looking for a GPS signal"
            self.chooseAccuracy()
            self.sink?.stateChanged()
        }
        minFixDate = date
        startedWithoutFixAt = date
        autoDay = AutoDay()
        heldFixes.removeAll()
        scheduleClosing(from: date)
        if let sharing = day.sharing { queueSharing.enable(sharing, recording: day.passKey) }
        else { queueSharing.clear() }
        manager.allowsBackgroundLocationUpdates = true
        manager.startUpdatingLocation()
        sink?.stateChanged()
    }

    func activeAgain() {
        if wantsStart && manager.authorizationStatus != .notDetermined { beginWhenAllowed() }
        else { lookForLifts() }
        sink?.stateChanged()
        sink?.fixesAvailable()
    }

    private func closeSensor() {
        wantsStart = false
        startsAutomatically = false
        lookingSince = nil
        arrivalFixes.removeAll()
        heldFixes.removeAll()
        nextSharing = nil
        closesAt = nil
        closingTimer?.invalidate()
        closingTimer = nil
        openingTimer?.invalidate()
        openingTimer = nil
        opensAt = .distantPast
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    func pause() {
        queueSharing.pause()
        closeSensor()
        guard var day = today else {
            status = "idle"; note = ""; sink?.stateChanged(); return
        }
        day.suspend(at: Date())
        today = day
        status = "paused"
        note = "Paused"
        do { try store.save(day) }
        catch { failSaving(error); return }
        sink?.stateChanged()
    }

    func stop() {
        // The skier is done, so riding down past the lifts must not start another day.
        if today != nil { defaults.set(Arrival.dayKey(Date()), forKey: endedPreference) }
        finish(at: Date())
    }

    private func finish(at date: Date) {
        queueSharing.finish(background: UIApplication.shared.applicationState == .background)
        closeSensor()
        if var day = today {
            day.suspend(at: date)
            day.end = date
            day.handed = false
            do {
                if day.count > 0 {
                    try store.save(day)
                    previous.insert(day, at: 0)
                } else { try store.remove(day) }
                today = nil
            } catch { failSaving(error); return }
        }
        status = "idle"
        note = ""
        sink?.stateChanged()
    }

    func remove(_ day: SkiDay) {
        guard day.id != today?.id else { return }
        do {
            try store.remove(day)
            previous.removeAll { $0.id == day.id }
            if sessionID == day.id { points.removeAll(); sessionID = nil }
        } catch { alertMessage = error.localizedDescription }
    }

    /// My day is the only list of days now. Deleting there removes this copy too.
    func remove(id: String) {
        guard let day = previous.first(where: { $0.id.uuidString.lowercased() == id.lowercased() }) else { return }
        remove(day)
    }

    func export(_ day: SkiDay?) {
        guard let day = day ?? today ?? previous.first else {
            alertMessage = "Record a track first."
            return
        }
        do { shared = ExportedTrack(url: try store.gpx(day)) }
        catch { alertMessage = error.localizedDescription }
    }

    func openOnMap(_ day: SkiDay) {
        guard today == nil, let sink else { return }
        do {
            let text = try store.gpxText(day)
            showRecorder = false
            sink.imported(name: day.fileStem + ".gpx", text: text)
        } catch { alertMessage = error.localizedDescription }
    }

    func shareFile(name: String, text: String) {
        do { shared = ExportedTrack(url: try store.temporary(name: name, text: text)) }
        catch { alertMessage = error.localizedDescription }
    }

    func clearTemporary() { store.clearSharedCopies() }

    func readGPX(_ result: Result<URL, Error>) {
        do {
            let url = try result.get()
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            let maxBytes = 32 * 1024 * 1024
            guard let bytes = try handle.read(upToCount: maxBytes + 1),
                  bytes.count <= maxBytes, let text = String(data: bytes, encoding: .utf8),
                  text.range(of: "<gpx", options: .caseInsensitive) != nil else { throw ArchiveError.invalidFile }
            sink?.imported(name: url.lastPathComponent, text: text)
        } catch let error as CocoaError where error.code == .userCancelled {
            return
        } catch { alertMessage = error.localizedDescription }
    }

    private func failSaving(_ error: Error) {
        queueSharing.clear()
        closeSensor()
        today?.suspend(at: Date())
        status = "error"
        note = "Recording stopped. " + error.localizedDescription
        alertMessage = note
        sink?.stateChanged()
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        askForAlways()
        if hasPermissionIssue { stopLooking() }
        defer {
            lookForLifts()
            if !wantsStart && !running { sink?.stateChanged() }
        }
        if running && hasPermissionIssue {
            pause()
            queueSharing.clear()
            status = "denied"
            note = "Recording paused. Location access changed."
            sink?.stateChanged()
        } else if wantsStart && manager.authorizationStatus != .notDetermined {
            beginWhenAllowed()
        } else if !hasPermissionIssue && status == "denied" {
            status = today == nil ? "idle" : "paused"
            note = "Location permission restored."
            sink?.stateChanged()
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard running else { return }
        if (error as? CLError)?.code == .denied {
            pause()
            queueSharing.clear()
            status = "denied"
            note = "Location access is unavailable."
        } else { note = "Waiting for a GPS signal" }
        sink?.stateChanged()
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if lookingSince != nil { look(at: locations); return }
        guard running, var day = today else { return }
        var changed = false
        let (fixes, ended) = keep(locations.filter { $0.timestamp >= minFixDate })
        for fix in fixes {
            if fix.timestamp.timeIntervalSince(day.start) > 14 * 3600 {
                finish(at: Date())
                return
            }
            guard let point = TrackPoint(fix, after: points.last, segment: day.segment) else { continue }
            do { try store.append(point, to: day) }
            catch { failSaving(error); return }
            if let previous = points.last, previous.segment == point.segment,
               point.t - previous.t < 45_000 {
                if (point.speed ?? 0) > 0.8 {
                    day.distance += (point.speed ?? 0) * (Double(point.t - previous.t) / 1000)
                } else if point.speed == nil && point.distance(to: previous) > max(5, point.accuracy) {
                    day.distance += point.distance(to: previous)
                }
                if let speed = point.speed, let prior = previous.speed, speed > 0,
                   abs(speed - prior) < 5, speed < 55 {
                    day.peakSpeed = max(day.peakSpeed, min(speed, prior))
                }
            } else {
                detector.reset()
                filteredElevation = nil
                elevationAnchor = nil
            }
            if let altitude = point.alt {
                let avg = (filteredElevation ?? altitude) * 0.8 + altitude * 0.2
                filteredElevation = avg
                let anchor = elevationAnchor ?? avg
                if anchor - avg >= 8 {
                    day.descent += anchor - avg
                    elevationAnchor = avg
                } else { elevationAnchor = max(avg, anchor) }
            }
            queueSharing.receive(point, background: UIApplication.shared.applicationState == .background,
                                 history: points)
            if let name = detector.receive(point) { day.liftNames.append(name) }
            points.append(point)
            day.count = points.count
            day.lastFix = point.date
            changed = true
        }
        if changed {
            today = day
            if startedWithoutFixAt != nil { note = ""; startedWithoutFixAt = nil }
            do { try store.save(day) }
            catch { failSaving(error); return }
            sink?.fixesAvailable()
        }
        if ended { finishAutomatically() }
    }
}
