#!/usr/bin/env bash
# CI (run inside a desktop session: X11 or XWayland): the extra buttons of a GameSir Tarantula 8K as controller
# shortcuts. The controller is a pretend one (ci-fake-gamesir.py), but everything from the kernel up is real.
# - Settings must say what to do when the app may not read the controller, and go on by itself once it may.
# - Recording C1 for pause and T1 + T2 for done, by clicking in Settings and pressing them.
# - With a timer running and the game in front, C1 must pause it and T1 + T2 (not T1 alone) must finish it.
# - The controller is only read while that's needed, and gets nothing but the keep-alive.
# Usage: ci-controller-check.sh <AppImage> <folder for screenshots>
set -u
appimage="$(readlink -f "$1")"
shots="$2"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$shots"
work="$(mktemp -d)"
export RLJ_USER_DATA="$work/profile" HOME="$work/home"
unset XDG_CONFIG_HOME XDG_DATA_HOME RLJ_SMOKE_TEST RLJ_SMOKE_OVERLAY RLJ_FIND_INSTALL
log="$RLJ_USER_DATA/logs/main.log"
pad="$work/pad"
port=9377
mkdir -p "$RLJ_USER_DATA" "$HOME" "$pad"
root=""
[ "$(id -u)" = 0 ] || root="sudo"
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA"

finish() { touch "$pad/stop"; [ -n "${app:-}" ] && kill "$app" 2>/dev/null; pkill -f "remote-debugging-port=$port" 2>/dev/null; }
trap finish EXIT
fail() { echo "FAIL: $1"; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- controller"; cat "$work/pad.log" 2>/dev/null; echo "---- app"; tail -20 "$work/app.log" 2>/dev/null; page "[...document.querySelectorAll('.shortcut-key')].pop()?.scrollIntoView({ block: 'center' })" controller-failed; exit 1; }
# has <seconds> <text> [file]
has() { for _ in $(seq 1 $(($1 * 4))); do grep -qF -- "$2" "${3:-$log}" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
count() { grep -cF -- "$1" "${2:-$log}" 2>/dev/null; }
# page <javascript> [screenshot]: runs it in the app's window and prints the result
page() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify([{ eval: process.argv[2], wait: 400, ...(process.argv[3] ? { shot: process.argv[3] } : {}) }]))' "$work/step.json" "$1" "${2:-}"
  timeout 20 node "$here/cdp.mjs" $port "$shots" "$work/step.json" 2>&1
}
shows() { for _ in $(seq 1 12); do page "document.body.innerText.includes('$1')" | grep -q 'eval: true' && return 0; sleep 0.3; done; return 1; }
press() { echo "$1" > "$pad/press.new" && mv "$pad/press.new" "$pad/press"; sleep 0.6; }
click() { page "(() => { const b = [...document.querySelectorAll('$1')]$2; b.click(); return 'clicked ' + b.textContent; })()"; }

# The controller, readable by root only, like any new hidraw device.
$root modprobe uhid 2>/dev/null
[ -e /dev/uhid ] || $root mknod /dev/uhid c 10 239 || fail "no /dev/uhid here"
$root python3 "$here/ci-fake-gamesir.py" "$pad" > "$work/pad.log" 2>&1 &
has 10 'plugged in' "$work/pad.log" || fail "the pretend controller couldn't be made"
sleep 0.5
nodes() { for d in /sys/class/hidraw/hidraw*; do grep -q '00003537:0000103D' "$d/device/uevent" 2>/dev/null && basename "$d"; done; }
[ -n "$(nodes)" ] || fail "the kernel has no hidraw device for it"
# In a container, /dev doesn't follow the kernel.
for n in $(nodes); do [ -e "/dev/$n" ] || $root mknod -m 600 "/dev/$n" c $(tr ':' ' ' < "/sys/class/hidraw/$n/dev"); done
ls -l $(nodes | sed 's|^|/dev/|')

"$appimage" --no-sandbox --remote-debugging-port=$port > "$work/app.log" 2>&1 &
app=$!
has 60 'game connection: waiting' || fail "the app didn't start"
for _ in $(seq 1 30); do page "document.body.innerText.length" | grep -q 'eval: [1-9]' && break; sleep 0.5; done
click '.nav-item, nav a, nav button, aside button' ".find((b) => b.textContent.includes('Settings'))"
click '[role=tab]' ".find((b) => b.textContent.includes('Timer'))"
grep -q 'controller extra buttons' "$log" && fail "the controller was read before it was needed"

