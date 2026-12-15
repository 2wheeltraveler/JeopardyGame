# Trivia showdown

A Jeopardy-style game for game night: a game screen for the TV, a host controller on your phone or iPad, and phone buzzers for players. No player accounts needed.

Live at **https://2wheeltraveler.github.io/JeopardyGame/**

## One-time setup (about 10 minutes)

### 1. Create the Firebase project
1. Go to https://console.firebase.google.com and click **Create a project** (any name, such as `trivia-showdown`). Google Analytics can be turned off.
2. In the left menu open **Databases & Storage → Realtime Database** (or go straight to https://console.firebase.google.com/project/_/database/) and click **Create Database**. Pick a US location and choose **Start in locked mode**.
3. Open the **Rules** tab, replace everything with the contents of [`database.rules.json`](database.rules.json), and click **Publish**.

### 2. Connect the game to it
1. Click the gear icon → **Project settings**. Under **Your apps**, click the web icon `</>`, give it a nickname, and click **Register app** (no hosting needed).
2. Copy the `firebaseConfig` values it shows.
3. In this repository, edit [`config.js`](config.js): replace `window.FIREBASE_CONFIG = null;` with your values (see the example in the file). Make sure `databaseURL` is included.

### 3. Turn on GitHub Pages
Repository **Settings → Pages** → Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)** → Save. The site updates about a minute after each change.

## Game night
- **TV:** open the site on the laptop connected to the TV, enter the PIN, tap **Unlock**.
- **Host controller:** on your phone, open the site, tap **Join as a player → Host controller** (or **Use as host controller** on an iPad/laptop) and enter the PIN.
- **Players:** show **Phone buzzers** on the TV from the controller. Players scan the QR code, type their name, pick a team and buzz.

## Notes
- The game PIN unlocks the host console and the built-in sample clues, which are encrypted with it. Games you write in Setup are saved in the game screen's browser.
- Anyone who knows the current 4-letter game code can join and buzz; Reset game makes a new code and signs other devices out.
- Firebase's free plan easily covers a party of 16 players.
