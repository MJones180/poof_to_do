# Poof

A to-do app for a few people, each with their own private list. Tasks are created, edited, moved, or deleted. Nothing is ever "completed".

Live at https://poof.mjones.page, on Firebase Hosting. Pushing here doesn't update it: run `npm run deploy` too.

- `src/theme.css`: every color, font and shape, taken from mjones.page
- `src/logic.ts`: dates, rollover and ordering
- `src/dnd.tsx`: dragging within and between lists
- `src/data.ts`: everything that reads or writes tasks
- `src/crypto.ts`: keys, and locking tasks before they leave the device
- `firestore.rules`: the list of accounts allowed in

`npm run dev` opens the app at http://localhost:5199 with your real tasks, so edits there are real. It needs `.env.local` (see `.env.example`).

`npm run deploy` tests, builds and publishes. `npm run test:all` runs every test (needs Java 25).

To give someone access, follow [ADDING-USERS.md](ADDING-USERS.md).
