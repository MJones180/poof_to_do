# Poof

A to-do app for one person. Tasks are created, edited, moved, or deleted. Nothing is ever "completed".

- `src/theme.css`: every color, font and shape, taken from mjones.page
- `src/logic.ts`: dates, rollover and ordering
- `src/dnd.tsx`: dragging within and between lists
- `src/data.ts`: everything that reads or writes tasks
- `firestore.rules`: allows only the owner's account

`npm run deploy` tests, builds and publishes. `npm run test:all` runs every test (needs Java 25).
