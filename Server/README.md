# KT Times group server

This optional Cloudflare Worker lets a small group of iPhones contribute to the same board. It runs independently of the private web preview. You control the Cloudflare account, database and invitations. No server is provisioned by the source package. The recorder works without this service.

## Verify locally

Use Node.js 24 or newer. From this directory run `node test.mjs`. The tests create a temporary in-memory SQLite database from the supplied migrations, adapt the Worker database interface and check bearer authentication, app-origin preflight requests, privacy, daily and hourly counts, median waits, deduplication, opt-out and day rollover. Synthetic GPS summaries exercise queue timing, uphill detection on Wa She Shu, isolation from Alpine, repeat submissions and expiry. The scheduler tests use fake HTTP responses and exercise overlapping triggers, pre-opening checks, failure recovery and expiry. Test credentials exist only in memory. This is a local integration test. Check the deployed service with consenting testers before relying on any field data.

## Deploy the service

The workflow `.github/workflows/group-server.yml` does steps 2 to 4 for you. It runs on every push to `main` that touches the Worker, and from the Actions tab with **Run workflow**. It uses the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs **Account → D1 → Edit** as well as Workers Scripts edit. The workflow finds the `squaw-times-beta` database by name, creating it on the first run, so the `database_id` placeholder in `wrangler.jsonc` can stay. If `ICECOAST_API_KEY` is set it is copied into the Worker for lift alerts. To make invites without a terminal, run **Make group server invite tokens** (`.github/workflows/group-invites.yml`) from the Actions tab. It replaces `BETA_TOKENS` with fresh tokens and leaves a download, kept for one day, listing one token per skier. Save that file in a password manager and delete the download. Or create `BETA_TOKENS` yourself, as in step 5, in the Worker's Cloudflare dashboard under **Settings → Variables and Secrets**.

To deploy by hand instead:

1. Open a terminal in this directory and sign in with `npx wrangler@4 login`.
2. Run `npx wrangler@4 d1 create squaw-times-beta`. If the CLI asks to edit the configuration automatically, decline to avoid adding a second binding. Copy the returned database UUID into the existing `database_id` field in `wrangler.jsonc`. Keep the binding name `DB`.
3. Apply the schema with `npx wrangler@4 d1 migrations apply squaw-times-beta --remote`. Existing installations need all pending migrations through `0009_resume.sql` before deploying this Worker.
4. Run `npx wrangler@4 deploy`. Record the HTTPS workers.dev origin. The contribution and group endpoints deny access until the next step. The supplied configuration enables read-only public wait aggregates. Set PUBLIC_WAITS to false before deployment if existing testers did not consent to public results.
5. On a private machine, run `node tokens.mjs 5` to create five independent tester tokens. Change the number to the size of your group, up to 64. Keep the entire one-line JSON array in a password manager. Run `npx wrangler@4 secret put BETA_TOKENS` and paste the complete array into the hidden prompt. Keep the array out of the app, code repository, URLs and screenshots.
6. Give each tester the Worker origin and **only their own 64-character token**, without quotes or brackets, through a private channel. Use a separate token per skier. A shared token makes the whole group count as one person. After connecting, test an opt-in contribution, an independent second device, and a third distinct participant before expecting counts to appear.

To revoke a token, remove it from the array in the password manager, then put the updated array into the same Worker secret. For a replacement, use a fresh token. If possible, let the tester erase today's contribution first. Old tokens cannot access the service after revocation. To pause all access, remove the Worker secret.

## Automatic sign-up

Anyone with the genuine KT Times app on a real iPhone can contribute without an invitation. On first launch the app calls `GET /api/join` for a one-time challenge, makes an App Attest key, has Apple attest it with the SHA-256 of the challenge, and posts `{challenge, keyId, attestation}` to `POST /api/join`. `attest.mjs` checks the certificate chain against Apple's App Attestation root, the nonce, the key ID, the app ID (`APP_ATTEST_APP_ID`, set by the deploy workflow from the `APPLE_TEAM_ID` secret), the counter and the App Attest environment. The Worker then returns a random install token and stores only its hash in `ski_installs`. That token works on `/api/board` exactly like an invitation. Lift alerts stay invitation-only because push delivery is sized for a small group. Each network gets 10 sign-up attempts a day. Without `APP_ATTEST_APP_ID` the endpoint returns 503 and the app stays view-only. Run `node Server/join-test.mjs` to check Apple's published sample attestation and the routes.

## Public viewing

