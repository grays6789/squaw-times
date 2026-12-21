# KT Times group server

This optional Cloudflare Worker lets a small group of iPhones contribute to the same board. It runs independently of the private web preview. You control the Cloudflare account, database and invitations. No server is provisioned by the source package. The recorder works without this service.

## Verify locally

Use Node.js 24 or newer. From this directory run `node test.mjs`. The tests create a temporary in-memory SQLite database from the supplied migrations, adapt the Worker database interface and check bearer authentication, app-origin preflight requests, privacy, daily and hourly counts, median waits, deduplication, opt-out and day rollover. Synthetic GPS summaries exercise queue timing, uphill detection on Wa She Shu, isolation from Alpine, repeat submissions and expiry. The scheduler tests use fake HTTP responses and exercise overlapping triggers, pre-opening checks, failure recovery and expiry. Test credentials exist only in memory. This is a local integration test. Check the deployed service with consenting testers before relying on any field data.

## Deploy the service

1. Open a terminal in this directory and sign in with `npx wrangler@4 login`.
2. Run `npx wrangler@4 d1 create squaw-times-beta`. If the CLI asks to edit the configuration automatically, decline to avoid adding a second binding. Copy the returned database UUID into the existing `database_id` field in `wrangler.jsonc`. Keep the binding name `DB`.
3. Apply the schema with `npx wrangler@4 d1 migrations apply squaw-times-beta --remote`. Existing installations need all pending migrations through `0009_resume.sql` before deploying this Worker.
4. Run `npx wrangler@4 deploy`. Record the HTTPS workers.dev origin. The contribution and group endpoints deny access until the next step. The supplied configuration enables read-only public wait aggregates. Set PUBLIC_WAITS to false before deployment if existing testers did not consent to public results.
5. On a private machine, run `node tokens.mjs 5` to create five independent tester tokens. Change the number to the size of your group, up to 64. Keep the entire one-line JSON array in a password manager. Run `npx wrangler@4 secret put BETA_TOKENS` and paste the complete array into the hidden prompt. Keep the array out of the app, code repository, URLs and screenshots.
6. Give each tester the Worker origin and **only their own 64-character token**, without quotes or brackets, through a private channel. Use a separate token per skier. A shared token makes the whole group count as one person. After connecting, test an opt-in contribution, an independent second device, and a third distinct participant before expecting counts to appear.

To revoke a token, remove it from the array in the password manager, then put the updated array into the same Worker secret. For a replacement, use a fresh token. If possible, let the tester erase today's contribution first. Old tokens cannot access the service after revocation. To pause all access, remove the Worker secret.

## Public viewing

With `PUBLIC_WAITS` set to the string `true`, `GET /api/waits` returns only today's aggregate waits and provisional queue signals. Supply no credentials or query parameters. The response omits uphill events. Traffic maps are empty and the endpoint never reads traffic tables. Check it over HTTPS after deployment, then set `publicWaitHost` in Web/beta.js to the bare Worker hostname before distribution. The viewer automatically fetches today's board on launch. In an unconfigured test build use **Lifts → Community waits → View waits only**. A preset host must never contain a secret.

## Client contract

Send requests to `https://<worker>.<account>.workers.dev/api/board`. Include the `Authorization` header with `Bearer ` followed by the tester's token on every GET, POST and DELETE. Use `credentials: "omit"`. The bundled WKWebView's file origin sends `Origin: null`. CORS allows the preflight without credentials. Every request to /api/board needs a valid token. The Worker ignores cookies and client-provided account IDs.

- `GET` accepts an optional `?date=YYYY-MM-DD` in Tahoe time. The response contains `date`, `counts`, `lifts` and `unlocked`. Each location has a whole-day `total` and separate `hours`. A missing value means insufficient data. The special key `all` represents all recorded ski activity across the mountain.
- `POST` accepts JSON with any combination of `hits`, `waits`, `queue` and `ascents` for today. The maximum payload is 256 KiB, 3,000 hits or 128 waits. Each hit includes `date`, `hour` and either `trailId` or `cellId`. Each wait includes `liftId`, `end` in epoch milliseconds, `seconds`, `method` (gps only), `lane` (all, single or regular), plus `quality` of at least 0.65 for GPS. Keep raw tracks and coordinates on the phone. Reads return exact estimates regardless of uploads. The legacy unlocked flag is true.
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

Build 6 sends cumulative pass counts for each run, 150 m cell and whole mountain by Tahoe hour, using a random recording ID. The highest count for a recording, contributor, spot and hour wins, so retries or stale uploads cannot add laps. Separate recordings add together. The board returns these as `passes` alongside legacy unique skier `counts`. Older data cannot reconstruct repeat laps. A threshold of three distinct contributors applies to each reported value, including each hour. Wait medians use the latest observation per tester and lift from the last 15 minutes. At least three testers and one report within five minutes are required. Only GPS measurements count. Manual submissions are ignored.

The service retains a pseudonymous day key, location IDs and hours, and the latest boarding and wait duration per lift during the day. On the first authenticated request after Tahoe midnight, it saves previous days' qualifying aggregate counts and clears those days' individual records. If the service becomes idle, cleanup waits until the next request. Make a request the following day or delete the beta database after testing. Database backups may follow the hosting provider's own retention policy.

This is a cooperative beta. A token verifies access to the group, not a physical ski visit. Results describe participating testers, not all resort guests. Neither rider telemetry nor a wait estimate establishes lift or trail access.

