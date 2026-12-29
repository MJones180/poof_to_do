# Poof

A to-do app for a few people, each with their own private list. Tasks are created, edited, moved, or deleted. Nothing is ever "completed", though a daily task can count down a number of times a week.

Live at https://poof.mjones.page, on Firebase Hosting. Pushing here doesn't update it: run `npm run deploy` too.

## Install the app

There's nothing to download from a store. Safari installs it from the website, with its own icon and window. It works offline and updates itself.

**iPhone**

1. Open https://poof.mjones.page in Safari.
2. Tap the Share button, then **Add to Home Screen**. It may be further down the list, or behind a "more" button.
3. If you see an **Open as Web App** switch, leave it **on**. That gives Poof its own full-screen window. Turned off, the icon is only a bookmark that opens a Safari tab.
4. Tap **Add**, then open Poof from its new icon.

**Mac** (macOS Sonoma 14 or later)

1. Open https://poof.mjones.page in Safari.
2. Choose **File > Add to Dock**, then click **Add**.
3. Open Poof from the Dock.

**Spelling on a Mac:** if mistakes aren't underlined in the installed app, click in a task and choose **Edit > Spelling and Grammar > Check Spelling While Typing**. The app doesn't share this setting with Safari.

**If something seems stuck:** pull down from the top on an iPhone, or choose **Settings > Reload Poof** anywhere.

The installed app may ask for your key, even if you're already signed in on the website. Open it once while online before relying on it offline.

To remove it, delete the icon on iPhone, or delete Poof from the Applications folder in your home folder on a Mac. Let it finish syncing first: changes that haven't synced are lost.

## Code

- `src/theme.css`: every color, font and shape, taken from mjones.page
- `src/logic.ts`: dates, rollover and ordering
- `src/dnd.tsx`: dragging within and between lists
- `src/data.ts`: everything that reads or writes tasks
- `src/crypto.ts`: keys, and locking tasks before they leave the device
- `firestore.rules`: the list of accounts allowed in

`npm run dev` opens the app at http://localhost:5199 with your real tasks, so edits there are real. It needs `.env.local` (see `.env.example`).

`npm run deploy` tests, builds and publishes. `npm run test:all` runs every test (needs Java 25).

To give someone access, follow [ADDING-USERS.md](ADDING-USERS.md).
