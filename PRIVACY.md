# KT Times privacy policy

Effective December 21, 2026 · [Contact support](mailto:Grayson@tigertail.design) · [Support](SUPPORT.md)

KT Times is an independent ski tracker for Palisades Tahoe and Alpine. **You can view available lift waits without giving the app your location or sharing a recording.** Recording a day, sharing lift observations, sharing pass counts and enabling notifications are separate choices.

## What stays on your phone

If you start recording, the app uses precise location, time, altitude, speed and GPS accuracy to identify descents, lift rides and possible waits. A recording you start can continue while your screen is locked or the app is in the background. Pause or finish it to stop recording. You can change location permission in iPhone Settings.

The app keeps your GPS track and imported GPX files locally. It does not send your raw route to the community server. The iPhone recorder archive and **My day** can each hold a copy. Delete both to remove a day. Browser recordings use local browser storage. Device backups and any GPX files you export are under your control. Exported files contain precise locations and times.

## What you can share

Sharing is off by default. Turning it on during a recording may include earlier activity from that session. You can also choose to contribute a recorded day's eligible summaries.

| Choice | What the server receives | Why |
| --- | --- | --- |
| GPS waits and lift activity | Lift identifier, timing, seconds waited, measurement method and quality, a possible stop and subsequent progress toward the lift, and summaries of uphill progress, elevation gain and duration | Estimate waits, identify changing lines and check for uphill movement |
| Pass counts | Trail or 150 m area, Tahoe date and hour, number of passes and a random recording identifier | Count repeated descents and avoid counting retries twice |
| iPhone lift alerts | Apple push notification token, subscription settings and a code derived from the invitation | Deliver and manage alerts through Apple Push Notification service |

A lift and boarding time can reveal a precise location. Area and trail summaries can reveal where and when you skied. Treat these as sensitive even without coordinates. The service publishes group results only after at least three different participant codes qualify. **Anyone can read public lift wait estimates and queue warnings** on servers with public reads enabled. The public waits endpoint excludes pass histories, individual submissions and uphill events. Other participants cannot see your live dot or full route through the board. Small groups may still allow someone to infer participation.

## Who processes information

- The iPhone group service uses HTTPS and is designed for Cloudflare Workers and D1. Only connect to a server you trust. Its operator manages invitations and can access the summaries it receives. Your invitation is saved in the iPhone Keychain. The board uses a daily code derived from the invitation to prevent duplicate votes. A group organizer may know which invitation belongs to you.
- The private web preview uses its hosting service and a daily code derived from your signed-in identity for contributions. It is separate from the iPhone server.
- The app contacts our Cloudflare service for Icecoast lift status and contacts Snowlist for wait forecasts. Our server requests the lift reports from Icecoast without forwarding your IP address. The app sends no ski tracks or personal reports to those feeds. Network services receive normal connection information, including your IP address. This website, kttimes.app, is hosted on Cloudflare and sets no cookies or analytics. Cloudflare receives normal connection information when you visit. The web version of the lift list keeps favorites and display settings in your browser's local storage. Opening an external link is subject to that site's privacy practices.
- If you email support, we receive your address and what you choose to send. We use that information to respond and troubleshoot. Please leave out passwords, invitation tokens and GPS files.

KT Times does not sell your information, serve ads or use your skiing to track you across other companies’ apps or websites.

## Retention and deletion

- A live queue observation stops counting after 90 seconds. A group restart stops counting after 60 seconds. An uphill signal stops counting after four minutes. Expired records are removed on a subsequent cleanup. Completed waits count toward live estimates for at most 15 minutes.
- After midnight in Tahoe, the next scheduled cleanup or group board request converts eligible traffic into totals and removes prior individual wait and pass records. The web preview does this on the next board request. An inactive service can retain records until cleanup runs. Historical group totals have no automatic expiration.
- To remove today's contributions, turn off sharing and select **Lifts → Privacy → Withdraw today’s shared reports** while connected, before disconnecting and before Tahoe midnight. This does not delete local files or undo group totals already compiled for earlier days. Disconnecting alone does not withdraw submissions.
- Turn off iPhone alerts from the bell before disconnecting. This requests removal of the subscription. Subscriptions expire after 30 days without renewal and are removed at the next configured notification check. Withdrawal of ski reports and alert cancellation are separate.
- For access, correction or deletion requests, contact [Grayson@tigertail.design](mailto:Grayson@tigertail.design). Include the date and service involved. For a separately operated group server, also contact its organizer. We may need more information to identify a record. Earlier combined totals cannot be traced back through an individual account in the board.

We will post changes here with an updated effective date.
