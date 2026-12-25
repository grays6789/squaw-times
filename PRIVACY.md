# KT Times privacy policy

Effective December 25, 2026 · [Contact support](mailto:Grayson@tigertail.design) · [Support](SUPPORT.md)

KT Times is an independent ski tracker for Palisades Tahoe and Alpine. **You can view available lift waits without giving the app your location or sharing a recording.** Recording and enabling notifications are separate choices. When you record, sharing lift waits and pass counts is on by default. No name or account is attached, but when few people have shared, a pass count may still show others where and when you skied. You can turn either off before you start or at any time.

## Location and recording

The iPhone welcome tour uses the map bundled with the app. It doesn’t start GPS, share anything or turn on notifications. You can replay it from **Map info** or **Privacy**. The app remembers on your device when you finish or skip the tour.

**Record a day** opens setup. When you tap **Start GPS**, the iPhone recorder uses precise location, timestamps, altitude, speed and GPS accuracy to identify runs, lifts and possible waits. Recording can continue when the app is in the background or your screen is locked. Nothing is recorded before 9:00 AM Tahoe time. If you start earlier, GPS stays on so recording can begin at 9:00, and earlier locations are discarded. Pause or end tracking to stop recording. Any recording still running at 4:30 PM Tahoe time ends and is saved then, unless you started or resumed it after 4:30 PM. You can change location permission in iPhone Settings.

**Start automatically** is off until you turn it on in **My day**. It needs **Always** location access. iOS then tells KT Times when your iPhone enters or leaves the base areas at Palisades Tahoe and Alpine, even if the app is closed. The app turns on precise location for up to 60 minutes to see whether you are in a lift line or riding a lift, and starts recording if you are. This happens from November through May, between 6 AM and 4 PM. If a day starts, it includes the time since you walked up to the line, but nothing before 9:00 AM. Other fixes from that check aren’t saved or sent. An automatic day ends about 20 minutes after you leave the mountain. The drive away isn’t recorded, and a visit without any skiing is deleted, at the latest at the end of the day. Turn it off in **My day → Start automatically**, or remove Always access in iPhone Settings.

The app keeps your GPS track and imported GPX data locally. **My day** and a backup inside the iPhone recorder can each hold a copy. Community reports do not contain your raw GPS track. GPX files you export can include precise locations and timestamps. Device backups and exported copies are managed separately from the app.

## Sharing

Nothing is shared unless you record. **When you tap Start GPS, sharing GPS waits and lift activity and sharing hourly pass counts are both on by default.** The setup screen says so above the Start GPS button and has a checkbox for each, so you can turn either off before you start. For automatic days you make the same two choices when you turn on **Start automatically**, where both are also checked by default. Those reports are sent during the day even if you don’t open the app. You can also change them during a recording in **Lifts → Privacy**, or withdraw today’s reports there. Joining the community board doesn’t share your history. Turning sharing on partway through a recording may include earlier activity from that session. You can also contribute eligible summaries from a saved recording for today.

- **GPS waits and lift activity.** Your group server can receive a lift identifier, timing, seconds waited, measurement method and quality, possible stops, progress in line and summaries of distance, elevation gain and duration on a lift. These reports help estimate waits and detect changes in queues and lift activity. If enabled, these reports continue in the background while you record, with the app closed or the phone locked.
- **Pass counts.** Your group server receives trail or 150 m area identifiers, the Tahoe date and hour, pass counts and a random recording identifier. This lets the service count repeat descents without counting a retry twice. If enabled, they are also sent in the background while you record.
- **iPhone lift alerts.** If you enable push notifications, your group server receives an Apple push notification token, subscription settings and a code derived from your invitation. The service uses these to deliver and manage alerts through Apple Push Notification service.

## Who can see reports

A lift and boarding time can identify a precise location. Trail and area summaries can reveal where and when you skied. Even in a group result, someone may be able to infer that you participated.

