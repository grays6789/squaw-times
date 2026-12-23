import Foundation
import CoreLocation

struct TrackPoint: Codable {
    let lat: Double
    let lng: Double
    let alt: Double?
    let accuracy: Double
    let speed: Double?
    let heading: Double?
    let t: Int64
    let segment: Int

    var date: Date { Date(timeIntervalSince1970: Double(t) / 1000) }
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lng) }
    func distance(to previous: TrackPoint) -> Double {
        let dx = (lng - previous.lng) * 111_320 * cos((lat + previous.lat) * .pi / 360)
        return hypot(dx, (lat - previous.lat) * 111_132)
    }

    init?(_ fix: CLLocation, after last: TrackPoint?, segment: Int) {
        guard CLLocationCoordinate2DIsValid(fix.coordinate),
              fix.horizontalAccuracy >= 0, fix.horizontalAccuracy <= 65,
              (-3600.0 ... 5.0).contains(fix.timestamp.timeIntervalSinceNow) else { return nil }
        // A rough fix beats losing a ride in a cabin or deep trees, but only
        // when nothing better has arrived for a while.
        if fix.horizontalAccuracy > 35 {
            guard let last, last.segment == segment,
                  fix.timestamp.timeIntervalSince(last.date) >= 10 else { return nil }
        }
        lat = fix.coordinate.latitude
        lng = fix.coordinate.longitude
        accuracy = fix.horizontalAccuracy
        alt = (0.0 ... 25.0).contains(fix.verticalAccuracy) && fix.altitude.isFinite ? fix.altitude : nil
        // Without a trustworthy speed reading, movement is worked out from the positions.
        speed = (0.0 ... 60.0).contains(fix.speed) && fix.speedAccuracy <= 4 ? fix.speed : nil
        heading = (0.0 ..< 360.0).contains(fix.course) ? fix.course : nil
        t = Int64((fix.timestamp.timeIntervalSince1970 * 1000).rounded())
        self.segment = segment
        if let last {
            let seconds = Double(t - last.t) / 1000
            guard seconds > 0 else { return nil }
            if last.segment == segment && seconds < 45 {
                guard distance(to: last) <= 65 * seconds + accuracy + last.accuracy else { return nil }
            }
        }
    }

    var bridgeValue: [String: Any] {
        let a: Any = alt.map { $0 as Any } ?? NSNull()
        let s: Any = speed.map { $0 as Any } ?? NSNull()
        let h: Any = heading.map { $0 as Any } ?? NSNull()
        return [
            "lat": lat, "lng": lng, "alt": a, "accuracy": accuracy,
            "speed": s, "heading": h, "t": t, "segment": segment, "timestamp": t,
            "coords": ["latitude": lat, "longitude": lng, "altitude": a,
                       "accuracy": accuracy, "speed": s, "heading": h] as [String: Any]
        ]
    }
}

/// What the skier agreed to share, and with which server.
struct Sharing: Codable, Equatable {
    var host: String
    var waits: Bool
    var passes: Bool

    init?(host: String, waits: Bool, passes: Bool) {
        guard waits || passes, BoardCredentials.accepts(host) else { return nil }
        self.host = host
        self.waits = waits
        self.passes = passes
    }
}

struct SkiDay: Codable, Identifiable {
    let id: UUID
    let start: Date
    var end: Date? = nil
    var activeSince: Date? = nil
    var elapsed: Double = 0
    var segment: Int = 0
    var count = 0
    var lastFix: Date? = nil
    var distance = 0.0
    var peakSpeed = 0.0
    var descent = 0.0
    var liftNames: [String] = []
    /// Started on its own at the mountain. Optional so older recordings still open.
    var auto: Bool? = nil
    /// False until the page has a copy for My day.
    var handed: Bool? = nil
    /// Kept with the day so sharing carries on if iOS restarts the app mid-day.
    var sharing: Sharing? = nil
    /// Random. The page and the background upload use the same one, so the
    /// server never counts a pass twice.
    var passKey: String? = nil

    mutating func suspend(at date: Date) {
        if let from = activeSince { elapsed += max(0, date.timeIntervalSince(from)) }
        activeSince = nil
    }

    func seconds(at date: Date) -> Int {
        max(0, Int(elapsed + (activeSince.map { max(0, date.timeIntervalSince($0)) } ?? 0)))
    }

    var fileStem: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "America/Los_Angeles")
        f.dateFormat = "yyyy-MM-dd-HHmm"
        return "KT-Times-" + f.string(from: start)
    }
}

