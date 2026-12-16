# Firebase setup (one time, about 15 minutes)

The cloud features (sign-in, Cloud lists, Shared with me) use a free Firebase
project that you own. Local lists keep working without any of this.

Everything here is on the free **Spark** plan. No card is needed.

## 1. Create the project

1. Go to <https://console.firebase.google.com> and sign in with your Google account.
2. **Create a project** (or **Add project**). Name it, for example, `just-task-it`.
3. Google Analytics: turn it **off** (not needed). Click **Create project**.

## 2. Turn on sign-in

1. Left menu: **Build → Authentication → Get started**.
2. Tab **Sign-in method**:
   - **Email/Password** → Enable → Save. (Leave "Email link" off.)
   - **Google** → Enable → pick your email as the support email → Save.
3. Tab **Settings → Authorized domains** → **Add domain** → `js-tosh.github.io`
   (for the web version). `localhost` is already there.

## 3. Create the database

1. Left menu: **Build → Firestore Database → Create database**.
2. Location: pick one near you, e.g. `nam5 (United States)`. This can't be changed later.
3. Start in **production mode** → Create. (The app's security rules replace the
   defaults later; until then nobody can read or write anything, which is safe.)

## 4. Register the Android app

1. Project overview (house icon) → **Add app** → Android icon.
2. **Android package name:** `com.family.tasks`
3. **App nickname:** `Just Task-it Android`
4. **Debug signing certificate SHA-1:**
   `6C:69:A7:40:EC:DE:C3:74:74:D3:3C:CD:67:F4:1A:39:D6:4F:8A:D3`
5. **Register app**, then click **Next** through the remaining steps (the app is
   already set up for them; don't download the file yet) → **Continue to console**.
6. Add the second fingerprint: gear icon → **Project settings** → scroll to your
   Android app → **Add fingerprint** →
   `A6:CC:30:DA:B5:78:F5:DB:11:59:DF:AE:18:C4:BE:9A:FF:98:A8:F3:BF:2E:C6:F8:77:B5:13:65:50:24:D5:08`
   → Save.
7. **Now** click **google-services.json** (same card) to download it. It must be
   downloaded after both fingerprints are added, or Google sign-in on the phone
   will fail with "developer error".

These are the fingerprints of the key every APK from this repo is signed with;
Google sign-in only works for apps signed with a registered key.

## 5. Register the web app

1. **Project settings → General → Your apps → Add app** → Web icon (`</>`).
2. Nickname `Just Task-it Web`. Leave Firebase Hosting unticked. **Register app**.
3. It shows a `firebaseConfig = { apiKey: ..., authDomain: ..., projectId: ..., ... }` block.

## 6. Send Claude these two things

- The **`firebaseConfig`** block from step 5 (paste it in the chat).
- The **`google-services.json`** file from step 4.7 (attach it, or paste its contents).

Both are safe to share and to keep in the repository: they only say *which*
project the app talks to. What protects the data is sign-in plus the database
security rules (`firestore.rules`), which Claude will give you to paste into
**Firestore Database → Rules** before cloud lists go live.

## 7. Publish the security rules (needed before cloud lists can save)

The database starts closed, so until this step the app can sign in but nothing
is saved to the cloud (Settings shows "The cloud refused to save").

1. **Build → Firestore Database → Rules** tab.
2. Select everything in the editor and delete it.
3. Paste the whole contents of [`firestore.rules`](../firestore.rules) from this repository.
4. Click **Publish**.

The rules say: you can read and change only the items whose owner is your own
account. Nobody else can see them, including other signed-in people.

Publish them again whenever `firestore.rules` changes. It changed when sharing was
added, and again when attachments started syncing (December 2026): if you published
an earlier version, paste and publish this one too.

## 8. Emails (verification and invitations)

- People who sign up with an email and password get a confirmation email from
  Firebase. Invitations are only handed to a confirmed address, so nobody can claim
  a list by signing up with someone else's email. Google accounts are confirmed already.
- Those emails can land in spam the first time. To make them friendlier:
  **Authentication → Templates → Email address verification → edit** (sender name and text).
- Invitations are not sent by a server. The app opens your own email app with the
  message already written and addressed, and you press send. That costs nothing and
  needs no extra setup. (Sending them automatically would need a server, which is
  a paid Firebase plan.)

## If something goes wrong

| What you see | Fix |
| --- | --- |
| Google sign-in says it is "not set up for this build" (developer error) | Both fingerprints must be listed under Project settings → your Android app, and `google-services.json` must be downloaded **after** adding them (step 4). Send the new file. |
| "The cloud refused to save" in Settings | Publish the rules (step 7). |
| Web: "this web address is not allowed to sign in" | Authentication → Settings → Authorized domains → add the address the web app is served from. |
| "The cloud refused to save" only after sharing was added | The rules are the old ones: paste and publish the current `firestore.rules` (step 7). |
| A task says "The cloud refused attachments", or Settings → Cloud account says "Attachments: the cloud refused them" | The rules are from before attachments synced: paste and publish the current `firestore.rules` (step 7). |
| An invitation does not appear for the person invited | They must sign in with the exact address it was sent to, and confirm that address (a link Firebase emailed them; Settings → Cloud account has "Send the email again"). |
| Email sign-in says the method is not turned on | Authentication → Sign-in method → enable Email/Password (step 2). |
