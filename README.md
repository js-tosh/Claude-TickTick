# Just Task-it — a personal TickTick-style app for Android

To-do lists, a calendar, a Pomodoro focus timer and a habit tracker for you and
your family. No account, no server, no subscription: everything is stored on
the phone, and a backup file moves it to another device when needed.

The app has four tabs along the bottom:

| Tab | What it does |
|---|---|
| **Tasks** | Folders → lists → tasks → subtasks. Inbox, Today, Next 7 Days, All, Completed, tags, search. Due date and time, priority, notes, repeat. Priorities Urgent, High, Medium and Low (the default). Quick-add shortcuts such as `Pay rent tomorrow 3pm !urgent #home @Work` (`@` sends the task to a list or folder by name; a time also sets a reminder); the ⤢ button next to the box creates the task and opens a short **new task** form: where it goes (Location → Folder → List) at the top, the title and notes, and at the bottom **Due date** (picking it also sets the reminder, at the due time or at 9:00 on the day for an all-day task), a paperclip for attachments and **More settings** for everything else. A new task left completely empty is dropped when you go back. Reminders: a notification at the due time or up to a day before, with Mark done and Snooze buttons; all-day tasks can remind at a chosen time. If the task is still not done 15 minutes later, a follow-up asks "Snooze it?" (15 minutes, 30 minutes, 1 hour or 1 day) and asks again up to two more times, 15 minutes apart, until you mark it done or snooze it. **Long-press** a task or a list to select several (tap to add more), then **Move to…** or **Delete**; on a phone you can **swipe right from the left side** of the screen to open the lists panel. A soft *ting* plays when you complete a task (Settings → Appearance turns it off). On phones the floating + button opens the quick-add bar, with a **Task / Note** switch. **Notes** have a title and a page of text (with the same dates and reminders) instead of a checkbox. The side panel has two places for lists: **Local** (on this phone) and **Cloud** (your account, with the lists people share with you; needs sign-in, see [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md)); a task's **Move to** picks Location → Folder → List. |
| **Matrix** | Eisenhower matrix: four quadrants, one per priority: Urgent, High, Medium and Low. Tap a task to edit it, tick it off in place, or use the quadrant's + to add one with that priority. |
| **Calendar** | Month, week and day views of every task with a due date. Tap a day to see it or add a task on it; tap a task to edit it. |
| **Focus** | Name what you're working on and press **Focus**: a focus block (15, 20, 25 or 30 minutes, set with the gear icon), then an alarm. The break only starts when you tap **Start break**, or tap **Skip break** to go straight into the next block (both in the app and on the notification). Each alarm rings 3 times, then repeats every 5 minutes until you continue; nothing counts while it waits. Same at the end of the break, except that the break keeps counting until you start focusing. **Schedule session** picks a total length in 45-minute steps and ends on its own. Every session asks for a 1–5 usefulness rating and is kept in the history, with totals per activity. Tap a session in the history for its total focus and break time, and how many breaks were done in the 5 minutes, went over (and by how much), or were skipped. The gear icon (or **Settings → Notifications & sounds**) picks the alarm sound from the phone's sounds. |
| **Habits** | Up to 4 habits. Each habit's page has **Start Pomodoro**, which runs a focus session for it and checks the habit in for today when you press End. Each has an icon, a schedule (every day, chosen weekdays, or every few days), a daily goal ("achieve it all" or an amount such as 8 glasses), a start date, goal days, a section (Morning, Afternoon, Night, Others) and reminders. The tracker shows the last 7 days; each habit opens to its streak, check-in rate, goal progress, month calendar and notes. |

## Install on an Android phone

GitHub builds the app automatically (see `.github/workflows/android.yml`).
Open one of these links **on the phone**:

- Latest version from `main`:
  <https://github.com/js-tosh/Claude-TickTick/releases/latest/download/Tasks.apk>
- Preview from the development branch:
  <https://github.com/js-tosh/Claude-TickTick/releases/download/android-preview/Tasks.apk>

