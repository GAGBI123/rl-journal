#!/usr/bin/env bash
# CI (run inside a desktop session: a window manager and X11 or XWayland): Free Play tracking on Linux, the way it
# runs on a real desktop with Rocket League installed through Heroic.
# - A game update turned the Stats API off and the journal is from before the app remembered the install: it must be
#   found through Heroic's list and turned back on.
# - The game (a stand-in fullscreen window with the class and title Proton gives it) reports Free Play: after a minute
#   the offer must be on the overlay, above the game, and the pause shortcut must accept it.
# - The stopwatch must pause when another window is in front, and go on when the game is back.
# - On KDE Wayland (with foot installed) the same with the game as a native Wayland window, as in Proton's Wayland mode:
#   the X server doesn't know that window, KWin has to say it.
# Usage: ci-freeplay-check.sh <AppImage> <folder for screenshots>. SHOT = command that takes a screenshot to $1.
set -u
appimage="$(readlink -f "$1")"
shots="$2"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$shots"
work="$(mktemp -d)"
export RLJ_USER_DATA="$work/profile" RLJ_FIND_INSTALL=1 HOME="$work/home"
unset XDG_CONFIG_HOME XDG_DATA_HOME RLJ_SMOKE_TEST RLJ_SMOKE_OVERLAY
log="$RLJ_USER_DATA/logs/main.log"
game="$work/ssd/rocketleague"
ini="$game/TAGame/Config/DefaultStatsAPI.ini"
heroic="$HOME/.config/heroic/legendaryConfig/legendary"
mkdir -p "$RLJ_USER_DATA" "$heroic" "$(dirname "$ini")"
printf '[TAGame.MatchStatsExporter_TA]\r\nPort=49199\r\nWebPort=49200\r\nPacketSendRate=0\r\n' > "$ini"
printf '{"Sugar":{"app_name":"Sugar","title":"Rocket League\\u00ae","install_path":"%s"}}' "$game" > "$heroic/installed.json"
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA"

shot() { ${SHOT:-import -window root} "$shots/$1.png" > /dev/null 2>&1 || true; }
fail() { echo "FAIL: $1"; shot failed; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- windows"; xwininfo -root -tree 2>/dev/null | head -60; cat "$work/app.log" 2>/dev/null | tail -20; exit 1; }
# has <seconds> <text in main.log>
has() { for _ in $(seq 1 $(($1 * 2))); do grep -qF -- "$2" "$log" 2>/dev/null && return 0; sleep 0.5; done; return 1; }
window() { xdotool search --name "$1" 2>/dev/null | head -n 1; }

"$appimage" --no-sandbox > "$work/app.log" 2>&1 &
has 60 'game connection: waiting' || fail "the app didn't start"
has 20 'stats api {"state":"install found"}' || fail "the Heroic install wasn't found"
has 20 'stats api {"state":"reenabled"' || fail "the Stats API wasn't turned back on"
grep -q 'PacketSendRate=[1-9]' "$ini" || fail "the game's ini still has the Stats API off"

# The game: its process, its fullscreen window, and what it reports. It's in front of the journal's window.
bash -c 'exec -a RocketLeague.exe sleep 600' &
xterm -class steam_app_default -T 'Rocket League (64-bit, DX11, Cooked)' -bg darkgreen -fullscreen -e 'sleep 600' &
xgame=$!
rl=""
for _ in $(seq 1 30); do rl="$(window '^Rocket League \(64')"; [ -n "$rl" ] && break; sleep 0.5; done
[ -n "$rl" ] || fail "no stand-in game window"
xdotool windowactivate "$rl"
FAKE_FREEPLAY_SECONDS=300 FAKE_TTL=300000 node "$here/fake-stats-api.mjs" 49200 DemoPlayer freeplay > "$work/fake.log" 2>&1 &
has 20 'game connection: playlist 9' || fail "Free Play wasn't seen (is the port taken over from the ini?)"
sleep 5
shot 1-in-free-play

has 75 'overlay prompt {"kind":"freeplay"' || fail "Free Play wasn't offered after a minute"
has 10 'overlay shown' || fail "the overlay with the offer never showed"
sleep 2
shot 2-offer
id="$(window '^RL Journal NewPath timer$')"
xwininfo -id "$id" | tee "$shots/overlay.txt"
grep -q 'Map State: IsViewable' "$shots/overlay.txt" || fail "the overlay with the offer isn't visible"
grep -q 'Override Redirect State: yes' "$shots/overlay.txt" || fail "the overlay is managed by the window manager"

xdotool key ctrl+alt+p
has 5 'overlay prompt {"kind":"freeplay","answer":"yes","source":"hotkey"}' || fail "the pause shortcut didn't accept the offer"
has 5 '"mode":"up"' || fail "Free Play isn't being tracked"
sleep 2
shot 3-tracking

journal="$(window '^RL Journal NewPath$')"
xdotool windowactivate "$journal"
has 8 'timer paused {"source":"away"}' || fail "the stopwatch didn't pause when the journal was in front"
xdotool windowactivate "$rl"
has 8 'timer resumed {"source":"away"}' || fail "the stopwatch didn't go on when the game was back"
sleep 1
shot 4-back

if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v foot > /dev/null; then
  grep -qF 'game focus: asking KWin' "$log" || fail "KWin isn't asked which window is in front"
  count() { grep -cF -- "timer $1 {\"source\":\"away\"}" "$log"; }
  # times <seconds> <paused|resumed> <how often by now>
  times() { for _ in $(seq 1 $(($1 * 4))); do [ "$(count "$2")" = "$3" ] && return 0; sleep 0.25; done; return 1; }
  paused="$(count paused)" resumed="$(count resumed)"
  kill "$xgame"
  times 8 paused $((paused + 1)) || fail "the stopwatch didn't pause when the game's window was gone"
  foot -a steam_app_default -T 'Rocket League (64-bit, DX11, Cooked)' -F sleep 60 > /dev/null 2>&1 &
  wgame=$!
  times 8 resumed $((resumed + 1)) || fail "the game as a Wayland window wasn't recognised"
  sleep 1
  shot 5-wayland-game
  foot -a discord -T 'Rocket League chat' sleep 60 > /dev/null 2>&1 &
  chat=$!
  times 8 paused $((paused + 2)) || fail "the stopwatch didn't pause when a window was opened over the Wayland game"
  sleep 1
  shot 6-out-of-the-wayland-game
  kill "$chat"
  times 8 resumed $((resumed + 2)) || fail "the stopwatch didn't go on when the Wayland game was back"
  kill "$wgame"
  echo "Wayland game: OK"
fi
echo "---- main.log"
cat "$log"
echo FREEPLAY_CHECK_OK
