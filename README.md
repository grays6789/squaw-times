# Squaw Times for iPhone

An independent ski tracker for Palisades Tahoe and Alpine. The first screen lists lifts. Tap a name to see it on the map, time a line, compare nearby rides or check how a wait was measured. Stars save favorites. GPS recording, local replay and the bundled map work without a server.

## Put this build on your iPhone

1. Clone this repository or download and unzip the complete source. On a Mac with Xcode 26 or later, open **SquawTimes.xcodeproj** at the repository root. Choose the shared **SquawTimes** scheme. No packages or map keys are required.
2. In **SquawTimes target → Signing & Capabilities**, select your Apple Developer team. Keep automatic signing on. The proposed bundle ID is **com.squawtimes.mobile**. Use a unique registered identifier that belongs to your team. Select the same ID in App Store Connect.
3. For a direct test, select a paired iPhone running iOS 16 or later and click Run. For TestFlight, use an Apple Developer Program team and create the matching iOS app in [App Store Connect](https://appstoreconnect.apple.com/apps).
4. Select **Any iOS Device (arm64)** in Xcode. Use **Product → Archive**. In Organizer choose **Distribute App → App Store Connect → Upload**. Check version and build number. Increase the build number for subsequent uploads or allow Xcode to manage it.
5. After processing, complete any required compliance questions for the actual build. In **TestFlight → Internal Testing**, add the build and your account to a group. Open the invitation in TestFlight on your iPhone.

For cloud builds, connect this repository to Xcode Cloud, select the shared scheme, add an Archive action for iOS and choose a TestFlight distribution post-action. The project has no separate XCTest target. The simulator script only checks the app and never signs or uploads it. Keep signing keys and tester tokens out of this public repository.

[Apple upload instructions](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) · [Internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)

## Lift list and refresh schedule

Tap **Upper Mountain** or **Lower Mountain** to fold or reopen that part of the list. The app remembers these choices separately for Palisades, Alpine, favorites and open lifts. The offline bundle contains 44 lift entries, including both directions of Base to Base and the mapped carpets. Groups describe the terrain served. The Tram, Funitel and Wa She Shu provide upper access. KT-22 is in Lower Mountain. These groups are a browsing aid, not official patrol sectors.

The phone preloads the map, trails, lift geometry and typical winter hours. Seven small carpets have no individual timetable in this build. A fresh time-stamped status takes precedence over hours. The app restores recent observations from local storage and discards them after 15 minutes or when the Tahoe date changes. Typical hours never qualify a lift for the Open filter.

While Today is visible, the app checks on launch or return and at five-minute clock boundaries, beginning three hours before the planned opening and continuing through 4 PM Pacific. The winter defaults are 6 AM on weekdays and 5:30 AM on weekends and selected holidays with early gondola access. These defaults come from the [resort hours](https://www.palisadestahoe.com/mountain-information/hours-of-operation) and [Mountain Report](https://www.palisadestahoe.com/mountain-information/mountain-report). November 21 through May 31 is a planning window. Update Web/hours.js and Server/schedule.mjs together for changed seasonal dates, holiday windows and special hours. The iPhone cannot guarantee periodic polling while suspended. The optional server runs scheduled checks independently after deployment.

## Five-minute walkthrough

- Start in **Lifts → Today**. Tap a star, open **Saved**, then select a lift. **Time my wait** starts a manual measurement. Tap **Boarded** on entering the chair. Test while stationary and avoid using the phone while moving.
- Choose **Today → Sample day** to see clearly labeled simulated status, wait comparisons and traffic. On KT-22 the sample shows 14 minutes measured and an estimated 15 minutes from the resort. Headwall demonstrates the estimate-only case. Switch back to Today before looking at current conditions.
- **Map** switches between all features, lifts only and runs only. Search works across both mountains. Tap a run, then **Traffic** to see daily or hourly participation. **Areas** uses 150 m squares.
- **My day → Try sample** replays seven descents and seven lift rides. **Example.gpx** contains the same synthetic itinerary for import testing. Never submit simulated measurements to a group.
- Start a real recording outside. Choose While Using and Precise Location. Test with the screen locked, then pause, resume, finish and export to Files. A force-quit interrupts recording. Recovered sessions reopen paused. Verify actual wait accuracy against a stopwatch on snow.

## What the readings mean

**Palisades** is reserved for resort estimates. A first-party Ikon or Palisades feed is not included. Use the [official Mountain Report](https://www.palisadestahoe.com/mountain-information/mountain-report) to confirm access. A current reading entered manually is labeled **My note**, expires in 15 minutes and never contributes to the group. The optional server has a documented adapter for an authorized resort feed.

Lift status provided by [Liftie](https://liftie.info/?resorts=palisades,alpine) when available. The app requests timestamped status over HTTPS without sending a route or a tester token. Missing, stale and unmatched reports show as unavailable. Availability depends on this third-party service. Lift rides can include patrol and cannot establish opening. Follow posted closures and patrol instructions.

**Squaw Times** shows the median of recent completed waits from at least three different participating skiers. Observations must be within 15 minutes, with one in the last five. GPS measurements and manual timers stay separate. One shared wait unlocks minute estimates for that day. Personal observations are marked **My wait**. Treat all estimates as approximate.

## Testing with other skiers

The optional [private test group server](Server/README.md) runs on a separately provisioned Cloudflare Worker and D1 database. One person can use the recorder and map without deploying it. For shared results, set up the server, generate a different invitation for each tester and use **Lifts → Connect group** at the bottom of the list. Invitations are saved to the iPhone Keychain. The app ships without a server address or credentials. A tester can join without contributing and opt into waits or traffic separately.

Shared traffic counts unique participants on the selected Tahoe date and hour. Repeat laps count once within each time period. Groups smaller than three stay hidden. A disconnected phone shows only local recorded visits. Read the server guide for retention, withdrawal and group setup.

## Privacy and testing limits

The native archive and My day can keep two separate local copies. Delete both to remove a day. GPX exports include precise coordinates, timestamps and available sensor measurements. Shared summaries omit raw routes but can reveal movement through lift IDs and times, trail IDs, and visited areas. Sharing is off by default. A WebKit process suspended in the background catches up from the native archive when foregrounded. Group updates can be delayed until the phone is awake.

Before distribution, verify the build, physical background operation, battery use, network behavior, App Store privacy disclosures and export compliance. A successful simulator build does not establish on-snow accuracy.

## Development

Run these checks in the repository root with Node.js 24 or newer.

```sh
bash ci_scripts/ci_pre_xcodebuild.sh
node --test Tests/tracking.cjs Tests/lifts.cjs
node Tests/bridge.cjs
node Tests/pairing.cjs
node Server/test.mjs
```

The GitHub workflow also installs a disposable simulator copy and tests navigation, both lift sections, the recorder bridge, zoom, replay and hourly traffic. The QA script is outside the distributed app.

On a Mac, run `bash ci_scripts/build_simulator.sh` for an unsigned Release build or `bash ci_scripts/archive_device.sh` to validate a separate unsigned iPhone archive. TestFlight requires a signed archive from Xcode or Xcode Cloud. The bundled native recorder lives in SquawTimes/. The Web/ folder contains the interface, GPS analysis and offline terrain. Keep the complete Web folder reference in Xcode.

## Map and terrain credits

Ski geometry and simulated track © OpenStreetMap contributors via [OpenSkiMap](https://tiles.openskimap.org/geojson/). The adapted database is included as Web/mountain.json under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [OpenStreetMap attribution](https://www.openstreetmap.org/copyright). Elevation data comes from the U.S. Geological Survey 3D Elevation Program. Web/ includes terrain, font and icon credits. Mapped names and alignments can differ from resort signage.