[Cloudflare D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Automatic lift checks

The Worker has a five-minute Cloudflare Cron Trigger. Once deployed, it checks [Snowy Roads](https://snowyroads.app/api/v2/resort?destination=palisades) for Palisades and Alpine in one request, even with all phones locked or closed. If that report fails validation or is unavailable, it checks [Liftie](https://github.com/pirxpilot/liftie) for each mountain. Confirm permission for downstream use before sharing provider data more widely. The licensed resort adapter adds one optional request. The independent Icecoast integration adds two optional requests. Each request carries an app identifier. The scheduler never forwards skier information, tester tokens or device headers. A provider refusal ends that attempt.

The server and app share `../Web/hours.js` and `../Web/snowy.js`. Keep both directories together when deploying. The scheduler evaluates the window in Pacific time, starts three hours before the planned opening and runs through the planned close. For example, an 8:30 a.m. start gives a 5:30 a.m. first check. A 9 a.m. start gives a 6 a.m. first check. Outside the active season or window, the trigger exits without contacting any provider. Update the shared schedule as hours change and redeploy the Worker. A planned time alone never establishes a lift or trail opening.

The D1 table `ski_status_feed` holds a single row per source. Each five-minute slot is claimed before fetching. Duplicate triggers and repeated app refreshes cannot multiply provider requests. A failed call retains the last useful observation with its original timestamp. Today's authenticated GET may include `snowyLifts` (Snowy Roads records), `icecoast` (licensed third-party status), `palisadesReport` (resort records) and `palisades` or `alpine` (Liftie status records). Each Snowy Roads record includes the mapped `id`, `status` and `observedAt` in Unix milliseconds. The Worker matches resort lift IDs, including distinct Base to Base directions, and preserves `wind` and `partial` separately. The provider collection time describes the age of the retrieved report. It does not tell you when an individual lift last changed status. The Worker discards all wait fields from this source. A fresh Snowy Roads report takes precedence over both Liftie records. Each Liftie record has `lifts.timestamp` in epoch milliseconds and `lifts.status` keyed by lift name. The server omits unavailable observations, observations at least 15 minutes old, records from other Tahoe dates and data outside the scheduled window. No status information appears on historical board reads. The app must retrieve the updated board to show new results.

For an existing beta, run `npx wrangler@4 d1 migrations apply squaw-times-beta --remote` to install all pending migrations, then run `npx wrangler@4 deploy` to publish the schedule and Worker. Check the Cron Triggers section in the Cloudflare dashboard. Trigger updates may take time to propagate. Removing tester access alone does not stop the scheduler. To stop provider requests, set `"crons": []` under `triggers` and deploy again.

[Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

## Optional Palisades report

No first-party credentials or live wait estimates are provided. When authorized by the resort, configure your own HTTPS adapter with the Worker secret PALISADES_REPORT_URL. Use PALISADES_REPORT_TOKEN if the adapter needs a bearer credential. Neither value belongs in Xcode or in Git. The adapter must return JSON in the following shape.

```json
{"lifts":[{"id":"l-kt-22","status":"open","minutes":12,"observedAt":1769018400000}]}
```

Use the stable lift IDs in Web/mountain.json. The example is intentionally stale. Return observedAt as UTC epoch milliseconds, the original time of observation. Status can be open, closed, hold, scheduled or delayed. Omit minutes when there is no estimate. The Worker reads only these fields and suppresses stale reports, estimates for unavailable lifts and invalid minute values. Test locally with synthetic fixtures before connecting a feed. Liftie and locally entered notes remain separate. Group reports never go to the resort.

## Optional Icecoast lift status

[Icecoast](https://icecoast.us/developers/us-ski-resort-api) supplies individual lift operating states for [Olympic Valley](https://icecoast.us/mountains/palisades-tahoe-olympic-valley) and [Alpine Meadows](https://icecoast.us/mountains/palisades-tahoe-alpine-meadows). This independent source supplies no wait estimates. Credit Icecoast for these statuses. Keep resort reports and participating skiers’ measurements separately labeled. This adapter is independent of any provider accessed directly on a phone.

1. Obtain the appropriate license and a [server key](https://icecoast.us/docs/getting-started/authentication) from Icecoast. The free tier is for personal, non-commercial projects, with the allowance shown in the provider dashboard. The advertised commercial Pro plan is $25 per month for 100,000 requests as of December 2026. Confirm current terms before launch. Dataset redistribution and resale require a separate agreement.
2. Apply all D1 migrations, including `0003_icecoast.sql`, and deploy the Worker. The migration preserves existing cache rows. From this directory run `npx wrangler@4 secret put ICECOAST_API_KEY` and paste the secret into the prompt. The Worker accepts only server keys with the `icecoast_sk_` prefix. Never put the key in Git, Xcode, the URL, or the app’s settings.
3. At the next scheduled check, the Worker sends `X-API-Key` to the fixed [Icecoast lifts endpoint](https://icecoast.us/docs/reference/lifts/list) once for each mountain UUID. Each request reads at most 50 rows. This covers the current inventories of 26 and 13 lifts. With the default schedule, the maximum is 254 requests per day or 7,874 per 31-day month per deployment. Repeated client reads use D1. Worker fetches stop if the secret is deleted with `npx wrangler@4 secret delete ICECOAST_API_KEY`.
4. Check today’s authenticated board for an optional `icecoast` array. Rows contain `name`, `observedAt` (Unix milliseconds from `last_observed_at`), `side` (Palisades or Alpine), and `status` (open, closed, hold, scheduled, or delayed). The adapter excludes stale, untimed, unknown, and wrong-mountain rows. If a provider request fails, the last successful observation may still appear until it is 15 minutes old. Icecoast's upstream collection schedule may be slower than five minutes, so the array can be absent even with a working key. Confirm the value and age of a fresh record before relying on coverage.