record() { click '.shortcut-key' ".filter((b) => b.querySelector('.lucide-gamepad-2, .lucide-gamepad2'))[$1]"; }
record 0
if [ -n "$root" ]; then
  has 5 'controller extra buttons {"state":"denied"' || fail "it isn't told that it may not read the controller"
  shows 'need permission first' || fail "Settings doesn't say what to do"
  page "document.querySelector('.pad-hint').scrollIntoView({ block: 'center' })" controller-1-permission
  for n in $(nodes); do $root chmod 666 "/dev/$n"; done # what the rule does on a desktop
fi
has 5 'controller extra buttons {"state":"open"' || fail "the controller wasn't opened"
has 5 'controller extra buttons {"state":"reporting"}' || fail "no reports from the controller"
press c1
shows 'Saved: C1.' || fail "C1 wasn't recorded"
record 1
sleep 0.5
press "t1 t2"
shows 'Saved: T1 + T2.' || fail "T1 + T2 wasn't recorded"
page "document.querySelectorAll('.shortcut-key')[document.querySelectorAll('.shortcut-key').length - 1].scrollIntoView({ block: 'center' })" controller-2-recorded
has 3 'closed' "$work/pad.log" || fail "the controller is still being read after recording"

# In game: the game in front, a timer running.
bash -c 'exec -a RocketLeague.exe sleep 120' &
xterm -class steam_app_default -T 'Rocket League (64-bit, DX11, Cooked)' -bg darkgreen -fullscreen -e 'sleep 120' &
for _ in $(seq 1 20); do rl="$(xdotool search --name '^Rocket League \(64' 2>/dev/null | head -n 1)"; [ -n "$rl" ] && break; sleep 0.5; done
[ -n "$rl" ] || fail "no stand-in game window"
xdotool windowactivate "$rl"
page "window.rlj.timerStart({ activityId: 'none', label: 'Training', activityName: 'Air dribbles', seasonId: 'season-1', dayId: 'day-3', date: new Date().toISOString().slice(0, 10), durationMs: 600000 }).then((t) => 'timer ' + t.id)"
has 5 'timer started' || fail "no timer"
sleep 2.5
press c1
[ "$(count 'timer toggle {"source":"controller","running":true}')" = 1 ] || fail "C1 didn't pause the timer (once)"
press c1
[ "$(count 'timer toggle {"source":"controller","running":false}')" = 1 ] || fail "C1 didn't start it again"
press t1
grep -q 'timer finish' "$log" && fail "T1 alone finished the timer"
press "l4 share"
press "t1 t2"
has 3 'timer finish {"source":"controller"' || fail "T1 + T2 didn't finish the timer"
[ "$(count 'timer toggle')" = 2 ] || fail "another button toggled the timer"
sleep 1
[ "$(count opened "$work/pad.log")" = "$(count closed "$work/pad.log")" ] || fail "the controller is still being read without a timer"
grep -q UNEXPECTED "$work/pad.log" && fail "the app sent something else to the controller"

# Started in the app with the game open behind it: the timer waits for the game.
resumed="$(count 'timer resumed {"source":"away"}')"
xdotool windowactivate "$(xdotool search --name '^RL Journal NewPath$' 2>/dev/null | head -n 1)"
sleep 1
page "window.rlj.timerStart({ activityId: 'none', label: 'Training', activityName: 'Flicks', seasonId: 'season-1', dayId: 'day-3', date: new Date().toISOString().slice(0, 10), durationMs: 600000 }).then((t) => 'timer ' + t.id)"
has 6 'timer waits for Rocket League' || fail "a timer started in the app didn't wait for the game"
sleep 1.5
[ "$(count 'timer resumed {"source":"away"}')" = "$resumed" ] || fail "the waiting timer started outside the game"
page "document.querySelector('.timer-pill')?.scrollIntoView()" controller-3-waiting
xdotool windowactivate "$rl"
sleep 2
[ "$(count 'timer resumed {"source":"away"}')" = "$((resumed + 1))" ] || fail "the waiting timer didn't start in the game"
page "window.rlj.timerControl('cancel').then(() => 'cancelled')"
echo "---- main.log"
cat "$log"
echo "---- controller"
cat "$work/pad.log"
echo CONTROLLER_CHECK_OK
