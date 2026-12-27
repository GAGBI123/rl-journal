#!/usr/bin/env bash
# CI (run inside xvfb-run, with RLJ_SMOKE_TEST, RLJ_SMOKE_OVERLAY, RLJ_USER_DATA and XDG_SESSION_TYPE=wayland set,
# and a stand-in "RocketLeague.exe" process running): start the AppImage as if on a Wayland desktop whose XWayland
# is the Xvfb display. It must restart itself under X11, and with a timer running its overlay must be an
# override-redirect window: one the window manager leaves alone, so it's drawn above the game, fullscreen too.
# The map picker (opened 6 s in) must be one as well, never taking the game's focus, and take Esc while it's open.
# Then the timer must pause when a stand-in game window stops being the active window, and go on when it's back.
set -u
appimage="$1"
log="$RLJ_USER_DATA/logs/main.log"

"$appimage" --no-sandbox --hidden > first-instance.log 2>&1
echo "first instance exited with $?"

id=""
for _ in $(seq 1 60); do
  id=$(xwininfo -root -tree 2>/dev/null | grep '"RL Journal NewPath timer"' | awk '{print $1}' | head -n 1)
  if [ -n "$id" ] && xwininfo -id "$id" | grep -q 'Map State: IsViewable'; then break; fi
  id=""
  sleep 1
done

echo "---- main.log"
cat "$log" 2>/dev/null || echo "(no main.log)"
echo "----"
[ -n "$id" ] || { echo "FAIL: the overlay window never showed"; cat first-instance.log; exit 1; }
xwininfo -id "$id" | tee overlay-window.txt
grep -q '"restarting":true' "$log" || { echo "FAIL: did not restart under XWayland"; exit 1; }
grep -q '"ozone":"x11"' "$log" || { echo "FAIL: the restarted app isn't on X11"; exit 1; }
grep -q 'overlay shown' "$log" || { echo "FAIL: no 'overlay shown' in main.log"; exit 1; }
grep -q 'Override Redirect State: yes' overlay-window.txt || { echo "FAIL: the overlay is managed by the window manager"; exit 1; }

picker=""
for _ in $(seq 1 30); do
  picker=$(xwininfo -root -tree 2>/dev/null | grep '"RL Journal NewPath maps"' | awk '{print $1}' | head -n 1)
  if [ -n "$picker" ] && xwininfo -id "$picker" | grep -q 'Map State: IsViewable'; then break; fi
  picker=""
  sleep 1
done
[ -n "$picker" ] || { echo "FAIL: the map picker never showed"; cat "$log"; exit 1; }
xwininfo -id "$picker" | tee picker-window.txt
grep -q 'Override Redirect State: yes' picker-window.txt || { echo "FAIL: the map picker is managed by the window manager (it would take the focus)"; exit 1; }
grep -q '"keepGameFocus":true' "$log" || { echo "FAIL: the map picker doesn't keep the game's focus"; exit 1; }
# Esc is grabbed while it's open (the picker has no focus): it closes it.
xdotool key Escape
sleep 2
xwininfo -id "$picker" | grep -q 'Map State: IsViewable' && { echo "FAIL: Esc didn't close the map picker"; exit 1; }
grep -q 'map picker closed' "$log" || { echo "FAIL: no 'map picker closed' in main.log"; exit 1; }

# Pause while out of the game. There's no window manager here, so the active window is set by hand.
xmessage -name rocketleague.exe -timeout 60 "Rocket League stand-in" &
rl=""
for _ in $(seq 1 20); do
  rl=$(xwininfo -root -tree 2>/dev/null | grep '("rocketleague.exe"' | awk '{print $1}' | head -n 1)
  [ -n "$rl" ] && break
  sleep 0.5
done
[ -n "$rl" ] || { echo "FAIL: no stand-in game window"; exit 1; }
active() { xprop -root -f _NET_ACTIVE_WINDOW 32c -set _NET_ACTIVE_WINDOW "$1"; }
active "$((rl))"
sleep 1.5
active 0
sleep 3.5
grep 'game focus\|timer paused\|timer resumed' "$log" || true
grep -q '"available":true' "$log" || { echo "FAIL: the app can't see which window is active"; exit 1; }
grep -q 'timer paused {"source":"away"}' "$log" || { echo "FAIL: the timer didn't pause when the game stopped being the active window"; exit 1; }
active "$((rl))"
sleep 1.5
grep -q 'timer resumed {"source":"away"}' "$log" || { echo "FAIL: the timer didn't go on when the game was back"; exit 1; }
echo OVERLAY_CHECK_OK