With `PUBLIC_WAITS` set to the string `true`, `GET /api/waits` returns only today's aggregate waits and provisional queue signals. Supply no credentials or query parameters. The response omits uphill events. Traffic maps are empty and the endpoint never reads traffic tables. Check it over HTTPS after deployment, then set `publicWaitHost` in Web/beta.js to the bare Worker hostname before distribution. The viewer automatically fetches today's board on launch. In an unconfigured test build use **Lifts → Community waits → View waits only**. A preset host must never contain a secret.

## Client contract

Send requests to `https://<worker>.<account>.workers.dev/api/board`. Include the `Authorization` header with `Bearer ` followed by the tester's token on every GET, POST and DELETE. Use `credentials: "omit"`. The bundled WKWebView's file origin sends `Origin: null`. CORS allows the preflight without credentials. Every request to /api/board needs a valid token. The Worker ignores cookies and client-provided account IDs.

- `GET` accepts an optional `?date=YYYY-MM-DD` in Tahoe time. The response contains `date`, `counts`, `lifts` and `unlocked`. Each location has a whole-day `total` and separate `hours`. A missing value means insufficient data. The special key `all` represents all recorded ski activity across the mountain.
- `POST` accepts JSON with any combination of `hits`, `waits`, `queue` and `ascents` for today. The maximum payload is 256 KiB, 3,000 hits or 128 waits. Each hit includes `date`, `hour` and either `trailId` or `cellId`. Each wait includes `liftId`, `end` in epoch milliseconds, `seconds`, `method` (gps only), plus `quality` of at least 0.65 for GPS. Keep raw tracks and coordinates on the phone. Reads return exact estimates regardless of uploads. The legacy unlocked flag is true.
- `DELETE` removes this tester's contributions for today. It cannot remove their share of previous aggregate counts.

## Live line and uphill activity

An optional `queue` object includes only `liftId`, `start`, `end`, `seconds`, `quality` and `partial`, plus an optional boolean `stalled` for a detected pause after progress. A pause requires at least 90 seconds in line. Send current GPS observations during a recording with wait sharing enabled. Omit this key for an unrelated update. Send `queue: null` when leaving the line. The Worker accepts complete observations of 20–5,400 seconds, quality of at least 0.65 and a last observation under 90 seconds old.

The `ascents` array accepts up to eight GPS summaries per request. The fields are `liftId`, `boardedAt`, `observedAt`, `queueSec`, `riseM`, `progressM`, `durationSec` and `quality`. Times use Unix milliseconds. A qualifying summary follows a 15–5,400 second line wait, documents 30–180 seconds of travel, at least 85 m of progress along the cable and 12 m of elevation gain, and has quality of at least 0.75. The Worker checks travel speed and mapped lift dimensions. Partial observations, manual timers, carpets and stale activity cannot establish a possible reopening.

The response for today includes `activity` only when enough riders contribute on the same lift. It is keyed by lift ID. No GPS tracks or individual line positions appear in this response.

- `queued` carries a count `n`, the newest observation's `age` in seconds and the median elapsed `minutes` rounded down. The client expires the group at `ttlMs`. At least three distinct paused reports under a minute old must represent two thirds or more of the active cohort to set `stalled`. This describes how long participating skiers have already waited. Their final waits can be longer.
- `restart` requires five distinct participants resuming in a 60-second window. A queued report with `advancing: true` must follow a confirmed stop from the same participant at that lift within 60 seconds. A change of line start beyond four seconds, withdrawal, boarding or expiration breaks the chain. Restart evidence never enters the completed wait estimate.
- `uphill` carries the rider count `n` and the latest proof time `at` in Unix milliseconds. Three separate authenticated contributors must have recent qualifying uphill observations within four minutes. A line alone never triggers this signal. Keep it separate from resort status and follow signage and patrol instructions.

Each tester's daily key retains one current activity record. Newer evidence replaces the older record across lifts. An ascent clears the line observation, and resending the same proof cannot renew its timestamp. Expiry is enforced on reads. The Worker also purges expired activity on authenticated requests and scheduled checks. Erasing today's contributions removes current activity immediately. Trusted invitations reduce double counting, but a modified client could fabricate summaries and the service does not independently verify the sensors.

## What the counts measure

Build 6 sends cumulative pass counts for each run, 150 m cell and whole mountain by Tahoe hour, using a random recording ID. The highest count for a recording, contributor, spot and hour wins, so retries or stale uploads cannot add laps. Separate recordings add together. The board returns these as `passes` alongside legacy unique skier `counts`. Older data cannot reconstruct repeat laps. Pass counts and visits have no minimum: a single contributor's values are returned (`minTraffic` in `board.mjs`). Totals saved before this change kept a threshold of three. Wait medians use the latest observation per tester and lift from the last 15 minutes. At least three testers and one report within five minutes are required. Only GPS measurements count. Manual submissions are ignored.

