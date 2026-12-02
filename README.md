# 🚀 SKYRIOT — Neon Jetpack Brawl

A Mini Militia–style 2D jetpack deathmatch for **2–6 players** (you + 1 to 5 friends).
It runs in any browser on **PC and Android**, uses **Firebase Realtime Database** for online play, and can be packaged as an **Android APK**.

```
skyriot/
├── public/                  ← the game (this folder is what Firebase hosts)
│   ├── index.html           lobby + HUD + touch controls
│   ├── style.css            neon UI, animations
│   ├── game.js              engine: physics, weapons, bots, netcode, audio, rendering
│   ├── manifest.webmanifest PWA (install on Android home screen)
│   ├── sw.js                offline cache
│   └── icon.svg, icons/     app icons
├── firebase.json            hosting + database config
├── database.rules.json      security rules
├── .firebaserc              your project id goes here
├── capacitor.config.json    Android app wrapper config
├── package.json             npm scripts
└── .github/workflows/android-apk.yml   builds the APK in the cloud
```

---

## 0. ⚡ Mac quick start (everything from Terminal)

```bash
cd ~/Downloads && unzip skyriot.zip && cd skyriot
bash mac-setup.sh
```
This one script:
1. installs Homebrew, git, Node and the GitHub CLI if they're missing,
2. logs you in to GitHub (opens your browser once),
3. creates **github.com/<you>/skyriot** and pushes the code,
4. waits while GitHub Actions builds the Android APK,
5. downloads **SKYRIOT.apk** to the folder and publishes it as a **GitHub Release**, giving your friends a download link: `https://github.com/<you>/skyriot/releases/latest`.

After you edit the game, run `bash mac-setup.sh` again. It commits, pushes, rebuilds and publishes a new release.

Firebase from the same Terminal (after pasting your config into `public/game.js`, see section 2):
```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only hosting,database
bash mac-setup.sh          # rebuild the APK so it includes your Firebase config
```

---

## 1. Play right now (no setup)

```bash
cd skyriot
npx http-server public -p 8080 -c-1
# open http://localhost:8080  →  "PRACTICE VS BOTS"
```

The bots mode runs entirely offline. You can pick 1–5 bots and Easy, Normal or Hard difficulty.

---

## 2. Put it online with Firebase (to play with friends)

### 2a. One-time setup in the Firebase console (browser)
1. Go to https://console.firebase.google.com → **Add project** (Analytics is optional).
2. **Build → Realtime Database → Create database.** For players in India, pick **asia-southeast1 (Singapore)** for lower ping. Start in **locked mode**: the rules file below replaces it.
3. **Project settings (⚙) → Your apps → Web (`</>`)**. Register the app and copy the `firebaseConfig` object.
4. Open `public/game.js` and paste it over the placeholder at the top:
   ```js
   const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "skyriot-xyz.firebaseapp.com",
     databaseURL: "https://skyriot-xyz-default-rtdb.asia-southeast1.firebasedatabase.app",
     projectId: "skyriot-xyz",
     ...
   };
   ```
   ⚠️ `databaseURL` must be the exact URL shown on the Realtime Database page.

### 2b. Deploy from your terminal
```bash
npm install -g firebase-tools        # once
firebase login                       # opens browser, sign in with Google
cd skyriot
firebase use --add                   # pick your project, alias it "default"
firebase deploy --only hosting,database
```
You'll get a link like **https://skyriot-xyz.web.app**.

### 2c. Play with friends
- Open the link, go to **PLAY WITH FRIENDS**, enter a room code (or tap 🎲), then **JOIN ROOM**.
- Tap 🔗 to copy or share an invite link (`...web.app/?room=ABC12`). Friends who open it land in the same room.
- A room holds up to **6 players**. The first player sets the kill target (10, 15 or 25).

### Handy terminal commands
| What | Command |
|---|---|
| Re-deploy after edits | `firebase deploy --only hosting` |
| Update database rules only | `firebase deploy --only database` |
| Test locally with Firebase | `firebase emulators:start --only hosting` |
| Watch live data | Firebase console → Realtime Database → Data |
| Wipe all rooms | `firebase database:remove /rooms` |
| Preview channel (test link) | `firebase hosting:channel:deploy beta` |

---

## 3. Android

### Option A: Install as an app (no build needed) ⭐ fastest
Open your `web.app` link in **Chrome on Android**, then tap ⋮ → **Install app** (or **Add to Home screen**). It launches fullscreen in landscape with its own icon.

### Option B: Real APK built free on GitHub (no Android Studio)
```bash
cd skyriot
git init && git add . && git commit -m "SKYRIOT v1"
gh repo create skyriot --private --source=. --push    # or create the repo on github.com and git push
```
GitHub builds the APK automatically. Then: **repo → Actions → "Build Android APK" → latest run → Artifacts → `skyriot-apk`**. Unzip it, copy `app-debug.apk` to your phone, and install it (allow "Install unknown apps").
Re-run anytime: **Actions → Build Android APK → Run workflow**.

