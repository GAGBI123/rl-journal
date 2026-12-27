#!/usr/bin/env bash
# CI (in a CachyOS container): run ci-freeplay-check.sh, ci-controller-check.sh and ci-leaderboard-check.sh inside a real KDE Wayland session without a screen (KWin's
# virtual output), with the app and the stand-in game on XWayland: how Rocket League runs through Heroic / Proton.
# Usage: ci-cachyos.sh <AppImage> <folder for screenshots>
set -u
appimage="$(readlink -f "$1")"
mkdir -p "$2"
shots="$(readlink -f "$2")"
here="$(cd "$(dirname "$0")" && pwd)"
chmod +x "$appimage"
export HOME="$(mktemp -d)" XDG_RUNTIME_DIR="$(mktemp -d)"
chmod 700 "$XDG_RUNTIME_DIR"
mkdir -p "$HOME/.config"
# The check's own tools move the focus and press keys, without a person to allow it.
printf '[Windows]\nFocusStealingPreventionLevel=0\n\n[Xwayland]\nXwaylandEisNoPrompt=true\n' > "$HOME/.config/kwinrc"
[ -d "$here/../node_modules/ws" ] || (cd "$here/.." && npm install --no-save --no-package-lock --ignore-scripts ws esbuild > /dev/null 2>&1)
kwin="$(command -v kwin_wayland)"
setcap -r "$kwin" 2>/dev/null || true

cat > "$HOME/session.sh" <<SESSION
#!/usr/bin/env bash
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=KDE APPIMAGE_EXTRACT_AND_RUN=1
export SHOT="spectacle -b -n -f -o"
echo "session: WAYLAND_DISPLAY=\$WAYLAND_DISPLAY DISPLAY=\$DISPLAY"
for _ in \$(seq 1 20); do xwininfo -root > /dev/null 2>&1 && break; sleep 0.5; done
timeout 240 bash "$here/ci-freeplay-check.sh" "$appimage" "$shots" > "$HOME/check.log" 2>&1
pkill -x rl-journal; pkill xterm; pkill -f RocketLeague.exe; sleep 2
timeout 150 bash "$here/ci-controller-check.sh" "$appimage" "$shots" > "$HOME/controller.log" 2>&1
pkill -x rl-journal; pkill xterm; pkill -f RocketLeague.exe; sleep 2
timeout 120 bash "$here/ci-leaderboard-check.sh" "$appimage" "$shots" > "$HOME/leaderboard.log" 2>&1
SESSION
chmod +x "$HOME/session.sh"
export KWIN_SCREENSHOT_NO_PERMISSION_CHECKS=1 LIBGL_ALWAYS_SOFTWARE=1
timeout 560 dbus-run-session -- "$kwin" --virtual --width 1600 --height 900 --xwayland --no-lockscreen --exit-with-session "$HOME/session.sh" > "$HOME/kwin.log" 2>&1
echo "kwin exited with $?"
tail -30 "$HOME/kwin.log"
echo "================"
cat "$HOME/check.log"
echo "================ Controller"
cat "$HOME/controller.log"
echo "================ Leaderboard"
cat "$HOME/leaderboard.log"
grep -q FREEPLAY_CHECK_OK "$HOME/check.log" && grep -q CONTROLLER_CHECK_OK "$HOME/controller.log" && grep -q LEADERBOARD_CHECK_OK "$HOME/leaderboard.log"
