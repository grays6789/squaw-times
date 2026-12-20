import Foundation

/// Local, conservative audit of recent lift rides. No observation here can mark a lift open.
struct LiftDetector {
    private struct Mountain: Decodable { var lifts: [Lift] }
    private struct Lift: Decodable {
        var name: String
        var path: [[Double?]]
    }
    private struct Line {
        var name: String
        var lng: Double
        var lat: Double
        var dx: Double
        var dy: Double
        var length: Double
    }
    private struct Candidate {
        var line: Line
        var entered: TrackPoint
        var lastProgress: Double
        var confirmed: Bool
    }
    private var lines: [Line] = []
    private var possible: [Candidate] = []

    init() {
        guard let url = Bundle.main.url(forResource: "mountain", withExtension: "json", subdirectory: "Web"),
              let data = try? Data(contentsOf: url),
              let result = try? JSONDecoder().decode(Mountain.self, from: data) else { return }
        for l in result.lifts {
            guard let base = l.path.first, let top = l.path.last, base.count >= 2, top.count >= 2,
                  let x = base[0], let y = base[1], let ex = top[0], let ey = top[1] else { continue }
            let dx = (ex - x) * 111_320 * cos(y * .pi / 180)
            let dy = (ey - y) * 111_132
            let distance = hypot(dx,dy)
            guard distance > 100 else { continue }
            lines.append(Line(name: l.name, lng: x, lat: y, dx: dx / distance, dy: dy / distance, length: distance))
        }
    }

    mutating func reset() { possible.removeAll() }

    mutating func receive(_ p: TrackPoint) -> String? {
        func offset(_ line: Line) -> (Double, Double) {
            let x = (p.lng - line.lng) * 111_320 * cos(line.lat * .pi / 180)
            let y = (p.lat - line.lat) * 111_132
            return (x * line.dx + y * line.dy, abs(x * line.dy - y * line.dx))
        }
        if possible.isEmpty {
            for l in lines {
                let (q,side) = offset(l)
                if abs(q) < 65 && side < 45 {
                    possible.append(Candidate(line: l, entered: p, lastProgress: q, confirmed: false))
                }
            }
            return nil
        }

        var keep: [Candidate] = []
        for var c in possible {
            let (q,side) = offset(c.line)
            guard q >= -85, q <= c.line.length + 80, side < 55, c.entered.segment == p.segment else { continue }
            let elapsed = Double(p.t - c.entered.t) / 1000
            if !c.confirmed, elapsed >= 18, q > min(c.line.length * 0.65, 120),
               let alt = p.alt, let base = c.entered.alt, alt - base > 12,
               q > c.lastProgress, (p.speed ?? 3) < 11 {
                c.confirmed = true
                c.lastProgress = q
                possible = [c]
                return c.line.name
            }
            c.lastProgress = q
            keep.append(c)
        }
        possible = keep
        return nil
    }
}
