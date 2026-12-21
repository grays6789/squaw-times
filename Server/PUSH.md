# Optional iPhone lift alerts

This feature needs a deployed [group Worker](README.md), an Apple Developer team with Push Notifications enabled, an APNs provider key, and a signed iPhone build for that team. Without these, the board still works and the Worker declines new push subscriptions. A successful subscription means the server recorded the device. Delivery still depends on Apple and the phone’s settings.

## Enable on a test group

1. Register the app’s bundle identifier with Apple, enable Push Notifications for it and use a provisioning profile with the matching entitlement. Create an APNs signing key for the intended environment. Keep the downloaded private key outside the project.
2. Follow the group setup in [README.md](README.md). Apply all D1 migrations with the command there. The group needs its own invitation list, a working scheduled lift feed and the latest Worker code.
3. In the Worker’s Cloudflare dashboard, add the five values below as **Secrets**. Keep the private key out of source control, browser code, logs and chat. Use separate Workers and databases for development and distribution.

| Secret | Value |
| --- | --- |
| `APNS_ENVIRONMENT` | `sandbox` for a development build or `production` for TestFlight and App Store builds |
| `APNS_TOPIC` | The exact signed iOS bundle identifier |
| `APNS_KEY_ID` | Apple’s 10-character key ID |
| `APNS_TEAM_ID` | The signing team’s 10-character team ID |
| `APNS_PRIVATE_KEY` | Complete multiline contents of the APNs `.p8` file, including the BEGIN and END lines |

4. Connect each tester to the correct group. Each tester opts in separately in the app and grants notification permission in iOS. A participant does not have to share their own location to receive alerts.
5. Run `node Server/push-test.mjs` from the repository root to check signing and the delivery rules with mock recipients and a local SQLite database. For a field test, check a signed physical device, the chosen APNs environment and an isolated test group. Do not inject fake activity into a live group.

## When an alert qualifies

The Worker checks fresh, group-wide ascent summaries against its own cached lift reports during the winter checking window. The resort feed takes precedence, followed by Snowy Roads, Icecoast and Liftie. A current open or partially open report suppresses alerts. Wind conditions alone, schedule defaults, unknown status and expired data do not establish a closure.

A fresh status change from closed, held, delayed or scheduled to open can send “Headwall has opened!” A still non-open report can trigger “Headwall likely open” after either five distinct queued skiers restart toward the same loader within one minute or three verified uphill riders appear in four minutes. All qualifying movements must postdate the report. Staff rides and queue reorganizations can look like loading. Follow signs, patrol and operators.

One atomic database claim prevents duplicate sends. A lift needs 15 minutes without qualifying activity before it can trigger another alert. An opening report uses its own claim, so earlier motion cannot suppress confirmation. Simultaneous alerts can share one notification. APNs gets a one-minute delivery deadline, a generic advisory, and the lift identifier for single-lift alerts. It receives no tracks, group invitations or skier identities. Delivery is best effort. Transient failures are not replayed after the event.

## Subscriptions and limits

The app uses authenticated `POST /api/alerts` with the same bearer invitation as the board. It sends `{"enabled":true,"device":"<hex APNs token>"}` to enable or renew and `{"enabled":false}` to remove. The server stores one device token, a separate invitation digest, the app and environment scope and renewal time per subscriber. There is no GPS history in this table. Disabling alerts removes the subscription independently of withdrawing the day’s skiing reports.

Subscriptions expire after 30 days without renewal. With push configured, the next notification check removes expired entries and invites removed from a valid group. Invalid or unregistered devices are removed on a terminal APNs device response. If retiring the Worker, delete the remaining entries from `ski_push_members` as well as revoking credentials.

This is for a private group of up to 64 invitations. Each recipient costs an outgoing request plus the shared database and provider calls. Use a Workers plan with sufficient subrequest and execution capacity for the entire group. The free tier’s 50-subrequest limit cannot handle 64 recipients in one invocation. Delivery to larger audiences needs a queue and separate dispatch workers.

[Apple provider authentication](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns) · [APNs requests](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns) · [APNs responses](https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns) · [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/)
