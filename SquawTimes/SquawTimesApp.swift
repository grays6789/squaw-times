import SwiftUI
import UIKit
import UniformTypeIdentifiers

@main
struct SquawTimesApp: App {
    @UIApplicationDelegateAdaptor(LiftNotificationDelegate.self) private var notificationDelegate
    @StateObject private var recorder = Recorder.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            MainSurface(recorder: recorder)
                .onChange(of: phase) { phase in
                    if phase == .active {
                        recorder.activeAgain()
                        LiftAlerts.shared.restore()
                    }
                }
        }
    }
}

private struct MainSurface: View {
    @ObservedObject var recorder: Recorder
    private let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web")

    var body: some View {
        Group {
            if let index {
                // Match Web/style.css --navy behind the status bar. Keep WebKit
                // inside the safe area so controls never sit under the camera.
                MapWebView(recorder: recorder, index: index)
                    .background(Color(.sRGB, red: 18 / 255, green: 43 / 255, blue: 61 / 255)
                        .ignoresSafeArea(.container, edges: .top))
                    .background(Color.white.ignoresSafeArea())
                    .sheet(isPresented: $recorder.showRecorder) {
                        RecorderPanel(recorder: recorder, standalone: false)
                            .preferredColorScheme(.light)
                    }
                    .modifier(ExportPresentation(recorder: recorder, enabled: !recorder.showRecorder))
                    .fileImporter(isPresented: $recorder.showImport, allowedContentTypes: [
                        UTType(filenameExtension: "gpx") ?? .xml, .xml
                    ], onCompletion: recorder.readGPX)
            } else {
                RecorderPanel(recorder: recorder, standalone: true)
            }
        }
        // Light status icons over navy, independently of the light web content.
        .preferredColorScheme(index == nil ? .light : .dark)
    }
}

private struct ActivitySheet: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [file], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

private struct ExportPresentation: ViewModifier {
    @ObservedObject var recorder: Recorder
    let enabled: Bool

