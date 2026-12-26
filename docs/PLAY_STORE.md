# Publishing on Google Play

Everything the app needs is in place; these are the steps in Play Console, in order. Start with
**Internal testing** (just the family, up to 100 people, no review wait). A public release can
come later (see the end).

Links used below:

- Privacy policy: https://just-task-it-87482.web.app/privacy
- Delete your account: https://just-task-it-87482.web.app/delete-account
- Store graphics: [`branding/play/`](../branding/play/)

## 1. Add the upload key to GitHub (once)

The Play version is a bundle (`.aab`) signed with a private **upload key**. The key file
`Just-Task-it-upload-key.txt` holds two values. Keep that file private (a password manager or a
private folder).

1. Open github.com/js-tosh/Claude-TickTick → **Settings** → **Secrets and variables** →
   **Actions** → **New repository secret**.
2. Name `PLAY_UPLOAD_KEYSTORE_PASSWORD`, value: the password from the file. **Add secret**.
3. **New repository secret** again. Name `PLAY_UPLOAD_KEYSTORE_BASE64`, value: the long line from
   the file (all of it). **Add secret**.

From then on every build also makes `JustTaskit.aab`, next to `Tasks.apk` on the
[releases page](https://github.com/js-tosh/Claude-TickTick/releases) (`android-latest` for main).

If the key is ever lost: Play Console → **Test and release** → **App integrity** → request an
upload key reset. The app itself is signed by Google, so nothing breaks for people who have it.

## 2. Create the app

Play Console → **Create app**:

- App name: **Just Task-it**
- Default language: English (United States)
- App or game: **App** · Free or paid: **Free**
- Tick the two declarations, **Create app**.

The package name is set by the first upload: `com.family.tasks`. If Play says it is already taken,
stop and tell Claude: it has to change in the app and in Firebase before the first upload, and can
never change afterwards.

## 3. App content (Policy → App content)

Answer each section:

| Section | Answer |
|---|---|
| Privacy policy | `https://just-task-it-87482.web.app/privacy` |
| App access | **All or some functionality is restricted.** Add instructions: "Everything works without an account. Sharing lists needs an account: sign in with the test account below." Then give an email/password account made just for Google (create it in the app: Settings → Account → Sign in or create account). |
| Ads | **No**, the app has no ads |
| Content rating | Start questionnaire → email → category **All other app types** → answer **No** to violence, sexuality, language, drugs, gambling. "Can users interact or exchange content?" **Yes** (lists can be shared with invited people). "Does the app share the user's location?" **No**. "Does the app allow purchases?" **No**. |
| Target audience | **18 and over** (keeps it out of the stricter children's programme; family members under 18 can still use it on a parent's device) |
| News app | No |
| Data safety | See below |
| Government app / Financial features / Health | No / none / none |
| Account deletion | Yes, accounts can be created. Deletion URL: `https://just-task-it-87482.web.app/delete-account`. In the app: Settings → Account → Delete account. |

### Data safety answers

- Does the app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes**
- Do you provide a way for users to request that their data is deleted? **Yes**

Data types (for each: **Collected**, not shared, not processed ephemerally, **optional**
(users can use the app without an account), purposes **App functionality** and, for the first
three, **Account management**):

| Category | Type | Why |
|---|---|---|
| Personal info | Email address | The account |
| Personal info | Name | Shown to people you share lists with (optional) |
| Personal info | User IDs | The account id that links your Cloud lists |
| Photos and videos | Photos | Attachments in Cloud lists |
| Files and docs | Files and docs | Attachments and handwriting in Cloud lists |
| App activity | Other user-generated content | Tasks, notes and lists in Cloud lists |
| Device or other IDs | Device or other IDs | The push address for "X assigned you a task" |

Not collected: location, contacts, calendar (read on the phone only, never sent), financial
info, health, messages, audio, web history, app diagnostics or analytics. Shared with third
parties: **none** (Firebase stores the data for the developer, which Play counts as a service
provider, not sharing).

## 4. Store listing (Grow users → Store presence → Main store listing)

- **App name:** Just Task-it
- **Short description** (80 max):

  > To-dos, notes, habits and a focus timer, shared with your family.

- **Full description:**

  > Just Task-it keeps the whole family's to-dos in one place: groceries, chores, homework, appointments and the birthday party everyone keeps forgetting about.
  >
  > TASKS AND LISTS
  > • Lists inside folders, with due dates, times, priorities and repeating tasks
  > • Today and Next 7 Days views, plus a calendar and an Eisenhower matrix
  > • Subtasks, notes, photos, files and handwritten pages on any task
  > • Quick add that understands "Pay rent tomorrow 3pm !urgent"
  >
  > SHARED WITH YOUR FAMILY
  > • Share a list or a whole folder with the people you choose
  > • Assign a task to someone: they get a notification right away
  > • Only the person a task is assigned to gets its reminders
  >
  > REMINDERS THAT RING
  > • Reminders for tasks and habits, even with the app closed
  > • See your phone's calendar events next to your tasks
  >
  > HABITS AND FOCUS
  > • Track daily habits with streaks
  > • A Pomodoro focus timer with breaks, history and a home-screen widget
  >
  > HOME-SCREEN WIDGETS
  > • Today, a list or a whole folder, the matrix, a calendar, habits, the focus timer and a handwriting pad
  >
  > PRIVATE BY DEFAULT
  > • Everything stays on your phone unless you put a list in the Cloud
  > • No ads, no tracking, nothing sold
  > • Delete your account and its data at any time from Settings

- **App icon:** `branding/play/icon-512.png`
- **Feature graphic:** `branding/play/feature-graphic.png`
- **Phone screenshots:** the 8 files in `branding/play/screenshots/` (in their numbered order)
- **App category:** Productivity · **Tags:** To-do list, Productivity
- **Contact details:** an email address (Play shows it on the store page under App support;
  the privacy policy and the delete-account page point to it)

## 5. First internal test release

1. **Test and release → Testing → Internal testing → Create new release.**
2. **App integrity / app signing:** keep **Use Google-generated key** (the default) and continue.
3. Download `JustTaskit.aab` from the newest `android-latest` release on GitHub and upload it.
4. Release name: leave the suggested one. Release notes: "First Play release."
5. **Next → Save and publish.**
6. **Testers** tab → **Create email list** → add the family's Google account emails → save.
   Copy the **join link** and send it to them.

## 6. Google sign-in for the Play version

Google signs the Play version with its own key, so Firebase has to know it:

1. Play Console → **Test and release → App integrity → App signing** → copy the **SHA-1** (and
   **SHA-256**) under "App signing key certificate".
2. Firebase console → ⚙ **Project settings** → **Your apps** → the Android app
   `com.family.tasks` → **Add fingerprint** → paste each one → **Save**.

Without this, "Sign in with Google" fails in the Play version (email sign-in still works).

## 7. Moving each phone to the Play version

The Play version can't install over the app from GitHub (they are signed with different keys),
so on each phone, once:

1. In the old app, make sure Cloud lists are synced. For **Local** lists: Settings →
   Backup & data → **Save or share backup**.
2. Uninstall the old app.
3. Open the join link, accept, and install from Play.
4. Sign in (Cloud lists come back). For Local lists: Settings → Backup & data → **Choose backup
   file…**.

## 8. Updates

Every push to main builds a new `JustTaskit.aab`. In Play Console: **Internal testing → Create
new release → upload it → Save and publish**. Phones update from Play like any app.

## Later: a public release

New personal developer accounts must run a **closed test with at least 12 testers for 14 days in
a row** before applying for production. Create a Closed testing track, add 12+ people, keep them
opted in for 14 days, then **Apply for production** from the dashboard. The listing and forms
above carry over.
