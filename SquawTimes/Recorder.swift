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

    func setQueueSharing(_ host: String, enabled: Bool) {
        if enabled && (wantsStart || running || (status == "paused" && today != nil)) { queueSharing.enable(host) }
        else { queueSharing.clear() }
    }

    private var wantsStart = false
    private var elevationAnchor: Double?
    private var filteredElevation: Double?
    private var minFixDate = Date.distantPast
    private var startedWithoutFixAt: Date?

    var running: Bool { status == "recording" }
    var hasPermissionIssue: Bool {
        manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted ||
            (manager.authorizationStatus != .notDetermined && manager.accuracyAuthorization != .fullAccuracy)
    }

    override init() {
        super.init()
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
                if open.activeSince != nil, let last = open.lastFix, -last.timeIntervalSinceNow < 90 * 60 {
                    wantsStart = true
                }
                open.suspend(at: open.lastFix ?? open.start)
                try store.save(open)
                today = open
                status = "paused"
                note = "Recovered a paused recording. Resume or finish your day."
            }
        } catch { self.alertMessage = "The local archive could not be opened. " + error.localizedDescription }
    }

    /// The navigation setting also uses the motion sensors, which helps in trees and
    /// cabins but costs power. Fall back to plain GPS before the battery runs out.
    private func chooseAccuracy() {
        let device = UIDevice.current
        let low = device.batteryState == .unplugged && device.batteryLevel >= 0 && device.batteryLevel < 0.3
        let wanted = low ? kCLLocationAccuracyBest : kCLLocationAccuracyBestForNavigation
        if manager.desiredAccuracy != wanted { manager.desiredAccuracy = wanted }
    }

    @objc private func batteryChanged() {
        DispatchQueue.main.async { [weak self] in self?.chooseAccuracy() }
    }

    func start() {
        guard !running else { sink?.stateChanged(); return }
        wantsStart = true
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
            return
        }
        beginWhenAllowed()
    }

    private func beginWhenAllowed() {
        guard wantsStart else { return }
        guard UIApplication.shared.applicationState == .active else { return }
        wantsStart = false
        guard !hasPermissionIssue else {
            queueSharing.clear()
            status = "denied"
            note = "Enable While Using the App and Precise Location in iPhone Settings to record."
            showRecorder = true
            sink?.stateChanged()
            return
        }
        let date = Date()
        let resuming = today != nil
        var day = today ?? SkiDay(id: UUID(), start: date)
        if resuming { day.segment += 1 }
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
        note = "Looking for a GPS signal"
        minFixDate = date
        startedWithoutFixAt = date
        manager.allowsBackgroundLocationUpdates = true
        manager.startUpdatingLocation()
        sink?.stateChanged()
    }

    func activeAgain() {
        if wantsStart && manager.authorizationStatus != .notDetermined { beginWhenAllowed() }
        sink?.stateChanged()
        sink?.fixesAvailable()
    }

    private func closeSensor() {
        wantsStart = false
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
        queueSharing.clear()
        closeSensor()
        if var day = today {
            let date = Date()
            day.suspend(at: date)
            day.end = date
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
        guard running, var day = today else { return }
        var changed = false
        for fix in locations where fix.timestamp >= minFixDate {
            if fix.timestamp.timeIntervalSince(day.start) > 14 * 3600 {
                stop()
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
            queueSharing.receive(point, background: UIApplication.shared.applicationState == .background)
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
    }
}