### Option C: Build on your own PC (needs Android Studio + JDK 21 + Node 24)
```bash
cd skyriot
npm install
npx cap add android
npx cap sync android
npx cap open android        # Android Studio → Build → Build APK(s)
# or headless:  cd android && ./gradlew assembleDebug
```
After editing the game: `npx cap sync android` and rebuild.

> For the Play Store you'd need a signed **release** AAB (`./gradlew bundleRelease` with a keystore). The debug APK is fine for sharing with friends.

---

## 4. Free-tier math (Firebase Spark plan)

| Limit (Spark) | What SKYRIOT uses |
|---|---|
| 100 simultaneous connections | 1 per player, so 16 full rooms at once |
| ~360 MB/day database download | Delta sync ≈ 60–90 bytes × 15 updates/s per player |

A full 6-player room downloads roughly **40–60 KB/s ≈ 150–200 MB per hour**. That's about **2 hours a day** of full 6-player matches for free. A 4-player room is about 2.5× cheaper. If you need more, switch to the Blaze (pay-as-you-go) plan; extra download is billed per GB.

---

## 5. Gameplay

**Weapons:** Pulse Rifle (∞), Scatter Blaster, Railgun (zooms out the camera), Nova Launcher (rocket jumps), Vortex Minigun, Photon SMG.
**Items:** Medkit +55, Shield +60, Overdrive (infinite jetpack + speed), Grenades +2.
**Mechanics:** jetpack fuel, dash (brief invulnerability), melee punch, headshots (×1.5), bounty (3-kill streak = worth 2 kills), multikills (DOUBLE, TRIPLE, QUAD, RAMPAGE), first blood, jump pads, portals, slow-mo on the winning kill, emotes.

| | PC | Android | Gamepad |
|---|---|---|---|
| Move | A / D (S = fast drop) | left stick | left stick |
| Jetpack | W / Space / right-click | push left stick up, or 🚀 | A / LT |
| Aim | mouse, **or arrow keys** (8 directions + auto-aim onto nearby enemies) | right stick (push past the dashed ring to fire) | right stick + RT |
| Fire | left-click · Enter · / · Right Shift | push right stick far | RT |
| Dash | Left Shift / Q | ⚡ | B / LB |
| Grenade | E / G | 💣 | Y |
| Melee | F / V / middle-click | 👊 | RB |
| Reload | R | ⟳ | X |
| Emotes | 1–4 | 😎 | D-pad |
| Scoreboard | hold Tab | | |

---

## 6. Easy tweaks (all in `public/game.js`)
- **New weapon:** add an entry to `WEAPONS` and put its key in a `PICKUP_SPOTS` pool.
- **Map:** edit `WALLS`, `SPAWNS`, `PORTALS`, `JUMP_PADS` (the world is 2400×1350).
- **Feel:** `GRAVITY`, `JET_ACCEL`, `MAX_RISE`, fuel drain `44` per second in `updateFighterPhysics`.
- **Max players:** `MAX_PLAYERS`.

---

## 7. Fixes made to the original code (math and netcode review)

1. **Broken template strings.** Paths like `rooms/${state.roomId}/players/${state.myId}` were garbled in the PDF, which would have crashed online mode. All rebuilt.
2. **Fire rate depended on FPS.** `fireCd = rate` dropped the leftover frame time, so the minigun fired slower at 30 fps than at 144 fps. It now carries the remainder (`fireCd += rate`).
3. **Line of sight skipped walls.** Bots sampled the line every 28 px, but platforms are 22–26 px thick, so bots shot through floors. Now 10 px.
4. **Collision with zero velocity.** Wall push-out used the sign of velocity; after a knockback with `vx = 0` the player stayed stuck inside the wall. It now uses which side the player's center is on.
5. **Jump pads fired twice.** A pad triggered on two consecutive frames (double sound and force). Added a 0.35 s cooldown.
6. **Clock mismatch between phones.** "Stale player" and "old event" checks compared different devices' clocks. Now uses Firebase `serverTimeOffset` and `serverTimestamp()`.
7. **Two players grabbing one pickup.** Both got the item. Now a Firebase **transaction** guarantees one winner.
8. **Bandwidth.** Each bullet was a separate DB push plus remove (minigun ≈ 26 writes/s). Shots are now batched into the player update, and only changed fields are sent.
9. **Round desync.** Clients that reset at slightly different times could re-trigger victory from stale scores. Added a round counter.
10. **Spawn camping.** Random spawns could drop you next to an enemy. Spawns now pick the point farthest from living enemies.
11. **Camera clamp.** It used fixed 240 px margins, so wide screens showed outside the arena. Now it clamps by the real half-viewport ÷ zoom.

Physics constants kept from the original: net jetpack climb = 2250 − 1080 = **1170 px/s²**, a full tank = 100 / 44 ≈ **2.3 s** of flight, and explosion damage falls off linearly from **100% at the center to 35% at the edge**.
