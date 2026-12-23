# KT Times · iPhone release checklist

Build 12 · December 20, 2026 · [Support](SUPPORT.md) · [Privacy](PRIVACY.md)

## App Store Connect fields

| Field | Draft |
| --- | --- |
| Name | KT Times |
| Subtitle | Lift waits and ski tracking |
| Category | Sports |
| Privacy policy URL | https://kttimes.app/privacy/ |
| Support URL | https://kttimes.app/support/ |
| Support email | Grayson@tigertail.design |

**Description**

Check lift status and recent waits on both sides of Palisades Tahoe. See how long participating skiers have been waiting, spot possible delays and tell community measurements apart from forecasts. Save your favorite lifts or explore runs from the mountain map.

Record your ski day to review speed, vertical and repeat descents. Recording is optional. When you record, sharing waits and passes without your name is on by default and can be turned off. Community results depend on participation and GPS quality. KT Times is independent of Palisades Tahoe and Ikon Pass. Check resort signs and patrol instructions for actual access.

## Before sending to review

- [ ] Confirm the name, seller identity, bundle identifier, branding rights and permission to redistribute each feed, forecast, map and font. Retain license and attribution records. Do not advertise a live Ikon connection without approved access.
- [ ] [Deploy the Worker](Server/README.md) with a dedicated D1 database, all migrations and five-minute schedule. Verify guest access without credentials. Set the production hostname in the build and test on a clean install with location denied. Keep credentials out of source.
- [ ] The pilot accepts at most 64 private invitations. Before open contributions, provision independently revocable participant credentials, abuse controls and rate limits. A token represents one contributor, not proof of a real skier. Load test peak holiday traffic, including repeated snapshots, lock-screen updates, expiry, withdrawal and midnight cleanup. Monitor latency, billing and failed scheduled refreshes without retaining personal payloads.
- [ ] Verify [opt-in push](Server/PUSH.md) on a physical TestFlight device, including denial, delivery and revocation. Confirm the APNs environment and bundle ID match the signed build.
- [ ] Confirm retention and deletion in the production deployment, test the email inbox and public URLs while signed out and update disclosures for additional providers or diagnostics. Review the privacy manifest against the final binary and App Store Connect responses. The current manifest lists precise and coarse location, fitness, user ID, device ID and other user content for app functionality, linked to a user, with no cross-app advertising tracking. Review any support data collected outside the app.
- [ ] Complete on-mountain validation below, accessibility checks, age rating, distribution regions, export compliance, screenshots and the App Review contact. Choose a signing team, archive and upload through [Xcode or Xcode Cloud](README.md). Verify the processed TestFlight build before selecting it for review.

## Review notes to adapt after deployment

Open Lifts to browse with location denied. Expand Upper Mountain or Lower Mountain, choose a lift and open its details. Live reports may be absent outside operating hours or without enough participants. Open Data sources to see how measurements and predictions work. Tap the bell to review settings without enabling notifications.

No skiing is needed to review the app. Tap the date at the top (Today) → Sample day, or My day → Try sample, to open a clearly labeled simulated ski day with lift rides, runs and lift waits. Live community waits appear only when three skiers report at the same lift, so the Lifts screen may show forecasts instead of measured waits during review. This preview is separate from the live board and saved days. In My day, choose Record a day to see setup or Import GPX to review a timed GPS recording from Palisades Tahoe. Review my passes shows repeated descents. A real recording uses precise location to distinguish nearby terminals and continues with the screen locked so a skier can put the phone in a pocket. Pause or finish to stop. Record a day shows two checked boxes for sharing waits and pass counts, with a notice that Start GPS shares them anonymously; either can be unchecked. Lifts → Privacy contains withdrawal and deletion instructions.

Supply a working test invitation privately in App Review Information for any remaining restricted features. Keep test submissions isolated from public statistics. Never publish reviewer credentials here.

## Field validation plan

Use an independent observer's clock with consenting testers. Record anonymous trial numbers, side, lift, device model, entry and actual boarding time, any pause, reported seconds or exclusion reason, and time the result reached another phone. Avoid collecting raw routes by default.

1. Target at least 100 observed waits across KT-22, Wa She Shu, both Base to Base terminals, Summit Six, Yellow and beginner lifts. Include walk-ons, mixed groups, genuine long stops, friend meetups, abandons, staff rides and parallel queues. Start some recordings late and test outside the 85 m live detection radius.
2. Test groups of two, three, four and five. Confirm four restarts stay silent, a fifth produces one tentative alert and a fresh transition to open confirms it. Compare phones with screens locked and unlocked. Check that one stationary skier cannot trigger a group stop and that reports clear after movement, network loss or withdrawal. Simulate stale, delayed, duplicated and out-of-order submissions separately.
3. Report detection rate including misses, wrong-lift rate, median and 90th percentile absolute timing error, false warnings, notification delay and battery use by lift. Compare estimates at entry with the actual eventual wait, separately from measuring the completed ride. Use different days for tuning and validation.
4. Verify delayed detection at Base to Base Alpine and investigate missed detections at Wa She Shu before making accuracy claims. Simulated routes cannot establish field performance.

### Comparing against Palisades

While standing at the back of the line, record the numbers **at entry** from lift details. Time the entire wait independently to the moment of boarding. Never fill in a missing prediction from a later screen. Include trials with no prediction to measure coverage.

Use a private JSON array with one object per completed trial. Each object has four fields, `actualSeconds` from the independent timer and `kt`, `measured`, `external` in minutes from Joining now, Live Wait Time and Palisades estimate respectively. Enter null for missing numbers, warnings, My wait and displays such as <5. Do not enter zero for a range. Keep trial files outside the repository.

Run `node Tests/field-score.mjs /path/to/observations.json` locally. Compare mean absolute error (MAE), signed bias and the 90th percentile absolute error in minutes. Positive bias means overprediction. Each head-to-head comparison includes only rides with both numbers available at entry. Report coverage and the number of comparable rides alongside errors. Run separately by lift and traffic condition before pooling results.
