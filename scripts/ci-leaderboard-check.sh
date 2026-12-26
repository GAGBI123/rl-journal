#!/usr/bin/env bash
# CI (run inside a desktop session: X11 or XWayland): the shared leaderboard on Linux, with the server's real code on
# this computer (ci-leaderboard-server.ts) and a stand-in for the browser and Discord. Clicks through the page:
# - Nothing is asked or sent before joining.
# - Join with Discord opens the browser, comes back to the app, and the scores arrive (only the summary).
# - Rocket League accounts are only sent as hashes, and a player of the leaderboard is recognized in a logged game.
# - Another player's profile opens, and hiding your own takes it off the server.
# - After a restart you're still signed in, and new training is sent.
# - Leave and delete removes everything from the server.
# Usage: ci-leaderboard-check.sh <AppImage> <folder for screenshots>
set -u
appimage="$(readlink -f "$1")"
shots="$2"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$shots"
work="$(mktemp -d)"
export RLJ_USER_DATA="$work/profile" HOME="$work/home" RLJ_LEADERBOARD_URL="http://127.0.0.1:8799"
unset XDG_CONFIG_HOME XDG_DATA_HOME RLJ_SMOKE_TEST RLJ_SMOKE_OVERLAY RLJ_FIND_INSTALL
log="$RLJ_USER_DATA/logs/main.log"
port=9388
mkdir -p "$RLJ_USER_DATA" "$HOME" "$work/bin"
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA"
# 95 minutes with the timer today, 60 typed by hand (not counted), and a note that must stay here.
node -e '
const fs = require("fs"), f = process.argv[1] + "/journal.json", j = JSON.parse(fs.readFileSync(f));
const at = new Date().toISOString();
const entry = (id, minutes, by) => ({ id, activityId: "act-freeplay", measure: "time", minutes, sessions: [{ id: id + "-s", value: minutes, note: "SECRET note", at, by }], createdAt: at });
j.settings.updateChecks = false;
j.seasons[0].days[3].entries.push(entry("e1", 95, "timer"));
j.seasons[0].days[2].entries.push(entry("e2", 60, "hand"));
// A ranked 2v2 with one of the leaderboard players as a teammate, and somebody who does not use the app.
const day = j.seasons[0].days[3];
j.accounts = [{ id: "acc-1", label: "DemoPlayer", platform: "epic", inGameNames: ["DemoPlayer"], color: "#3b82f6", primaryIds: ["Epic|fake-me|0"], liveGame: true, createdAt: at }];
day.entries.push({ id: "g1", activityId: "act-2s", measure: "amount", amount: 1, wins: 1, losses: 0, auto: true, createdAt: at });
j.matches = [{ id: "m1", guid: "g-1", at, date: day.date, seasonId: "season-1", dayId: day.id, entryId: "g1", activityId: "act-2s", accountId: "acc-1", playlistId: 11, mode: "Ranked 2s", result: "win", teamScore: 3, opponentScore: 1, others: [{ name: "kes", primaryId: "Steam|player-0|0", mate: true }, { name: "Stranger", primaryId: "Steam|nobody|0" }], source: "game" }];
fs.writeFileSync(f, JSON.stringify(j));' "$RLJ_USER_DATA"

# The browser: signs in at "Discord" and goes where that sends it.
cat > "$work/bin/xdg-open" <<BROWSER
#!/usr/bin/env bash
echo "opened \${1%%\\?*}" >> "$work/browser.log"
to="\$(curl -s -o /dev/null -w '%{redirect_url}' "\$1")"
case "\$to" in https://discord.com/oauth2/authorize*scope=identify*) ;; *) echo "not Discord: \$to" >> "$work/browser.log"; exit 1 ;; esac
state="\$(sed -E 's/.*[?&]state=([^&]*).*/\\1/' <<< "\$to")"
curl -sL "$RLJ_LEADERBOARD_URL/callback?code=ok&state=\$state" >> "$work/browser.log"
BROWSER
chmod +x "$work/bin/xdg-open"
export PATH="$work/bin:$PATH"

