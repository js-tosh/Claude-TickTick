# Push notifications

"Jose assigned you a task" shows up on the other person's phone within seconds, even when
their app is closed.

How it works:

1. Each phone saves its push address in the cloud for the account signed in on it
   (`fcmTokens/{address}`, `src/lib/push.ts`). Signing out removes it.
2. When a task in the cloud is given to someone, the server code (`functions/index.js`) sends a
   message to each phone that person is signed in on.
3. The phone shows the notification itself (`PushService.java`). It is the same notification
   the app shows, so it never appears twice.

The phone's own check every 15 minutes (`AssignmentCheck.java`) stays as a backup.

## One-time setup (already done: Blaze plan)

The server code needs the pay-as-you-go (Blaze) plan. For a family it stays inside the free
allowance. Setting a budget alert (Google Cloud console, Billing, Budgets and alerts, for
example 1 USD) is a good safety net.

## Deploy the server code

GitHub does it: the **Deploy server** workflow (`.github/workflows/deploy-server.yml`) runs when
`functions/` or `firestore.rules` change, or by hand from the Actions tab. It uses the same
service-account key as the web version, which needs the **Owner** role:

1. Open https://console.cloud.google.com/iam-admin/iam?project=just-task-it-87482
2. Find the service account named like `github-action-...@just-task-it-87482.iam.gserviceaccount.com`.
3. Click the pencil next to it, **Add another role**, choose **Basic → Owner**, **Save**.

### Or by hand, from Cloud Shell

Do this once, and again only if `functions/` changes.

1. Open https://shell.cloud.google.com while signed in with the Google account that owns the
   Firebase project.
2. Paste this and press Enter:

   ```
   git clone https://github.com/js-tosh/Claude-TickTick.git && cd Claude-TickTick && bash scripts/deploy-push.sh
   ```

3. If it asks you to sign in to Firebase, open the link it shows, choose the same account,
   copy the code, and paste it back.
4. Wait for "Done. Push notifications are on." (a few minutes the first time).

To run it again later: `cd Claude-TickTick && git pull && bash scripts/deploy-push.sh`.

It also publishes `firestore.rules`, so the rules in the console stay the same as the repo's.