The service retains a pseudonymous day key, location IDs and hours, and the latest boarding and wait duration per lift during the day. On the first authenticated request after Tahoe midnight, it saves previous days' qualifying aggregate counts and clears those days' individual records. If the service becomes idle, cleanup waits until the next request. Make a request the following day or delete the beta database after testing. Database backups may follow the hosting provider's own retention policy.

This is a cooperative beta. A token verifies access to the group, not a physical ski visit. Results describe participating testers, not all resort guests. Neither rider telemetry nor a wait estimate establishes lift or trail access.

[Cloudflare D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Automatic lift checks

The iPhone and web app use a read-only Cloudflare Worker independent of skier accounts. Its only public route is [GET /api/status](https://kt-times-status.graysonflynn114.workers.dev/api/status). It serves resort (`resort`) and Icecoast (`icecoast`) statuses for Palisades and Alpine. The app retrieves Snowlist forecasts separately. No skier identifiers, credentials or coordinates go to the providers. Only Snowlist supplies modeled wait times.

The deployment workflow uses the GitHub secrets `ICECOAST_API_KEY`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. It deploys `status.jsonc` with Wrangler and checks both mountain inventories. Keep the Icecoast server key out of the app, logs and URLs. Confirm the right to use every provider in commercial releases, including the resort feed.

The status Worker shares one durable cache across requests. The scheduler checks both sides once per five-minute slot from three hours before the planned opening through the planned close in `Web/hours.js`. Outside that window the endpoint returns an empty list. On deployment a separate diagnostic validates the key and mountain mapping. Neither failed fetches nor cache reads renew timestamps. Only observations from the current Tahoe day can appear. Icecoast can go hours between checks, so the app labels any status older than 15 minutes with its time. Alerts still require a report less than 15 minutes old.

`resort.mjs` reads the resort's public lift feed. It needs no key, but it is undocumented and can change or close without notice. The resort leaves lifts marked open overnight, so the Worker reports `scheduled` before the posted opening time and `closed` after the posted closing time. `planned: true` marks a status that came from those hours, and the app never announces an opening from it. A feed not updated since an earlier Tahoe day is ignored. Its wait times were blank for every lift on Dec 22, 2026, so they are not read. Push alerts still use Icecoast only.

The resort's report time in Icecoast (`last_observed_at`) can stay the same for hours while the report is still current. Each check therefore requests the mountain record with its lifts, and uses Icecoast's `last_successful_sync_at` as the observation time when the resort report is from the same Tahoe day. The deployment diagnostic logs both ages and fails when no status is usable during lift hours.

Run `node Server/status-test.mjs` and `node Server/test.mjs` from the repository root for offline coverage. The separate community Worker can also consume Icecoast reports for push alerts. Its D1 migration history is preserved and old provider rows are ignored.

## Joining now

The optional `lifts[id].prediction` object contains integer `minutes` and `ttlMs` up to 60,000. The original `minutes` field remains the completed median. Both endpoints compute the same prediction. The server uses existing reports without storing a new history. No person identifier, individual entry time or position leaves the aggregation step.

1. For each person's latest verified boarding on a lift within 15 minutes, subtract the measured duration to recover entry time. Fit wait duration against entry time using the median of pairwise slopes at least two minutes apart. Require at least four consistent observations spanning four minutes of entries and three minutes of boardings, with a boarding less than three minutes ago. Suppress noisy trends and limit extrapolation to 22 minutes from the middle entry.
2. Check for changes in the number of active reporters joining in consecutive two-to-five-minute windows. Skip the first minute for GPS qualification. Require three distinct reports in each window and at least five completed reports spanning five minutes. Exclude anyone already used in the boarding cohort. Compare the recent count against the prior window and the observed rate of participating boarders. A large change supported by both comparisons can adjust the projection. These are counts of participants, so changes in participation can mimic a rush.
3. Limit the result to nine minutes below or twelve above the completed median before rounding. Suppress the prediction during a group stop or when median time already spent in line exceeds the prediction by at least three displayed minutes. The prediction expires with its earliest input deadline or after one minute. Snowlist is independent of this calculation.

Run `node Tests/prediction-replay.mjs 590374` from the repository root to reproduce the five simulated scenarios. Each runs 1,000 trials. Mean absolute error and the 90th percentile use the same trials for the median and the new display, including measured fallback where available. Rows without a displayed community time are excluded. This comparison tests a queue model with constant service capacity and variable arrivals, delayed GPS verification, missed reports and outliers. It cannot establish performance at an actual lift. See the [field protocol](../RELEASE.md) for paired observations.