Lift waits, predictions and queue warnings require at least three qualifying participant codes. **Pass counts don’t.** Traffic shows a run, area and hour to anyone using the app’s community board as soon as one person shares a pass there, so when few people have shared, others may be able to tell where and when you skied. Counts never include your name, account or recording. Turn off hourly pass counts to keep yours on your iPhone. Days recorded before this change show only counts from at least three people. A community server can use these reports to compare arrival and boarding patterns and predict the wait for a new arrival. **Anyone can read aggregate lift waits, predictions and queue warnings** on servers that enable public access. The public waits endpoint excludes pass histories, individual reports and uphill events. Other skiers can’t see your live position or full route through the board.

The iPhone group service uses HTTPS and is designed for Cloudflare Workers and D1. Only connect to a server you trust. Its operator manages invitations and can access the summaries it receives. Your invitation is saved in the iPhone Keychain. The server uses a daily code derived from that invitation to prevent duplicate votes. A group organizer may know which invitation belongs to you.

On first launch the iPhone app joins the KT Times community board without an invitation. It uses Apple’s App Attest service to prove to the server that it is the genuine app on a real iPhone. The server receives a key identifier and Apple’s attestation for this app, which contain no name, account, location or device identifier, and returns a random token that is saved in the Keychain. The server keeps only a hash of that token. To limit repeated sign-ups it counts attempts per network for the day, using a hash of your IP address that it deletes the next day. Joining shares nothing else. Your waits and passes are only sent if you turn on sharing.

## Website and services

- **kttimes.app** is hosted on Cloudflare. The public lift list and map don’t record ski days. If you ask the browser to find you on the map, it can request your current location for that view. The web edition stores preferences, favorites and cached lift information in your browser. The site uses no advertising or analytics cookies.
- **Lift information.** KT Times checks its Cloudflare service for resort and Icecoast lift status and contacts Snowlist for modeled waits. Our server requests reports from the resort’s public lift feed and Icecoast without forwarding your IP address. These providers don’t receive your GPS track or ski reports from the app. Network services receive ordinary connection information, including your IP address. External links follow the destination site’s privacy practices.
- **App updates.** When you open the iPhone app, it asks Apple’s App Store which version of KT Times is current, and shows the App Store’s update page if yours is older. The request contains only the app’s public App Store ID, and Apple receives ordinary connection information, including your IP address.
- **Private web preview.** This separate test version stores recordings locally in your browser. Its hosting service uses a daily code derived from your signed-in identity for contributions. It is separate from the iPhone group server.
- **Support.** If you email us, we receive your address and what you choose to send. We use that information to respond and troubleshoot. Please leave out passwords, invitation tokens and GPS files.

KT Times does not sell your information, serve ads or use your skiing to track you across other companies’ apps or websites.

## Retention and deletion

### Recordings on your iPhone

Finish recording. In **My day**, open the saved day and tap **Delete this day**. This also removes the iPhone recorder’s backup copy of that day. Delete exported files separately. Deleting a local copy doesn’t withdraw shared reports.

### Shared reports

Before disconnecting and before midnight in Tahoe, turn off sharing and choose **Lifts → Privacy → Withdraw today’s shared reports** while connected. This removes today’s contributions without deleting your local files. Disconnecting alone doesn’t withdraw reports.

A live queue observation stops counting after 90 seconds, a group restart after 60 seconds and an uphill signal after four minutes. Completed waits count toward live estimates for up to 15 minutes. Cleanup removes expired records.

After Tahoe midnight, the next scheduled cleanup or group board request converts qualifying traffic into totals and removes prior individual wait and pass records. The private web preview does this on the next board request. An inactive service can retain records until cleanup runs. Historical group totals have no automatic expiration. Withdrawal doesn’t undo earlier combined totals.

### Alerts

Open the bell in **Lifts** and choose **Turn off iPhone alerts** before disconnecting. This requests removal of the subscription. Subscriptions expire after 30 days without renewal and are removed at the next configured notification check. Withdrawing ski reports and canceling alerts are separate actions.

## Privacy requests

For access, correction or deletion requests, email [Grayson@tigertail.design](mailto:Grayson@tigertail.design) with the date and service involved. For a separately operated server, also contact its organizer. We may need more information to identify a record. The board cannot trace earlier combined totals back to an individual account.

We will post changes here with an updated effective date.
