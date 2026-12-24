# Adding a user

Each person gets one key and their own private tasks. Allow about five minutes.

## Once per project

Turn off public sign-ups, so only you can create accounts:
Firebase console > **Authentication** > **Settings** > **User actions** > untick **Enable create (sign-up)** > **Save**.

## For each person

1. **Make their key.** In the Terminal app:

   ```
   cd ~/Documents/poof_to_do
   npm run new-key
   ```

   It prints a key, an email and a password. The email is made up on purpose.

2. **Save the key** in a password manager. For someone else, share it through the password manager or in person, not by email or text. Whoever has the key can read their tasks.

3. **Create the account.** Firebase console > **Authentication** > **Users** > **Add user**. Paste the email and password.

4. **Copy their User UID** from the new row in that list.

5. **Let them in.** In `firestore.rules`, add the UID to the list, in quotes, with commas between people:

   ```
   function people() { return ['first-uid', 'second-uid']; }
   ```

   The first time, replace `REPLACE_WITH_YOUR_UID`.

6. **Publish the list:**

   ```
   npm run deploy:rules
   ```

7. **Check it.** They open Poof, enter the key, and add a task.
   - "That key doesn't match an account": the email or password in step 3 was pasted wrong. Delete the account and repeat steps 3 to 6 with the same details.
   - "This account can't use this app": the UID isn't in the list, or step 6 was skipped.

8. **Close the Terminal window**, so the key isn't left on screen.

## Removing a person

Take their UID out of the list and run `npm run deploy:rules`. That blocks them from the database, but devices they already used keep a copy. Then, if you want, delete their account under **Authentication** > **Users** and their tasks under **Firestore Database** > `users` > their UID.

## If someone loses their key

It can't be recovered. If they're still signed in somewhere, use **Download backup** there first. Then add them again with a new key and paste the backup's lists into Poof.
