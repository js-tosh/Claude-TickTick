# Putting the web version online (Firebase Hosting)

The web version is the same app as the Android one, in a browser (and installable
from Chrome or Safari with "Add to Home screen"). Firebase Hosting serves it for
free from `https://just-task-it-87482.web.app` (and `.firebaseapp.com`).

It costs nothing on the free **Spark** plan, with no card: 10 GB of files and about
360 MB of downloads a day, and this app is a few megabytes. If a limit were ever
passed, the site would pause until the next day instead of billing you.

Signing in works on that address with no extra setup; Firebase adds both
addresses to the allowed sign-in domains by itself.

You do two things once. After that, every push to the repository updates the site.

## 1. Turn Hosting on

1. Open the Firebase console → your project → **Build → Hosting → Get started**.
2. It shows steps for installing a command-line tool. You don't need them: click
   **Next** through the screens and then **Continue to console**.
3. The page now shows your address, `just-task-it-87482.web.app`.

## 2. Let GitHub publish for you

GitHub needs a key to upload the site. The key is a secret: it goes into GitHub's
secret storage, never into a chat or a file in the repository.

1. Firebase console → gear icon → **Project settings → Service accounts**.
2. Click **Generate new private key → Generate key**. A `.json` file downloads.
3. On GitHub open the repository `js-tosh/Claude-TickTick` →
   **Settings → Secrets and variables → Actions → New repository secret**.
4. Name: `FIREBASE_SERVICE_ACCOUNT`.
   Secret: open the downloaded file in any text editor, copy **all** of it, paste it. **Add secret**.
5. Delete the downloaded file from your computer.
6. Run the workflow: **Actions → Deploy web version → Run workflow** (or just push anything).
   When it is green, open `https://just-task-it-87482.web.app`.

## If something goes wrong

| What you see | Fix |
| --- | --- |
| The workflow says "nothing was uploaded" | The secret is missing or misnamed (step 2.4). |
| The upload step fails with "permission" or "API not enabled" | Step 1 was skipped, or the key was made for a different project. Redo step 1, then regenerate the key. |
| The site shows an old version | Reload twice; the installed copy updates in the background. |
| Google sign-in on the web says the address is not allowed | Authentication → Settings → Authorized domains → add the address. |

## Without GitHub

On a computer with Node installed, from the repository folder:

```
npm ci && npm run build
npx firebase-tools login
npx firebase-tools deploy --only hosting
```
