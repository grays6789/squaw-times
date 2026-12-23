# KT Times for iPhone

An independent ski tracker for Palisades Tahoe and Alpine. On iPhone, a skippable three-slide tour introduces lift waits, day replay and recording. After the tour the app opens on Lifts. **Record a day** opens setup. Only **Start GPS** requests location and begins recording. **My day → GPS controls & archive** opens the same recorder’s native timer, signal accuracy and file history. Tap a name to see it on the map or check how a wait was measured. Stars save favorites. GPS recording, local replay and the bundled map work without a server.

[Privacy](PRIVACY.md) · [Support](SUPPORT.md) · [Release checklist and review notes](RELEASE.md)

The public app name is **KT Times**. The Xcode project, scheme, bundle identifier, storage keys and existing service URLs keep their original identifiers for compatibility.

## Put this build on your iPhone

1. Clone this repository or download and unzip the complete source. On a Mac with Xcode 26 or later, open **SquawTimes.xcodeproj** at the repository root. Choose the shared **SquawTimes** scheme. No packages or map keys are required.
2. In **SquawTimes target → Signing & Capabilities**, select your Apple Developer team. Keep automatic signing on. The proposed bundle ID is **design.tigertail.kttimes**. Use a unique registered identifier that belongs to your team. Enable Push Notifications for that identifier and regenerate matching provisioning profiles before signing. Select the same ID in App Store Connect.
3. For a direct test, select a paired iPhone running iOS 16 or later and click Run. For TestFlight, use an Apple Developer Program team and create the matching iOS app in [App Store Connect](https://appstoreconnect.apple.com/apps).
4. Select **Any iOS Device (arm64)** in Xcode. Use **Product → Archive**. In Organizer choose **Distribute App → App Store Connect → Upload**. Check version and build number. Increase the build number for subsequent uploads or allow Xcode to manage it.
5. After processing, complete any required compliance questions for the actual build. In **TestFlight → Internal Testing**, add the build and your account to a group. Open the invitation in TestFlight on your iPhone.

For cloud builds, connect this repository to Xcode Cloud, select the shared scheme, add an Archive action for iOS and choose a TestFlight distribution post-action. The project has no separate XCTest target. The simulator script only checks the app and never signs or uploads it. Keep signing keys and tester tokens out of this public repository.

[Apple upload instructions](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) · [Internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)

## Lift list and refresh schedule

Tap **Upper Mountain** or **Lower Mountain** to fold or reopen that part of the list. The app remembers these choices separately for Palisades, Alpine, favorites and open lifts. The offline bundle contains 44 lift entries, including both directions of Base to Base and the mapped carpets. Groups describe the terrain served. The Tram, Funitel and Wa She Shu provide upper access. KT-22 is in Lower Mountain. These groups are a browsing aid, not official patrol sectors.

The phone preloads the map, trails, lift geometry and typical winter hours. Seven small carpets have no individual timetable in this build. A fresh time-stamped status takes precedence over hours. The app restores today’s observations from local storage and discards them when the Tahoe date changes. Typical hours never qualify a lift for the Open filter.

While Today is visible, the app checks on launch or return and at five-minute clock boundaries, beginning three hours before the planned opening and continuing through 4 PM Pacific. The winter defaults are 6 AM on weekdays and 5:30 AM on weekends and selected holidays with early gondola access. These defaults come from the [resort hours](https://www.palisadestahoe.com/mountain-information/hours-of-operation) and [Mountain Report](https://www.palisadestahoe.com/mountain-information/mountain-report). November 21 through May 31 is a planning window. Update Web/hours.js and Server/schedule.mjs together for changed seasonal dates, holiday windows and special hours. The iPhone cannot guarantee periodic polling while suspended. The optional server runs scheduled checks independently after deployment. Five-minute checks can return the same Icecoast observation.

## Five-minute walkthrough

- Start in **Lifts → Today**. Switch between Palisades and Alpine. Use **Open** and **On hold**, or tap a star, open **Saved**, then select a lift. Start a GPS recording before skiing. The app measures waits automatically. Test while stationary and avoid using the phone while moving.
- **Map** opens with reported open lifts on the selected mountain. Tap a chair to focus on its cable, then expand the card for wait details and nearby mapped runs. Nearby means the run begins within 260 m of the mapped top. It does not imply a connection or permission to ski there. The north arrow shows orientation. Use Layers for all lifts, runs or both. Zooming in reveals trails on the overview. A missing time is gray. Five orange-to-red colors represent 0–4, 5–9, 10–14, 15–19 and 20+ minutes. Locked 10–19 minute ranges use the lower shade. Dashed lift lines indicate restricted service. Tap the list icon to find a reported run by name. Search works across both mountains. Tap a run, then **Traffic** to see daily or hourly participation. **Areas** uses 150 m squares.
- **My day** opens saved days and imports in **Both**. Dashed blue lift rides and solid orange descents share one timeline and replay. **Lifts** filters the list while keeping descents on the map. Tap a recorded descent to open it in **Both**. Toggle the gray mountain trail network under **Map layers**. When viewing a single trail or descent, small blue dots mark nearby lift stations. These are location references and do not indicate whether a lift is open. Select a lift or run to focus, then tap **Full day** for the overview or **My day** for the log. The live recorder starts on **Lifts**, with **Both** and **Runs** available. A run is everything skied between two lift rides, so run and ride totals normally match. In Traffic choose Runs or Areas, use Find run or tap the map, then choose a bar or step through hours with the arrows. Show all clears the selection.
- Start a real recording outside. Choose While Using and Precise Location. Test with the screen locked, then pause, resume, finish and export to Files. A force-quit interrupts recording. Recovered sessions reopen paused. Verify actual wait accuracy against a stopwatch on snow.

## Lift data

Lift status and hours come first from the resort's public lift feed (`Server/resort.mjs`), with [Icecoast](https://icecoast.us/developers) covering lifts it leaves out and outages. The app reads the [public cache](https://kt-times-status.graysonflynn114.workers.dev/api/status) without location permission or a group account. It checks the mountain, lift and original observation time. Icecoast can go hours between checks, so a report older than 15 minutes stays visible with its time and never triggers an alert. Reports expire when the Tahoe date changes. After closing, the resort marks the lifts it plans to run the next day as scheduled, usually within half an hour. The status Worker looks for that posting every 15 minutes until midnight, and the app shows it as tomorrow's plan, and overnight as today's plan, until the morning checks begin. The trail directory and map remain available. Use the [Mountain Report](https://www.palisadestahoe.com/mountain-information/mountain-report), signs and patrol for trail access.

Ahsoka and Big Carpet have approximate map positions. Only lifts with a matching report receive a status. A missing wait never counts as zero. KT Times measurements take priority over forecasts.

**Palisades estimate** uses the [Snowlist](https://snowlist.org/api) model with data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL and [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app uses only current, non-simulated predictions at matching base stations with a separate open lift report. Ambiguous gondola directions and wind holds are excluded. Snowlist forecasts display to the nearest five minutes. An outside estimate that rounds to zero displays as <5 min. KT Times GPS waits retain one-minute precision. Verified opening, measured waits and forecast minutes are independent. Tap a lift on the map to see the source of its wait time.

### Automatic queues and lift alerts

Standing within 60 m of a loader counts as waiting in line, including before a lift opens. The time counts in the personal log. When a line opens with a stop of five minutes or more, that wait and its live report stay on the phone, so the time before a lift opened never becomes the wait other skiers see. A confirmed climb afterwards still counts as evidence that the lift is running. A stop of five minutes or more farther from the loader, such as lunch, is not part of the line. A lodge within 60 m of a loader can still look like a line on the skier’s own screen.

A ride needs height. If the phone follows a cable, stops for 20 seconds and hasn’t climbed, the app withdraws the ride. This matters at Wa She Shu, where the Funitel cable passes 15 m from the loader.

Start a recording before reaching the terminal. The app times a slow approach near a unique loading station. It checks the boarding time against sustained uphill movement along the mapped cable. A provisional wait counts elapsed time so far. It is excluded from completed wait estimates. In a connected group, opt in to **Share GPS waits and lift activity**. The phone sends compact summaries of lift ID, timing, queue duration, accuracy score, distance and gain. No raw points leave the phone. Active line reports expire after 90 seconds and only groups of three or more appear. Pausing, ambiguous GPS or missing altitude can prevent detection.

**Line may be stopped** requires three distinct contributors and at least two thirds of the active queue. Each must have advanced in line before at least a minute of very little movement, with a current observation under a minute old. **Wait may be growing** requires a median elapsed time at least three displayed minutes longer than the current prediction or, when unavailable, the completed median. Neither can establish what a new arrival will wait. A warning temporarily replaces the headline number. Earlier results remain available in details.

The Alpine Base to Base gondola has an initial dip in the mapped profile. For this cable only, a continuous ride of at least 1,200 m with a climbing final section can confirm an earlier wait up to seven minutes after boarding. This still requires a net climb and adequate GPS throughout. We retain the original boarding time for freshness, so delayed observations alone cannot revive a stale estimate. The uphill alert window remains unchanged.

Open the bell on Lifts to manage notifications. A fresh transition to open can show “Headwall has opened!” Five distinct in-line stops followed by progress toward the same loader within one minute can show “Headwall likely open” after a non-open report. Lines that open with a long stop stay excluded from restart reports. When three distinct participants wait for at least 15 seconds each and then ride the same cable in four minutes, the app can flag a discrepancy with a recent non-open report. Each ascent needs at least 30 seconds, 85 m of forward travel and 12 m of supported elevation gain. This can also detect crew rides. An alert never changes access or marks a run open. Configure [iPhone push delivery](Server/PUSH.md) on the optional Worker for opted-in users. Real delivery needs a signed app, group server and Apple credentials. The web preview has in-app alerts while active.

**Joining now** predicts the full wait for a new arrival. The lift list and map prioritize this prediction when available. Tap the lift to see the measured median separately. Predictions require a connected [community server](Server/README.md) with at least four usable completed reports and expire within a minute. A missing prediction never counts as zero.

**Live Wait Time** shows the median of recent completed waits from at least three different participating skiers. Observations must be within 15 minutes, with one in the last five. Viewing exact minutes requires no GPS or contribution. Each skier contributes their latest verified wait per lift. GPS cannot reliably separate adjacent queues, so the estimate combines everyone at the same lift. Imported tracks cannot contribute waits. Personal observations are marked **My wait**. Treat all estimates as approximate.

## Testing with other skiers

The optional [private test group server](Server/README.md) runs on a separately provisioned Cloudflare Worker and D1 database. One person can use the recorder and map without deploying it. For shared results, set up the server, generate a different invitation for each tester and use **Lifts → Community waits → Connect group** at the bottom of the list. Invitations are saved to the iPhone Keychain. The app ships without a server address or credentials. Readers can choose **View waits only** with the server address alone. Contributors can opt into waits or traffic separately.

**My day → Review my passes** shows each descent once per named run and 150 m area. Ski the same run twice and it shows two passes. The trail that explains most of a descent is credited first. Any other trail needs its own stretch, 60 to 150 m depending on its length, where the first was not as good a match. Each descent’s map label uses the trail with the most matched distance. The detail view keeps the full sequence. Tap a trail in **Repeat laps** to open its hourly chart. Each pass belongs to the Tahoe hour when you first entered that trail or area. Whole mountain counts each descent once even if it crosses several trails.

Shared pass totals include every participant, even a single one. Lift waits still require three. Older reports with only unique skier counts are labeled separately. Disconnected phones show local passes only. Search lists lift areas A–Z with their runs underneath. These groups are for browsing and do not establish skiable connections. Read the server guide for retention, withdrawal and group setup.

## Privacy and testing limits

The native archive and My day can keep two separate local copies. Delete both to remove a day. GPX exports include precise coordinates, timestamps and available sensor measurements. Shared summaries omit raw routes but can reveal movement through lift IDs and times, trail IDs, and visited areas. Sharing is off by default. While locked, a separate JavaScriptCore instance uses the bundled detector for consented lift updates. The main interface catches up from the native archive in the foreground. Network access and iOS suspension can delay reports.

Before distribution, verify the build, physical background operation, battery use, network behavior, App Store privacy disclosures and export compliance. A successful simulator build does not establish on-snow accuracy.

## Website

[kttimes.app](https://kttimes.app) is built from `site/` by `node site/build.mjs` into `_site/`. The privacy and support pages are generated from PRIVACY.md and SUPPORT.md, so edit those files rather than the HTML. `/lifts/` is a web edition of the app built from Web/ with recording, My day, traffic and alerts turned off (`webEdition` in Web/board.js); those actions point to the App Store instead. Pushing to main deploys the site to the `kttimes-site` Cloudflare Worker with static assets (`.github/workflows/website.yml`, `site/wrangler.jsonc`) using the same Cloudflare secrets as the status service. Set `APP_STORE_URL` at the top of site/build.mjs once the App Store listing is live.

## Development

Run these checks in the repository root with Node.js 24 or newer.

```sh
bash ci_scripts/ci_pre_xcodebuild.sh
node --test Tests/tracking.cjs Tests/lifts.cjs Tests/wait-audit.cjs Tests/locked.cjs
node Tests/bridge.cjs
node Tests/pairing.cjs
node Tests/community-join.cjs
node Server/test.mjs
node Server/join-test.mjs
```

The GitHub workflow also installs a disposable simulator copy and tests navigation, both lift sections, the recorder bridge, zoom, replay and hourly traffic. The QA script is outside the distributed app.

On a Mac, run `bash ci_scripts/build_simulator.sh` for an unsigned Release build or `bash ci_scripts/archive_device.sh` to validate a separate unsigned iPhone archive. TestFlight requires a signed archive from Xcode or Xcode Cloud. The bundled native recorder lives in SquawTimes/. The Web/ folder contains the interface, GPS analysis and offline terrain. Keep the complete Web folder reference in Xcode.

## Map and terrain credits

Ski geometry and simulated track © OpenStreetMap contributors via [OpenSkiMap](https://tiles.openskimap.org/geojson/). The adapted database is included as Web/mountain.json under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [OpenStreetMap attribution](https://www.openstreetmap.org/copyright). Elevation data comes from the U.S. Geological Survey 3D Elevation Program. Web/ includes terrain, font and icon credits. Mapped names and alignments can differ from resort signage.
