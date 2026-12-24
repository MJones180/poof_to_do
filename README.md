# Poof

A to-do app for a few people, each with their own private list. Tasks are created, edited, moved, or deleted. Nothing is ever "completed".

- `src/theme.css`: every color, font and shape, taken from mjones.page
- `src/logic.ts`: dates, rollover and ordering
- `src/dnd.tsx`: dragging within and between lists
- `src/data.ts`: everything that reads or writes tasks
- `src/crypto.ts`: keys, and locking tasks before they leave the device
- `firestore.rules`: the list of accounts allowed in

`npm run deploy` tests, builds and publishes. `npm run test:all` runs every test (needs Java 25).

## Adding a person

1. Run `npm run new-key` in Terminal. Save the key in a password manager: it can't be recovered, and without it their tasks can't be read by anyone.
2. In the Firebase console, add a user with the email and password it printed.
3. Add the new User UID to the list in `firestore.rules`, then run `npm run deploy`.