Then tap the downloaded file. The first time, Android asks you to allow
installing apps from your browser; allow it and tap **Install**.

Publishing on Google Play (internal testing for the family, then public):
[docs/PLAY_STORE.md](docs/PLAY_STORE.md).

To update later, install the new APK the same way. It installs over the old
version and keeps all tasks, habits and focus history. (Uninstalling the app
deletes its data, so export a backup first if you ever do.)

On first use the app asks for permission to send notifications. Allow it:
that is how the focus alarm rings with the screen off and how habit reminders
arrive. The first time you set a reminder, Android may also open **Alarms &
reminders**: turn it on so reminders ring on the minute. If reminders still don't
arrive while the app is closed, set the app's Battery to Unrestricted (Settings →
Notifications & sounds has a button for it).
**☰ → Settings → Notifications & sounds** shows the reminder status and can send a test
reminder (close the app and wait a minute).

On the same page you pick the sounds:

- **Reminders**: task and habit reminders, played at notification volume.
  *Phone default* follows the phone's notification sound.
- **Pomodoro alarm**: end of a focus block or break, played at alarm volume
  (also under the gear icon on the Focus tab).
- **Completion sound**: the soft ting when you tick off a task, on or off.

Each list has notification sounds, alarm sounds and ringtones from the phone,
with ▶ to preview. Reminders that are already set switch to the new sound.
**More options in Android settings** opens the channel's settings for
vibration, the lock screen and Do Not Disturb.

### Home-screen widgets

Long-press the home screen → **Widgets** → **Just Task-it**. Eleven widgets:

- **Tasks**: any view, folder or list. Tap the title for **Choose List**
  (Local and Cloud; folders open with the arrow). Tasks are
  grouped under day headings; **+** opens quick add; the circle completes a task.
