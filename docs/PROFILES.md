# Profiles: sign in with Google

Floorplan Studio can keep each person's designs in their own account. People sign in with Google from the home
screen, and their designs are stored in a Firebase project that you own. Signing in is optional. Without it the app
works as before: designs are saved on the computer, as the **Guest** profile.

The sign-in button only appears when the app finds a `firebase.config.json`. Builds without one behave exactly as
before.

## Set up Firebase (once, about 15 minutes)

1. **Create a project.** In the [Firebase console](https://console.firebase.google.com), add a project. Google
   Analytics is not needed.
2. **Turn on Google sign-in.** Go to *Build → Authentication → Get started → Sign-in method*, choose *Google* and
   enable it.
3. **Create the database.** Go to *Build → Firestore Database → Create database*, start in *production mode* and
   pick a location near your users.
4. **Set the security rules.** Under *Firestore Database → Rules*, paste these rules and publish them. Each signed-in
   person can then read and write only their own designs.

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid}/{document=**} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

5. **Create a desktop OAuth client.** Open the same project in the
   [Google Cloud console](https://console.cloud.google.com/apis/credentials).
   - If asked, set up the *OAuth consent screen* first: *External*, the app name and a support email. While its
     status is *Testing*, only the Google accounts you add as test users can sign in. Publish it to let anyone in.
   - Then go to *Create credentials → OAuth client ID*. Choose the application type **Desktop app**, and copy the
     client ID and client secret.
6. **Find the Web API key.** In the Firebase console, go to *Project settings → General*. If the project has no web
   API key yet, add a Web app there and the key appears.
7. **Write the config.** Copy `firebase.config.example.json` to `firebase.config.json` and fill in the four values:

   ```json
   {
     "apiKey": "AIza…",
     "projectId": "your-project-id",
     "googleClientId": "1234…apps.googleusercontent.com",
     "googleClientSecret": "GOCSPX-…"
   }
   ```

   Put the file in one of these places. The app uses the first one it finds:
   - the path in the environment variable `FP_FIREBASE_CONFIG`
   - the app's data folder: `~/Library/Application Support/Floorplan Studio/` on macOS, or
     `%APPDATA%\Floorplan Studio\` on Windows. This works for an app that is already installed.
   - the project folder, next to `main.js`. Installers built from that folder include the file.

   `firebase.config.json` is git-ignored. None of these values is a password: Firebase web API keys and desktop OAuth
   client secrets are meant to ship inside apps, and the security rules are what protect the data. Keeping the file
   out of the repository just lets each build choose its own project.
8. **Restart the app.** *Sign in with Google* now appears at the top right of the home screen.

If sign-in fails with an *invalid audience* or *INVALID_IDP_RESPONSE* message, add the desktop client ID under
*Authentication → Sign-in method → Google → Safelist client IDs from external projects*.

## How it works

- **Signing in.** The app opens Google's sign-in page in the default browser. This is Google's flow for desktop
  apps: Google sends the browser back to a one-off address on `127.0.0.1`, checked with PKCE and a random state.
  The app then trades Google's answer for a Firebase session. Only the Firebase refresh token is kept, encrypted
  with the operating system's keychain. The page inside the app never sees a token. All of this is in `cloud.js`,
  in the main process.
- **Where designs live.**
  - Guest: `designs/` in the app's data folder, as before.
  - A signed-in account: Firestore at `users/{uid}/designs/{designId}`, holding the list details, the save time and
    the design itself.
  - Each account also has a copy on this computer, in `accounts/{uid}/`.
- **Saving.** Every save goes to this computer's copy straight away and then uploads in the background. While you
  are offline, saves wait in a queue and upload on the next save, list or sign-in. The status line under *Your
  designs*, and the *Saved* label in the editor, show what has not uploaded yet.
- **Two computers.** When the same design was changed in two places, the most recent save wins.
- **Switching profiles.** The open design is saved to the profile it belongs to, closed, and the home screen then
  shows the new profile's designs. A save already on its way when the profile changes still goes to the profile it
  came from.
- **Guest designs while signed in.** They appear under *On this computer as Guest*. *Copy to my account* makes a
  copy in the account and leaves the Guest design untouched.
- **Signing out.** You go back to Guest. The account's copy on this computer stays, and any changes not yet
  uploaded go up the next time that account signs in.

## Limits and costs

- **Size.** A design has to fit in one Firestore document, so it must be under about 1 MB. Typical designs are 20 to
  60 KB. A larger design stays saved on the computer, and the app says it is too large to upload.
- **Usage.** Each pause in editing produces one upload, and opening the home screen reads the list. Firestore's free
  plan allows 20,000 writes and 50,000 reads a day.
- **What stays per computer.** App settings, view preferences (theme, walkthrough) and the Claude sign-in are not
  tied to a profile.