finish() { kill "${server:-}" 2>/dev/null; [ -n "${app:-}" ] && kill "$app" 2>/dev/null; pkill -f "remote-debugging-port=$port" 2>/dev/null; }
trap finish EXIT
fail() { echo "FAIL: $1"; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- server"; cat "$work/server.log" 2>/dev/null; echo "---- browser"; cat "$work/browser.log" 2>/dev/null; echo "---- app"; tail -20 "$work/app.log" 2>/dev/null; page "1" leaderboard-failed; exit 1; }
has() { for _ in $(seq 1 $(($1 * 4))); do grep -qF -- "$2" "${3:-$log}" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
page() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify([{ eval: process.argv[2], wait: 400, ...(process.argv[3] ? { shot: process.argv[3] } : {}) }]))' "$work/step.json" "$1" "${2:-}"
  timeout 20 node "$here/cdp.mjs" $port "$shots" "$work/step.json" 2>&1
}
shows() { for _ in $(seq 1 20); do page "document.body.innerText.includes('$1')" | grep -q 'eval: true' && return 0; sleep 0.3; done; return 1; }
click() { page "(() => { const b = [...document.querySelectorAll('$1')].find((b) => b.textContent.includes('$2')); b.click(); return 'clicked ' + b.textContent; })()"; }
db() { curl -s "$RLJ_LEADERBOARD_URL/test/db"; }
db_has() { for _ in $(seq 1 $(($1 * 2))); do db | grep -qF -- "$2" && return 0; sleep 0.5; done; return 1; }
start() {
  "$appimage" --no-sandbox --remote-debugging-port=$port >> "$work/app.log" 2>&1 &
  app=$!
  for _ in $(seq 1 90); do page "document.querySelectorAll('.nav-item, aside button').length" 2>/dev/null | grep -q 'eval: [1-9]' && break; sleep 0.5; done
  click 'aside button, .nav-item' Leaderboard
}

(cd "$here/.." && npx esbuild scripts/ci-leaderboard-server.ts --bundle --platform=node --format=esm --outfile="$work/server.mjs" --log-level=error) || fail "the server couldn't be built"
node "$work/server.mjs" 8799 "$here/../server/schema.sql" > "$work/server.log" 2>&1 &
server=$!
has 10 'server ready' "$work/server.log" || fail "the server didn't start"

start
shows 'Join the leaderboard' || fail "no way to join"
page "1" leaderboard-1-join
sleep 1
[ "$(curl -s "$RLJ_LEADERBOARD_URL/test/calls")" = "[]" ] || fail "something was sent before joining"

page "(() => { const i = document.querySelector('.lb-join input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Nova'); i.dispatchEvent(new Event('input', { bubbles: true })); return i.value; })()"
click '.lb-join button' 'Join with Discord'
has 10 'All done!' "$work/browser.log" || fail "the sign-in didn't come back to the app"
db_has 10 '"minutes":95' || fail "the scores didn't arrive"
db | grep -q '"name":"Nova"' || fail "the name didn't arrive"
db | grep -q '"minutes":60' && fail "training typed by hand was counted"
grep -q SECRET "$work/server.log" && fail "a note was sent"
shows 'Kestrel' || fail "the board doesn't show the other players"
shows '(you)' || fail "the board doesn't show you"
page "1" leaderboard-2-board
db_has 5 '"accounts":[{"account":' || fail "the profile didn't arrive"
grep -qiE 'fake-me|player-0|nobody|Stranger' "$work/server.log" && fail "a Rocket League account left this PC unscrambled"
click '.lb-open' Kestrel
shows 'On the leaderboard since' || fail "another player's profile doesn't open"
shows 'Dribbles' || fail "the profile doesn't show what they trained"
page "1" leaderboard-3-player
click 'aside button, .nav-item' Friends
shows 'RL Journal players in your games' || fail "the player in the logged game wasn't recognized"
page "1" leaderboard-4-friends
click '.friend-match button' 'Add friend'
shows '1 game as teammates' || fail "the game together isn't with the new friend"
click 'aside button, .nav-item' Leaderboard
click '.lb-foot button' 'Hide my profile'
db_has 5 '"profile":[],"accounts":[]' || fail "hiding the profile didn't take it off the server"
[ "$(stat -c %a "$RLJ_USER_DATA/leaderboard.json")" = 600 ] || fail "others can read the sign-in"
node -e 'const f = JSON.parse(require("fs").readFileSync(process.argv[1])); console.log("sign-in kept in the key store:", !!f.locked)' "$RLJ_USER_DATA/leaderboard.json"

# Restart, then 30 more minutes: signed in still, and only that day goes out again.
kill "$app"; pkill -f "remote-debugging-port=$port"; sleep 2
node -e '
const fs = require("fs"), f = process.argv[1] + "/journal.json", j = JSON.parse(fs.readFileSync(f));
const e = j.seasons[0].days[3].entries.find((e) => e.id === "e1");
e.minutes += 30; e.sessions[0].value += 30;
fs.writeFileSync(f, JSON.stringify(j));' "$RLJ_USER_DATA"
start
shows '(you)' || fail "signed out after a restart"
db_has 25 '"minutes":125' || fail "new training wasn't sent"
[ "$(grep -c opened "$work/browser.log")" = 1 ] || fail "the browser opened again"

click '.lb-foot button' 'Leave and delete'
sleep 0.5
click '.modal button, [role=dialog] button' 'Leave and delete'
db_has 5 '{"player":[],"days":[],"profile":[],"accounts":[],"sessions":0}' || fail "leaving didn't delete everything: $(db)"
shows 'Join the leaderboard' || fail "still on the board after leaving"
echo "---- main.log"
cat "$log"
echo "---- server"
cat "$work/server.log"
echo LEADERBOARD_CHECK_OK
