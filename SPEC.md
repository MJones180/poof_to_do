# Poof

Build a to-do app for one user (me). It must work on my phone and computer, sync between them, and work fully offline. I don't care about the development process, so make sensible technical choices yourself. When I need to do something, give me exact click-by-click steps.

## Core rule
Tasks can only be created, moved, or deleted. There is no "complete" action: no checkboxes, strikethrough, completed state, history, or archive. The one exception is an everyday task with a number of times a week, which counts the days it was done until that week is over. When I finish a task, I delete it and it disappears.

## Features

### Daily lists
- The app opens on today's list.
- I can go to any future day and add tasks to it. I can't go to past days.
- Remaining tasks roll over to the next day, and keep rolling over until I delete them.

### Everyday tasks
- Each day's list has a separate "Every day" section.
- A task added there appears on today and every future day.
- Deleting it removes it for that day only. It is back the next day.
- Everyday tasks do not roll over. If I leave one undeleted, it still appears only once the next day.
- An everyday task can be set to a number of times a week, such as 3. It shows how many are left. A checkmark counts one, skipping only hides it for that day, and once none are left it is gone until Monday. Missed ones don't carry over.
- On today, a checkmark clears an everyday task. On later days it can only be skipped.
- Provide a separate, clearly labeled "Remove from every day" action to delete it permanently.

### Collections
- Collections are named lists, separate from the daily lists. They have no dates or schedule.
- I can create, rename, reorder, and delete them.
- A collection stays until I delete it, even when it is empty.
- Its tasks stay until I move or delete them. Nothing clears automatically.
- Confirm before deleting an entire collection.

### Creating, moving, and deleting
- Create: type, press Enter, and keep typing the next one. While editing a task, Enter at its start or end starts a new one right above or below it.
- Move: drag to reorder within a list. A "Move to" option sends a task to another day or collection, or from a collection to a day.
- Everyday tasks can only be reordered within their own section.
- Delete: a checkmark on the task. One tap or click, and the task disappears immediately. Show a small "Undo" option for about 5 seconds.

## Branding
Match my personal website, https://mjones.page. My GitHub profile is https://github.com/MJones180.

- Before designing, inspect the live site's HTML and CSS, and its source repo if you can find it on my GitHub.
- Extract the actual colors, fonts, corner radii, spacing, and link and button styles. Do not guess them.
- Known value: the site's theme color is `#F3FBFF`.
- If the site has a dark mode, support it too.
- If you can't access the site's styles, ask me for the repo or CSS file.
- Show me the extracted palette and fonts before building the interface.
- Define all colors and fonts in one place.
- Create a simple app icon in the same style.
- Feel: sleek, minimal, and uncluttered, with generous spacing and subtle animations.

## Technical approach
- Installable progressive web app (PWA), built with React, TypeScript, and Vite.
- Cache the app files, including fonts, so it opens without internet.
- Firestore for storage and sync, with persistent local cache enabled.
- Firebase Authentication with email and password.
- Firebase Hosting. Stay within the free plan.
- Responsive layout for phone and desktop.

## Suggested data model
All data lives under `users/{uid}/`:
- `dailyTasks`: text, date (`YYYY-MM-DD`), order
- `everydayTasks`: text, order, times (a week, optional)
- `everydayDismissals`: everydayTaskId, date, done (only when it counts towards a number of times a week). Use `{date}_{everydayTaskId}` as the document ID.
- `collections`: name, order
- `collectionTasks`: collectionId, text, order

## Important details
- Calculate "today" from the device's local date, not UTC.
- Switch to the new day at midnight if the app is open, and check again whenever it regains focus.
- Handle rollover at display time: today's list shows every daily task dated today or earlier. Do not copy tasks or rewrite their dates at rollover, because two devices doing that could create duplicates or conflicts.
- Sort by `order` only. Default it to creation time, and use an in-between value when a task is dragged. Rolled-over tasks keep their `order`.
- Moving a task between a day and a collection must be a single batched write, so it is never lost or duplicated.
- Never automatically delete a task. Only clean up everyday dismissals older than today, and ones that count towards a week once it is over.
- Update the screen immediately. Don't wait for Firestore writes to be confirmed, because those promises don't resolve while offline.
- Show a subtle indicator when offline or when changes are waiting to sync.
- Security rules must allow only my user ID to read or write, and deny everything else.

## Out of scope for now
Notifications, sharing, due times, priorities, tags, and calendar integration.

## Done when
Test what you can, then give me a short checklist for the rest:
1. A task added on one device appears on the other.
2. The installed app opens in airplane mode, and I can create, move, and delete tasks.
3. Offline changes sync after reconnecting.
4. Deleting an everyday task today leaves it on tomorrow's list.
5. After midnight, remaining daily tasks appear on the new day exactly once, even after opening the app on both devices.
6. Tasks still roll over if I don't open the app for several days.
7. An everyday task I didn't delete appears only once the next day.
8. Collections are unaffected by the day changing.
9. There is no way to mark a task complete.
10. Another account or a signed-out visitor cannot access my data.
11. The app is live and installed on my phone and computer.
