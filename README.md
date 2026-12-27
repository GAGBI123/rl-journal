# RL Journal NewPath

**A training and games journal for Rocket League, for Windows and Linux.**

Plan your season, log what you practise every day, and let your games log themselves while you play. Then see exactly how much you train, what you play, and how you're doing.

![Seasons](docs/screenshots/seasons.png)

## Download

| | Windows 10 / 11 | Linux (x86_64) |
|---|---|---|
| **File** | `RL-Journal-Setup-<version>.exe` | `RL-Journal-x86_64.AppImage` |
| **Get it** | [Latest release](https://github.com/ascneded/rl-journal/releases/latest) | [Download AppImage](https://github.com/ascneded/rl-journal/releases/latest/download/RL-Journal-x86_64.AppImage) |

Free and open source ([MIT](LICENSE)). See the [code signing policy](#code-signing-policy) and [privacy policy](#privacy-policy).

### Install on Windows

1. Download `RL-Journal-Setup-<version>.exe` from the [latest release](https://github.com/ascneded/rl-journal/releases/latest).
2. Run it. Until code signing is active (see the [code signing policy](#code-signing-policy)), Windows may say *"Windows protected your PC"*. Click **More info → Run anyway**.
3. Pick where to install, and RL Journal NewPath opens. It's in your Start menu and on your desktop.

### Install on Linux

1. Download [`RL-Journal-x86_64.AppImage`](https://github.com/ascneded/rl-journal/releases/latest/download/RL-Journal-x86_64.AppImage). Keep it somewhere permanent, such as `~/Applications`.
2. Allow it to run: right-click → **Properties** → **Permissions** → tick *Allow executing file as program* (or run `chmod +x RL-Journal-x86_64.AppImage`).
3. Double-click it. On first start it adds **RL Journal NewPath** to your app menu, so after that you can open it like any other app.

Works on any modern 64-bit distribution (Arch / CachyOS, Fedora, Ubuntu, Debian, openSUSE…), no extra libraries needed.

### Updates

RL Journal NewPath updates itself. New versions are downloaded in the background and installed when you're not in a match or using the app, and you get a message when it's done. You can turn that off in **Settings → App & updates** and install updates with one click instead.

Your journal is never replaced, not by updates and not by running the installer again.

### Uninstall

- **Windows:** Settings → Apps → **RL Journal NewPath** → Uninstall. Your journal stays in `%APPDATA%\RL Journal`; delete that folder too if you want it gone.
- **Linux:** delete the AppImage, plus `~/.local/share/applications/rl-journal.desktop` and `~/.local/share/icons/hicolor/512x512/apps/rl-journal.png` (the app-menu entry). If you turned on *Start when I log in*, also delete `~/.config/autostart/rl-journal.desktop`. Your journal is in `~/.config/RL Journal`.

## Features

### Seasons and days
- Add a season and its dates are filled in from the **Rocket League season calendar**: the current season first, and if you already have it, the seasons before it (start date and length). Custom dates work too. A season that's already over is added as completed.
- Set a season's start and end dates when you add it, or later with **Edit** (the pencil on the season); the number of days follows. Moving the start keeps what you logged on the date you logged it, so only the day numbers change. Anything on days before the new start goes to the same day number (day 1 stays day 1).
- Add days with the **+** after the last day. Only the last day can be removed, and clearing a day empties it without removing it.
- Close a season when it's over: the remaining days are removed and it's marked as completed. Completed seasons sit right next to the current one on the Seasons page, newest first.
- A completed season opens with its **season recap**: training time, games and win rate, ranked 1v1 / 2v2 / 3v3 games with wins and losses, casual, Honor Duels and other modes, what you trained most, your best training day, most games in a day, longest streak, goals / assists / saves per game, shooting %, best match and games per account.
- **Export a season as a text file** (**Export .txt** on the season), or every season at once, one file each (**Settings → Your data → Export seasons as text**). Each day is written out like a Notepad training log, by day number (day 1, day 2, …): every training activity with how long you did it, or **x** if you didn't that day, the total training time and 1vs1 / 2vs2 / 3vs3 matches (x when none), with the season's totals at the end. Numbers are rounded to whole numbers, and wins and losses are left out.
- **You end your days.** A day lasts until you press **End day** (in the sidebar or on the day), so a session that goes past midnight still counts for the day it started. Ended one by mistake? **Reopen day**. Prefer a new day at midnight? Turn off **End days yourself** in Settings.

### Daily log
- Pick a **section** (Training, Games, or your own), then **what you did**, then **time** (in minutes) or **amount**. Totals show as days, hours and minutes (e.g. *1d 4h 20m*).
- Put **sections inside sections**. For example, add *Freeplay* inside Training and log *Overall*, *Flicks* or *Air dribbles* inside it. You'll see your total Freeplay time and the time for each part. An activity you've already been logging can be turned into a section, and what you logged moves to *Overall*.
- Add an optional **description**, like *"aerials, flicks, air dribbles"*.
- Logging the same thing twice in a day adds to that day's total instead of creating a second entry. Games from **different accounts** get their own entry (e.g. *Ranked 2s · Main* and *Ranked 2s · Alt*); **Merge** puts them together, and clicking the accounts badge shows how many games each account played. Prefer them together all the time? Turn off **Keep each account's games apart** in Settings.
- Logged something on the wrong day? **Move** it (the arrows next to an entry) to any other day, all of it or just part: some of the minutes, or pick which games go (for example the ones after midnight).
- Don't want to see your wins and losses on a day? **Hide record** on that day hides them (saved per day).
- **Sort the tracked matches** of a day: most recent, oldest first, by game mode (Ranked 1s, 2s, 3s, then casual, then Honor Duels and private matches), by account, by result or by most points. Games from different accounts have their account's color.
- A tracked game that shouldn't be there (not yours, cancelled, …)? Delete it from the day's **Tracked matches** list: the game and its win or loss come off that day's count too. Games with no touches, points or goals are marked *Didn't start?* so they're easy to spot.
- The day's **Training** box can show the time in minutes only (96 min instead of 1h 36m): click the time to switch, or use **Settings → Appearance → Times**.
- While you type, you see how it compares to **yesterday**, **your average**, the **season average** and your **best day**, including when you set a new personal best.
- Games start with **Ranked 1s / 2s / 3s**, **Casual 1s / 2s / 3s** and **Honor Duel**. Add your own and put them in any order in Settings.

![Day](docs/screenshots/day.png)

### Profile

- Your **profile picture** and **name**. The picture also shows in the top-right corner; click it to open your profile.
- **Training hours per activity** (Free play, Dribbling, …), all time or per season, with totals: hours trained, days trained, hours per training day and your most trained activity.
- Your **rank** (emblem and name) next to your name.
- **Titles**: the ranked reward titles you earned (like *SEASON 21 WARRIOR*); pick one to show under your name.

### Ranks

- **10 ranks**, each with its own emblem: Not Invested, Casual, Rookie Trainer, Enthusiast, Journeyman, Passionate, Warrior, Possessed, Ascended and Kami!.
- Climb with your **training average** (the last 3 days for Casual, Rookie Trainer, Enthusiast and Journeyman, the last 7 days for Passionate and Warrior). Reach a higher rank's average and you jump straight to it.
- **Passionate** and **Warrior** also need an average of **ranked games** a day over those 7 days (Passionate: 3 a day, Warrior: 8 a day). Only ranked games the app logged from Rocket League count. To keep them, that average can't fall more than 2 games a day under it (Passionate: 1 a day, Warrior: 6 a day).
- Only training timed with the **timer or stopwatch** (routine items run with their timer included) counts. Time typed in by hand doesn't.
- The ranks up to Enthusiast can't be lost during a season. Journeyman, Passionate and Warrior drop one rank if your training average falls more than 5 min a day under what they need (Journeyman: your last 3 days; Passionate and Warrior: your last 7 days). Never below Enthusiast. A rank you just reached is safe for its first 2 days.
- **Possessed, Ascended and Kami!**: if you want to enter the domain of the gods, you should figure out how to do so yourself!
- Every new season starts **3 ranks below** where you finished.
- The bar toward your next rank starts empty at the rank you have: with Passionate (60 min) it fills up over the 15 min left to Warrior (75 min). Every rank up starts a new bar. Toward Possessed, Ascended and Kami! only a bar with a % shows, once you're at least half way. Once you're Kami!, a bar shows what you need to stay there.
- The **Ranks** page shows your rank, what the next rank needs, how to keep yours, every rank and your rank history per season. You get a message when you rank up or drop.
- **Ranked reward titles**: hold Warrior, Possessed, Ascended or Kami! (or a higher rank) for 7 days in a row in a season and you earn its title for that season, like *SEASON 21 WARRIOR*, each rank in its own colour. A "New item" screen shows your name with your new title; show it on your Profile.

### Training routines
- Save a **routine**: a list of trainings, each with a time, an amount or a stopwatch, e.g. *Freeplay 10 min, 50 shots in a training pack, Kickoffs with a stopwatch* (**Routines** in the sidebar).
- Start it on any day: it shows as a checklist. Tick items off, or press **Start** to run their timers. With **Auto-next** on, the next item is set up as soon as one is done (its [map](#maps) too), so you can stay in game and press start when you're ready.
- Each completed item adds its time or amount to the day like any other entry.
- **5 more minutes:** when a training is done and the next one waits, press **+5** (on the overlay, the timer, or with the done shortcut) to train the last one 5 more minutes first. The time is added to it.
- **Skip** a training for now (on the routine, the timer or the overlay): the routine goes on, and comes back to what you skipped once the rest is done, in order.
- A training counts as done once it has all its time. Finish or skip it earlier and the time so far is logged, and the routine comes back for the rest at the end.
- Whatever you log that day for an item's activity counts towards it, before or after you add the routine: items you already did are ticked off, partly done ones show what's left, and if you did more, the item shows what you really did. Ticking an item only adds what's still missing, so nothing is counted twice.

### Maps
- **Play workshop maps in Free Play**, without another app. Put your maps in one folder (`.upk`, `.udk` or `.zip`) and they show up under **Maps**, with their pictures, search, sorting and favorites. **Add maps** or drop files on the page to copy them in.
- **Load map** puts a map in place of Underpass. Then open **Training → Free Play → Underpass** in Rocket League. Only you see it, and only offline: it's a file on your computer.
- If the game has Underpass open, the map waits and loads by itself once you're back in the main menu.
- The original Underpass is always kept. **Restore the original** puts it back, and it also happens when RL Journal NewPath quits (you can turn that off). Game updates are noticed, so an old copy never replaces a newer one.
- **In-game map picker:** press **F3** (or any shortcut you set) to pick a map over the game, with the mouse or the arrow keys, in Borderless or Windowed mode (on Linux, fullscreen too: the picker doesn't take the game's focus).
- **A map for each training:** give a training its own map, or Free Play, from **Settings → Sections & activities**, the entry form or the map's card. When you start it, or a routine moves on to it, the map is loaded and the overlay tells you to open it. Prefer to be asked first? Set **When a training with a map starts** to *Ask me*. Rocket League doesn't let apps start Free Play, so that click stays yours.
- **Coming from RL Map Loader?** Your maps folder, favorites, pictures and shortcut are taken over the first time RL Journal NewPath starts. Quit the old app afterwards, so the two don't share a shortcut.

![Maps](docs/screenshots/maps.png)

### Training timer and in-game overlay
- **Timer:** pick what you're training, enter how long, and click **Timer**. When the time is up it's added to the day by itself, with your description.
- **Stopwatch:** don't know how long you'll train? Click **Stopwatch**. It counts up from 0, and when you stop it the time you trained is added to the day.
- **Free Play tracking:** after a minute in Free Play, RL Journal NewPath offers to track it, in the overlay and in the app. Say yes and a stopwatch runs from when you started. It pauses when you leave, goes on if you come back within a minute, and is logged if you don't. Turn it off, or choose what it's logged as, in **Settings → Timer & overlay**.
- Pause, resume, stop (logs the time so far) or cancel from the top bar, or from the timer card on the day page.
- **Need more time?** When a timer reaches 0:00 it waits for you: type how many minutes to add in the top bar, the routine list or the timer popup (press **+** / **Add time**), or press **+5** on the overlay to keep going, or the pause shortcut in game for 5 more minutes. The whole time is logged when you press done.
- While Rocket League is running, a small **overlay at the top of the screen** shows the time left and what it's for, with a pause button that doesn't take focus away from the game.
- Press **Ctrl + Alt + P** to pause or resume and **Ctrl + Alt + O** to stop and log, also while you're in game (the game keeps the mouse to itself, so shortcuts are the surest way). Set any key or combination you like in Settings (click and press the keys), or turn them off.
- **Close the overlay** with its **✕** or **Ctrl + Alt + H**: the timer keeps going, and the overlay stays away for the rest of the routine. Press the shortcut again (or use the timer in the top bar) to bring it back.
- **Controller shortcuts:** pause, finish and skip with your controller (PlayStation, Xbox and others), also in game. Set them in **Settings → Timer & overlay → Controller**: click, hold the buttons, let go. The game gets the same presses, so pick buttons you don't use in game, or a combo.
- **GameSir Tarantula 8K on Linux:** its extra buttons (C1–C4, T1–T3, L4, R4, Share) work as shortcuts too, and the game never sees those. The controller has to be in PC mode (hold **Home + X** for 2 seconds). Linux only lets the app read them with permission. If you use [Deadband](https://github.com/broroeror/deadband) you already gave it; otherwise run this once and plug the controller in again:

  ```bash
  echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3537", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-rl-journal-gamesir.rules && sudo udevadm control --reload-rules && sudo udevadm trigger
  ```
- **Pauses while you're out of the game:** switch from Rocket League to another window and the timer pauses; it goes on when you're back. A timer you start in the app while the game is open waits until you're in the game. To run one outside the game, press Resume; with Rocket League closed, timers just run. A paused timer flashes, so you don't forget it.
- The overlay works with Rocket League in **Borderless** or **Windowed** mode. In exclusive Fullscreen, Windows draws the game over every other window, so switch to Borderless (Settings → Video → Display mode) to see it. Drawing inside a fullscreen game would mean hooking into the game process, which anti-cheat doesn't allow. You can turn the overlay off, move it or change its size (0% to 400%; 0% hides it) in **Settings → Timer & overlay**.
- **Linux:** Wayland doesn't let apps keep a window on top of others, so on a Wayland desktop (KDE, GNOME, …) RL Journal NewPath runs through XWayland, like Rocket League under Proton does. There the overlay isn't handled by the window manager and stays above the game, in Borderless and Fullscreen. To keep RL Journal NewPath on native Wayland instead (no overlay over the game), start it with `RLJ_WAYLAND=1`.

### Automatic game logging
RL Journal NewPath uses Rocket League's official [Stats API](https://www.rocketleague.com/developer/stats-api) to log your games for you while the app is running, even when it's minimized to the tray.

- Every online match you finish is added to the current day: **ranked or casual**, the **mode**, **win or loss**, the score and your goals, assists, saves and shots.
- **Honor Duels** are logged separately, with their own wins and losses. Duels you only watch (two others in your lobby) are not logged.
- It works out which account you're playing on by itself, so it handles **multiple accounts** with no setup. The top bar shows *Game connected · your account*.
- Training, workshop maps and offline games are never logged as games, and Free Play only if you say yes to tracking it. **Matches that never got going** (cancelled before kickoff, e.g. because a player didn't join) aren't logged either: no touches, no goals and no time on the clock means no game.
- **Friends:** add other players by their RL Journal name (you both need to have joined the leaderboard with a Rocket League account connected). The app recognizes them in your games on any of their connected accounts, marks those games "with Sam" or "vs Sam", and lists every game you had together.
- **Keep score against your friends:** choose who you played in a private match (on the day page or the **Friends** page), and the app remembers that player for the next games. Played a whole session with someone? Choose them once for all of that day's private matches, or set **Playing against now** before you start. The **Friends** page lists your wins and losses against each friend, with the goals and every game. You can also count games the app didn't log.
- Private matches are logged too. In **Settings → Games & logging → Private matches** you can keep them out of your wins, losses and win rates (they still count as games), or not log them at all.
- Win/loss tracking can be switched off separately for regular games and for Honor Duels.
- You get a notification for each logged game.

**One-time setup:** open **Accounts & Sync** and click **Enable Stats API**, then restart Rocket League once. The app finds your game automatically, on Windows (Epic or Steam) and on Linux (Steam/Proton, Heroic, Lutris or Bottles). If it can't, choose the folder yourself. It's the one that contains `TAGame`.

### Statistics
- The 10 stats that matter most, for each season or all time: total, daily and last 7 days' training time, training by drill, total and daily games, win rate, games by mode, current streak and longest training day.
- **Show all statistics** opens the other 40 or so: ranked vs casual, Honor Duels, records, best weekday, goals, saves, shooting % and more, with a search.
- Charts for training time and games per mode, plus a table that compares your seasons side by side.
- **Star** the stats you care about most to pin them to the top of Statistics and to your home screen.

![Statistics](docs/screenshots/statistics.png)

### Make it yours
- Two looks: **Aurora** (new in 1.7, the default: glass panels, glowing accents and bolder type) and **Classic** (the original look). Switch in **Settings → Appearance**, where you can also choose to show long times in days (1d 4h 20m) or only in hours and minutes (28h 20m).
- Settings work like a game's settings menu: tabs across the top (Appearance, Sections & activities, Games & logging, Timer & overlay, App & updates, Your data); the left and right arrow keys switch between them.
- **Your own colors:** start from a set (*Purple haze*, *Toxic*, *Champion gold*, *Ice*, *Crimson*, *Mono*…) or pick the accent, second accent, background, cards, text, wins and losses yourself. They work with both looks.
- **Any picture as the app icon:** the window, the taskbar, the tray and your RL Journal NewPath shortcuts (Windows) or the app-menu entry (Linux) use it. Choose whether it fills the square and has rounded corners; *Default icon* brings the RL Journal NewPath icon back.

![Appearance](docs/screenshots/appearance.png)

### Leaderboard
- **A shared leaderboard**, if you want to be on it: join with Discord and compare your rank, training hours, ranked games and averages a day (last 7 days and this season) with everyone else who joined, this season or all time. Click a player to open their profile.
- Nothing is sent until you join, and **Leave and delete my scores** removes everything again.

### Your data
- Everything is stored locally on your computer. There's no account and no cloud (unless you choose to join the shared leaderboard).
  - Windows: `%APPDATA%\RL Journal\journal.json`
  - Linux: `~/.config/RL Journal/journal.json`
- A daily backup is kept for 14 days, and you can export and import backups in Settings.

## Build from source

Requires [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/ascneded/rl-journal.git
cd rl-journal
npm install
npm run dev          # run with hot reload
npm test             # unit tests
npm run dist:win     # Windows installer → release/
npm run dist:linux   # Linux AppImage → release/ (run on Linux)
```

Handy for development:

- `node scripts/fake-stats-api.mjs 49124 YourName session` pretends to be Rocket League: freeplay, then a Ranked 3s win, then an Honor Duel. Pass a playlist id instead of `session` for a single match (11 = Ranked 2s, 3 = Casual 3s, 53 = Honor Duel), or `cancelled` for a match that's called off before kickoff.
- `npm run icon` renders `build/icon.svg` (the app icon) to the PNGs the installers use.
- `RLJ_USER_DATA=<folder>` runs the app with a separate data folder.

### Windows and Linux, always

Every feature and every update has to work on Windows **and** Linux before it's released. The Linux target is CachyOS with KDE Plasma on Wayland, with Rocket League installed through the Heroic Games Launcher (Proton, on XWayland). Anything that touches the overlay, shortcuts, windows, files or the game gets a check on Linux in `.github/workflows/build.yml` (see `scripts/ci-*.sh`), not only on Windows.

### Releasing

Bump `version` in `package.json`, commit, and run `npm run release`. It tags the commit. GitHub Actions then builds the Windows installer and the Linux AppImage, tests that the app starts, and publishes the release. Installed apps update from there.

### Project layout

| Folder | What's in it |
|---|---|
| `src/main` | Electron main process: storage, Stats API client, game config setup, workshop maps, updater, Linux integration, tray |
| `src/preload` | The bridge between the app window and the main process |
| `src/renderer` | The React UI. `lib/` holds the journal, statistics and sync logic |
| `src/shared` | Data model and Rocket League playlist list |
| `tests` | Unit tests |
| `.github/workflows` | Windows + Linux builds and releases |

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org). *(Applied for; Windows releases are signed from the first release after approval.)*

- Committers and reviewers: [ascneded](https://github.com/ascneded)
- Approvers: [ascneded](https://github.com/ascneded)

Every release is built by GitHub Actions from the source code in this repository (see `.github/workflows/build.yml`), and every signing request is approved by hand.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. In detail:

- **Your journal stays on your computer.** There is no account, no telemetry and no analytics.
- **Shared leaderboard (optional):** nothing is sent unless you press **Join with Discord** on the Leaderboard page. From then on the app sends your profile name, your rank and, for each day, your timed training minutes, ranked games, wins and losses to the project's database, hosted by [Cloudflare](https://www.cloudflare.com/privacypolicy/). Your notes, routines and friends list are never sent. Signing in with Discord is only used to know it's you: the database keeps your Discord ID, not your e-mail address, and other players don't see it. Everyone on the leaderboard sees your name, rank, whole hours, games, wins, losses, and your average training time and ranked games a day (last 7 days and this season). While you show your profile there, your profile picture, the title you show and your 8 most trained activities (name and hours) are sent and shown too, and your Rocket League account IDs are sent as hashes (scrambled codes). With those, other connected players' apps show your RL Journal name when one of your accounts is in their games, and they can add you as a friend. Your app checks the accounts in your own games the same way; those aren't kept. **Hide my profile** removes all of this from the database; players who already added you keep the games in their own journal. **Leave and delete my scores** deletes all of it.
- **Rocket League Stats API:** to log games, the app connects to the game's Stats API on your own computer (`localhost`). This connection never leaves your PC. You can turn it off in **Accounts & Sync**.
- **Updates:** every few hours the app asks GitHub (github.com) whether a newer version exists, and downloads it from there. Like any download, GitHub sees your IP address ([GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)). Nothing about you or your journal is sent. You can turn automatic checks off in **Settings → App & updates**.
- **Season dates:** when you add a season (and update checks are on), the app downloads the Rocket League season calendar (`seasons.json`) from this GitHub repository, so it knows about new seasons. Nothing is sent.
- **App icon:** a picture you pick as the app icon is copied into your data folder. On Windows the app also points its own shortcuts (desktop, Start menu, taskbar pins) at it; *Default icon* undoes that.
- **Game config:** the app changes Rocket League's `TAStatsAPI.ini` / `DefaultStatsAPI.ini` when you click **Enable Stats API**, and keeps a backup of the original file. If a game update turns it off again, the app turns it back on while automatic logging is on.
- **Window in front and controllers:** to pause the timer while you're out of the game, the app checks which program's window is in front (its name; on Linux, for games started through Proton, also the window's title; on KDE Plasma it asks KDE, which only answers whether it's Rocket League). With controller shortcuts set, it reads your controllers' buttons while a timer runs (on Linux, for the extra buttons of a GameSir Tarantula 8K, directly from the controller; it changes nothing on it). Neither is saved or sent anywhere.
- **Maps:** loading a map replaces one file of your Rocket League install, `Labs_Underpass_P.upk`, and only when you load a map or start a training that has one. The original is kept in your data folder. Nothing is downloaded or uploaded.

## Credits

The idea for RL Journal NewPath came from **Ascènd.** — see **About** in the app for the full (completely unbiased) story.

Fonts: [Inter](https://github.com/rsms/inter) and [Outfit](https://github.com/Outfitio/Outfit-Fonts), both under the SIL Open Font License 1.1 (see `assets/fonts`). Icons: [Lucide](https://lucide.dev).

How the GameSir Tarantula 8K reports its extra buttons was worked out by the [Deadband](https://github.com/broroeror/deadband) project.

## License

[MIT](LICENSE) © GAGBI123, ascneded

---

RL Journal NewPath is a fan-made project. It is not affiliated with or endorsed by Psyonix or Epic Games. Rocket League is a trademark of Psyonix.