- **Quick add**: the **+** on a widget opens a small window over the home screen
  (the app doesn't open). Type the task and a description, then use the icons:
  📅 **due date** (Today / Tomorrow / Next Mon / any date, an optional time, and a
  **Remind me at the due time** check mark), 🚩 **priority** (Urgent, High, Medium,
  Low), and the list name to pick **where it goes**: Local or Cloud,
  then the folder and list. A Today or Next 7 days widget starts with today as the
  due date, and a list widget starts in that list. The task shows in the widgets
  at once and its reminder is already set; the app adds it to its own data the
  next time it opens.
- **Eisenhower matrix**: the four quadrants with a circle on each task.
- **Next 7 days**: what is coming up, by day (overdue first).
- **Calendar: month** and **Calendar: week**: dated tasks on each day; ‹ › move
  between months or weeks, the icon goes back to today.
- **Timeline**: three days by the hour (a task with a time is a block).
- **Focus timer**: **Start focus**, a live countdown, **Pause** / **Resume** /
  **End**; when a block ends, **Start break**, **Skip break**.
- **Focus time**: today and this week, a bar per day by activity.
- **Habits**: today's progress, each habit's last 7 days and streak, **✓** to
  check in and **▶** to start a focus session for that habit.
- **Habit check-in**: one habit as a ring (pick it when you add the widget);
  tap to check in.

The widgets work with the app closed. What you tick or check in on a widget is
saved the next time the app opens (it is shown on the widget straight away).

- **Handwriting**: a big S Pen button (2×2). It opens the same small window as
  the **+**, with a writing pad instead of the keyboard: write the task with the
  S Pen or a finger, pick the date, flag and list, and send. If the handwriting
  language pack is already on the phone (see Handwriting below), the task's
  title is read from what you wrote; otherwise it is called "Handwritten task"
  and **To text** in the app reads it later. The page is attached to the task.

Each widget shows a picture of itself in the widget list (light or dark, like the phone).

**Settings → Appearance → Home-screen widgets** sets how see-through the widgets'
background is (from solid down to fully see-through) and whether they are light,
dark or like the app. With a see-through background over a dark wallpaper, pick
Dark so the text is light.

### On a watch

Notifications show on a paired watch (e.g. Pixel Watch) the way they show on
the phone, and their buttons work from the wrist without opening the app:
**Mark done** and **Snooze** on task reminders, **Check in** on habit
reminders, and **Start break**, **Skip break** and **Start focus** on focus
alarms (the next alarm is set up right away). While a focus session runs,
a **timer running** notification shows when it started and when the block or
break ends, with **Pause** / **Resume** and **End**, so it can be stopped from
the watch at any moment. The app catches up with what was
pressed the next time it opens. If nothing shows on the watch, check the app is
allowed under Notifications in the watch's companion app.

## Cloud account

**☰ → Settings → Account** signs you in with email and password
or Google. Lists, folders, tasks and notes in **Cloud** (the sidebar section,
or **Edit list → Location → Cloud**) are saved to your account and appear on
every device you sign in on, in the app and in the web version. Local lists
never leave the phone.

- Works offline: changes wait on the phone and are sent when you are back online.
- If the same item is changed on two devices, the later change wins.
- Moving a list to Local removes it from the account (and your other devices);
  moving it to Cloud uploads it with its tasks.
- **Sign out** removes the Cloud lists from this phone (they stay in the account
  and come back when you sign in), after sending anything still waiting.
- **Delete account** (at the bottom of the same page) deletes the account and its
  Cloud lists for good, also for the people they were shared with, and takes you
  off lists others shared with you. Local lists stay. The same steps are on the
  website: <https://just-task-it-87482.web.app/delete-account>. Privacy policy:
  <https://just-task-it-87482.web.app/privacy>.
- Setup of the Firebase project: [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md).

## Keeping things to their own list

- **Exclude from All Items** (a folder or list: in New/Edit, or its ⋯ menu): its
  tasks show only inside it, and in a widget set to it. They stay out of All,
  Today, Next 7 days, Completed, tags, the calendar, the matrix and other
  widgets. It applies at once to everything already there. On a list someone
  shared with you, it's your own choice and doesn't change theirs.
- **Hide outside the app** (a task or note: the quick-add sheet, the new task
  form, or More options): shown only in its own list in the app, and in no
  widget. Its reminders still ring. A shared list's people see it hidden too.
- Search still finds both. Lists and folders excluded show a small crossed-out
  eye; hidden tasks show one in their row.

## Arranging lists and folders

In the side panel, press and hold a list or folder, then drag it without lifting
your finger. A line shows where it will go; drop a list on a folder to put it in
that folder. Holding without moving still selects the list (to move or delete
several). Lists and folders move within Local or Cloud; to move between them,
use Edit → Location.

## Won't Do

For a task you decide not to do. Open it and tap the crossed box (or long-press
tasks and choose **Won't do**). It leaves your lists, the calendar and the matrix,
stops reminding you, and shows under **Won't Do** in the side panel; tap its
crossed box there to put it back. A repeating task moves on to its next date,
like completing it does. Won't-do tasks are not counted as done.

## Attachments

Tasks and notes can hold photos and files. Open one and use **Photo**, **Camera**
or **File** under Notes (in the new task form, the paperclip). They show as
thumbnails under the notes; tap one to see it full size, **Open with…** another
app on the phone, **Share** it, or remove it. Rows with attachments show a
paperclip.

- Big photos are scaled down to 2048 pixels on the longest side to save space;
  other files are kept as they are, up to 25 MB each.
- On a task in a **Local** list, attachments stay on this phone.
- On a task in a **Cloud** list, attachments up to 5 MB are saved in your account
  and reach your other devices and everyone the list is shared with (with the
  edit role they can add, change and remove them too). Bigger ones stay on the
  phone they were added on. Firebase's free plan has no file storage, so they are
  kept in Firestore documents, cut in pieces; publish the latest
  `firestore.rules` for this (docs/FIREBASE_SETUP.md, step 7).
- Backups include them unless you untick **Include photos and files**.
- A repeating task's attachments move on to its next date when it is done.

## Handwriting

Tap **Write by hand** (under a task's notes, or in the new task form) for a page
to write or draw on with a finger or a stylus such as the S Pen.

- **Pen** in four colours and three sizes; with a stylus the line follows how
  hard you press. **Highlighter**, **Eraser** (touch a line to remove it; a
  stylus's eraser button works too), **Undo** / **Redo**, and lined or plain paper.
- Once a stylus touches the page, fingers stop drawing so your hand can rest on
  the screen; **Fingers draw** turns them back on.
- **Save** puts the page under the notes like a photo. Tap it to **Edit** it
  again, share it, or turn it into text.
- **To text** (Android app): reads the page with Google's handwriting
  recognition, on the phone, in **English** or **Español**. The first time for
  each language it downloads a language pack of about 20 MB (needs the
  internet once); after that it works offline. Correct the text if needed, then
  **Add to notes** (keeping the handwritten page or not) or **Copy**.
- The recognizer makes the Android app bigger: about 27 MB instead of 6 MB.

## Events from your phone's calendars (Android)

**Settings → Calendars** (or **Subscribed calendars** at the top of the side panel)
shows events from the calendars on your phone: your Google calendars, subscribed
ones such as holidays or someone else's, and any other account. Allow the
"Calendar" permission, then tick the calendars to show.

- Events appear read-only in the **Calendar** tab (month, week and day), and in
  **Today** and **Next 7 Days** above your tasks. Tap one for details or to open it
  in your calendar app.
- Nothing is saved or uploaded: they are read from the phone each time, so they
  are never shared with people you share lists with. They do not change tasks.
- **Remind me**: reminders are never automatic. Tap an event and choose when to
  be reminded (at the start, 5 to 30 minutes, 1 hour or 1 day before; for an
  all-day event, that morning or the morning before at 9:00). The app rings it
  like a task reminder, even when closed, with the same sound and a Snooze
  button, and tapping the notification opens the event. A bell marks events with
  a reminder. For a repeating event choose **Just this one** or **Every one**.
  Reminders follow an event that is moved, stop when it is deleted, and are kept
  only on this phone. Your calendar app may remind you as well; this one is the
  app's own. Reminders are planned a week ahead, each time the app opens.
- A calendar only appears if it is synced to the phone: in the Google Calendar
  app open Settings, pick the calendar and turn on Sync.
- Not in the web version, which has no access to the phone's calendars.

## Sharing lists and folders

The side panel has two places: **Local** (this phone only) and **Cloud** (your
account). Lists and folders people share with you are in **Cloud** too. Anything
shared shows a small **+N** after its name: how many other people are on it.

Put a list or folder in **Cloud**, then **⋯ → Share…** (or the list's ⋯ menu at the
top of the screen). Everything in a shared list is shared: its tasks, notes and
subtasks. Sharing a **folder** shares every list in it, including lists added later,
so you can work in the same folder.

- **Invite by email**: type an address, choose **Can edit** or **Can view**, and tap
  Invite. Your email app opens with the invitation written and addressed; send it.
  (**Send another way…** offers WhatsApp, messages and so on.)
- The person signs in with that address (creating an account if needed), confirms
  the address once, and accepts the invitation at the top of the side panel. Until
  they sign up, the invitation simply waits.
- **Can edit** lets them add, change, tick off and delete tasks and notes; **Can
  view** only lets them look.
- A list shared on its own sits in the folder its owner keeps it in only if that
  folder is shared too; otherwise it shows at the top of Cloud, and each person
  can put it in one of their own folders (⋯ → **Move to folder…**). That only
  changes where it sits on their phone.
- Only the owner invites, changes roles, removes people and deletes the list.
  Removing someone, or deleting the list, removes it from their phone.
- Anyone can **Leave** a list shared with them (its ⋯ menu); that never changes the owner's copy.

### Assigning tasks

In a shared list, open a task and pick **Assigned to**: anyone who can edit the
list (or yourself). The row shows **@Name**, and **Assigned to me** in the side panel
lists what others gave you.

- The person gets a notification, "Jose assigned you a task", within seconds, even
  with the app closed (push notifications: see [docs/PUSH_NOTIFICATIONS.md](docs/PUSH_NOTIFICATIONS.md),
  deployed once). As a backup the phone also checks about every 15 minutes.
- **Only the assignee's phone rings** for its reminders. While nobody is assigned,
  only the phone of whoever created the task rings.
- A repeating task keeps its assignee on its next date.
- At the bottom of a task: who created it and who **last edited** it, and when.
- Leaving a task you changed asks **Save your changes?**: Save keeps them, Discard
  puts the task back as it was when you opened it (its fields, subtasks and
  attachments), Keep editing stays.

## The web version

`https://just-task-it-87482.web.app` once Hosting is set up
([docs/HOSTING.md](docs/HOSTING.md)): the same app in a browser, with the same sign-in.

## Backups and moving data

Open **Tasks tab → ☰ → Settings**. It is a short list of topics: **Account**,
**Appearance**, **Notifications & sounds**, **Backup & data** and **About & tips**.
Under **Appearance**, besides System / Light / Dark, you can pick the colours.
**Colours:** Classic, Mellow Green, Ocean, Mint, Matcha, Sunshine, Peach, Lilac,
Pearl, Pebble and Midnight (always dark, on black). **Themed:** Spring, Summer,
Autumn, Winter and Aurora add a band of colour and a small drawing at the top of
the list. Each works in light and dark, and the home-screen widgets take its
accent. The rest of this section is **Backup & data**.

- **Save or share backup** writes a JSON file of everything (tasks, habits,
  check-ins, focus sessions, and photos and files unless you untick them) and
  opens Android's share sheet: save it to Drive or Files, email it, or send it
  to a computer.
- **Spreadsheet (CSV)** is a flat list of tasks for Excel or Google Sheets.
- **Import → Merge** adds anything new and keeps the newer copy of anything
  that exists on both sides. **Replace** wipes the phone first and loads the file.
- **Copy backup / Paste a backup** does the same through the clipboard.

## The web version

The same app also runs in a browser (it is one React codebase). It keeps its
data in that browser. Two limits there: habit reminders can't be sent, and the
focus alarm only rings while the page is open.

```bash
npm install
npm run dev        # http://localhost:5173
```

`.github/workflows/deploy-pages.yml` publishes it to GitHub Pages on every push
to `main` once Pages is switched on (Settings → Pages → Source: GitHub Actions).

## Logo

The source picture is `branding/logo.webp`. The phone's app icon (every density, plus
the adaptive icon's drawing and green gradient), the launch screen and the website's
icons are all made from it.

## Development

Requirements: [Node.js](https://nodejs.org) 20+ (22 recommended). For building
the Android app on your own computer: [Android Studio](https://developer.android.com/studio)
and JDK 21.

```bash
npm test           # unit tests (Vitest, in-memory IndexedDB)
npm run typecheck  # TypeScript
npm run build      # production web build into dist/
npm run cap:sync   # build, then copy it into android/
npm run cap:open:android   # open android/ in Android Studio (Build → Build APK)
```

### Signing

Every build, on GitHub or locally, is signed with the key in
`android/app/family-tasks.keystore` (password `family-tasks`). One fixed key is
what lets a new APK install as an update. The key is public in this repository,
which is fine for a family app that is installed by hand; to use a private key,
add the repository secrets listed at the top of `android.yml`. Changing keys
means uninstalling and reinstalling once (export a backup first).

### Project layout

```
src/
  db/          Dexie (IndexedDB) schema, repositories, backup import/export
  lib/         pure logic: dates, quick-add parser, Pomodoro engine, habit stats,
               calendar grids, notifications, platform helpers
  state/       UI state and the focus-timer store
  hooks/       live queries and view computation
  components/  tasks UI, calendar/, focus/, habits/, dialogs/
  styles/      global.css (design tokens, light/dark, phone and desktop layouts)
android/       Capacitor Android project
.github/       CI, APK build and release, GitHub Pages deploy
```

## Not in this version

- Sync between devices (by design; use backup and import)
- Drag-and-drop reordering