    func body(content: Content) -> some View {
        content
            .sheet(item: Binding(get: { enabled ? recorder.shared : nil },
                                 set: { if enabled { recorder.shared = $0 } }),
                   onDismiss: recorder.clearTemporary) { track in
                ActivitySheet(file: track.url)
            }
            .alert("GPS recorder", isPresented: Binding(
                get: { enabled && recorder.alertMessage != nil },
                set: { if !$0 && enabled { recorder.alertMessage = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: { Text(recorder.alertMessage ?? "") }
    }
}
 
private struct RecorderPanel: View {
    @ObservedObject var recorder: Recorder
    let standalone: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var deleteCandidate: SkiDay?
    @State private var confirmingEnd = false

    private var primary: String {
        if recorder.running { return "Pause" }
        if recorder.today != nil { return "Resume" }
        return "Start recording"
    }

    private func timeText(_ interval: Int) -> String {
        String(format: "%d:%02d:%02d", interval / 3600, (interval / 60) % 60, interval % 60)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 25) {
                    hero
                    if recorder.hasPermissionIssue {
                        Button("Open location settings") {
                            if let link = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(link) }
                        }
                        .font(.headline)
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        Text("On this iPhone").font(.title2.bold())
                        Text("The recorder saves precise location while your screen is locked. Pause or finish your day to stop GPS. A GPX export includes your route and timestamps.")
                            .fixedSize(horizontal: false, vertical: true)
                            .foregroundColor(.secondary)
                    }
                    if !recorder.previous.isEmpty {
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Recorded days").font(.title2.bold())
                            ForEach(recorder.previous) { day in
                                Divider()
                                dayRow(day)
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 20)
            }
            .navigationTitle("GPS recorder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !standalone {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { dismiss() }
                    }
                }
            }
        }
        .confirmationDialog("Finish this recording?", isPresented: $confirmingEnd, titleVisibility: .visible) {
            Button("Finish day") { recorder.stop() }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Days with GPS points will stay in your archive.") }
        .confirmationDialog("Delete this native recording permanently?", isPresented: Binding(
            get: { deleteCandidate != nil },
            set: { if !$0 { deleteCandidate = nil } }
        ), titleVisibility: .visible, presenting: deleteCandidate) { day in
            Button("Delete recording", role: .destructive) { recorder.remove(day) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("Exported files and any separate copy saved in My Day will remain.") }
        .modifier(ExportPresentation(recorder: recorder, enabled: true))
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Image(systemName: recorder.running ? "location.fill" : "location")
                    .foregroundColor(.accentColor)
                Text(recorder.running ? "Recording" : (recorder.today == nil ? "Ready" : "Paused"))
                    .font(.headline)
                Spacer()
                if let point = recorder.points.last, recorder.today != nil {
                    Text("±\(Int(point.accuracy.rounded())) m").font(.subheadline.monospacedDigit())
                }
            }
            TimelineView(.periodic(from: .now, by: recorder.running ? 1 : 60)) { context in
                Text(timeText(recorder.today?.seconds(at: context.date) ?? 0))
                    .font(.custom("HelveticaNeue-Bold", size: 58, relativeTo: .largeTitle))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            if !recorder.note.isEmpty {
                Text(recorder.note).font(.subheadline).fixedSize(horizontal: false, vertical: true)
            }
            if recorder.today != nil && recorder.points.count > 1 {
                RoutePreview(points: recorder.points).frame(height: 130).accessibilityHidden(true)
            }
            HStack(alignment: .top, spacing: 10) {
                metric("Travel", String(format: "%.1f mi", (recorder.today?.distance ?? 0) / 1609.344))
                metric("Descent", "\(Int((recorder.today?.descent ?? 0) * 3.28084)) ft")
                metric("Lift rides", "\(recorder.today?.liftNames.count ?? 0)")
            }
            if let name = recorder.today?.liftNames.last {
                Text("Last detected lift · \(name)").font(.subheadline)
            }
            HStack(spacing: 12) {
                Button {
                    if recorder.running { recorder.pause() } else { recorder.start() }
                } label: {
                    Text(primary).frame(maxWidth: .infinity, minHeight: 32)
                }
                .buttonStyle(.borderedProminent)
                .tint(.black)
                if recorder.today != nil {
                    Button { confirmingEnd = true } label: {
                        Text("Finish").frame(minHeight: 32)
                    }
                    .buttonStyle(.bordered).tint(Color.primary)
                }
            }
            if let day = recorder.today, day.count > 0 {
                Button { recorder.export(day) } label: {
                    Label("Share GPX so far", systemImage: "square.and.arrow.up").font(.headline)
                }
                .tint(Color.primary)
            }
        }
        .padding(20)
        .background(Color(red: 0.90, green: 0.95, blue: 0.985), in: RoundedRectangle(cornerRadius: 22))
    }

    private func metric(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value).font(.headline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.65)
            Text(label).font(.subheadline).foregroundColor(.secondary)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func dayRow(_ day: SkiDay) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(day.start.formatted(date: .abbreviated, time: .shortened)).font(.headline)
            Text("\(timeText(day.seconds(at: day.end ?? day.start)))   ·   \(Int(day.descent * 3.28084)) ft down   ·   \(day.liftNames.count) lift rides")
                .font(.subheadline.monospacedDigit()).foregroundColor(.secondary)
            if !day.liftNames.isEmpty {
                Text(day.liftNames.joined(separator: "  /  ")).font(.subheadline)
            }
            HStack {
                if !standalone && recorder.today == nil {
                    Button { recorder.openOnMap(day) } label: {
                        Label("Map", systemImage: "map").frame(minHeight: 44)
                    }.tint(Color.primary)
                    Spacer(minLength: 4)
                }
                Button { recorder.export(day) } label: {
                    Label("Share GPX", systemImage: "square.and.arrow.up").frame(minHeight: 44)
                }.tint(Color.primary)
                Spacer()
                Button(role: .destructive) { deleteCandidate = day } label: {
                    Image(systemName: "trash").frame(width: 44, height: 44)
                }.accessibilityLabel("Delete recording")
            }
        }
    }
}

private struct RoutePreview: View {
    let points: [TrackPoint]

    var body: some View {
        Canvas { context, size in
            guard let start = points.first, let end = points.last else { return }
            let strideBy = max(1, points.count / 700)
            var track = Swift.stride(from: 0, to: points.count - 1, by: strideBy).map { points[$0] }
            track.append(end)
            let xFactor = max(0.01, cos(start.lat * .pi / 180)) * 111_320
            let locations = track.map { (($0.lng - start.lng) * xFactor, ($0.lat - start.lat) * 111_132) }
            let xs = locations.map { $0.0 }, ys = locations.map { $0.1 }
            let minX = xs.min() ?? 0, minY = ys.min() ?? 0
            let w = max(20, (xs.max() ?? 0) - minX), h = max(20, (ys.max() ?? 0) - minY)
            let scale = min((Double(size.width) - 16) / w, (Double(size.height) - 16) / h)
            var path = Path()
            var last = CGPoint.zero
            for (i,xy) in locations.enumerated() {
                let centerX = Double(size.width) / 2 + (xy.0 - minX - w / 2) * scale
                let centerY = Double(size.height) / 2 - (xy.1 - minY - h / 2) * scale
                last = CGPoint(x: centerX, y: centerY)
                if i == 0 || track[i].segment != track[i-1].segment || track[i].t - track[i-1].t > 90_000 {
                    path.move(to: last)
                } else { path.addLine(to: last) }
            }
            context.stroke(path, with: .color(.black), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            let marker = CGRect(x: last.x - 5, y: last.y - 5, width: 10, height: 10)
            context.fill(Path(ellipseIn: marker), with: .color(.accentColor))
        }
    }
}