/// Append-only point files keep a full day of tracks off the main UI update path.
/// A damaged final line after a crash is safe to ignore.
struct TrackStore {
    private var folder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("SkiDays", isDirectory: true)
    }
    private func file(_ id: UUID, _ ext: String) -> URL {
        folder.appendingPathComponent(id.uuidString).appendingPathExtension(ext)
    }

    func prepare() throws {
        var url = folder
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true,
                attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var settings = URLResourceValues()
        settings.isExcludedFromBackup = true
        try url.setResourceValues(settings)
    }

    func days() throws -> [SkiDay] {
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        return files.filter { $0.pathExtension == "json" }.compactMap { url -> SkiDay? in
            guard let data = try? Data(contentsOf: url) else { return nil }
            return try? JSONDecoder().decode(SkiDay.self, from: data)
        }.sorted { $0.start > $1.start }
    }

    func points(_ day: SkiDay) -> [TrackPoint] {
        guard let data = try? Data(contentsOf: file(day.id, "jsonl")) else { return [] }
        let decoder = JSONDecoder()
        return data.split(separator: 10).compactMap { try? decoder.decode(TrackPoint.self, from: Data($0)) }
    }

    func save(_ day: SkiDay) throws {
        try JSONEncoder().encode(day).write(to: file(day.id, "json"),
            options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func append(_ point: TrackPoint, to day: SkiDay) throws {
        let url = file(day.id, "jsonl")
        var line = try JSONEncoder().encode(point)
        line.append(10)
        if !FileManager.default.fileExists(atPath: url.path) {
            try line.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } else {
            let h = try FileHandle(forWritingTo: url)
            defer { try? h.close() }
            try h.seekToEnd()
            try h.write(contentsOf: line)
        }
    }

    func remove(_ day: SkiDay) throws {
        for type in ["jsonl", "json"] {
            let url = file(day.id, type)
            if FileManager.default.fileExists(atPath: url.path) {
                try FileManager.default.removeItem(at: url)
            }
        }
    }

    func gpx(_ day: SkiDay) throws -> URL {
        try temporary(name: day.fileStem + ".gpx", text: gpxText(day))
    }

    func gpxText(_ day: SkiDay) throws -> String {
        let samples = points(day)
        guard !samples.isEmpty else { throw ArchiveError.empty }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        var xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <gpx version="1.1" creator="KT Times" xmlns="http://www.topografix.com/GPX/1/1" xmlns:st="urn:squaw-times:v1">
        <trk><name>\(day.fileStem)</name>
        """
        var previous: TrackPoint?
        for p in samples {
            if previous == nil || p.segment != previous?.segment || p.t - (previous?.t ?? p.t) > 90_000 {
                if previous != nil { xml += "</trkseg>" }
                xml += "<trkseg>"
            }
            xml += "<trkpt lat=\"\(p.lat)\" lon=\"\(p.lng)\">"
            if let a = p.alt { xml += "<ele>\(a)</ele>" }
            xml += "<time>\(f.string(from: p.date))</time><extensions><st:accuracy>\(p.accuracy)</st:accuracy>"
            if let speed = p.speed { xml += "<st:speed>\(speed)</st:speed>" }
            xml += "</extensions></trkpt>\n"
            previous = p
        }
        xml += "</trkseg></trk></gpx>\n"
        return xml
    }

    func temporary(name: String, text: String) throws -> URL {
        let safe = String(name.filter { $0.isLetter || $0.isNumber || "-_. ".contains($0) }.prefix(90))
        let ext = (safe as NSString).pathExtension.lowercased()
        guard ["gpx", "json", "txt", "csv", "geojson"].contains(ext), !safe.hasPrefix("."),
              text.utf8.count <= 32 * 1024 * 1024 else { throw ArchiveError.invalidFile }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("SharedTracks")
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(safe)
        try Data(text.utf8).write(to: url, options: [.atomic, .completeFileProtection])
        return url
    }

    func clearSharedCopies() {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("SharedTracks")
        try? FileManager.default.removeItem(at: dir)
    }
}

enum ArchiveError: LocalizedError {
    case empty, invalidFile
    var errorDescription: String? {
        switch self {
        case .empty: return "No GPS fixes are available yet. Wait for a clear signal outdoors."
        case .invalidFile: return "Choose a valid GPX track smaller than 32 MB."
        }
    }
}
