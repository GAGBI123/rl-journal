// KDE Plasma on Wayland: which window is in front, asked from KWin itself. The X server (gameFocus.ts) only knows
// X11 windows: a game that runs as a native Wayland window (Proton's Wayland mode) or inside gamescope is
// invisible there. KWin runs a few lines of script for us that say "the game", "RL Journal NewPath" or "something else"
// when another window comes to the front; titles of other windows never leave KWin.
import { writeFileSync } from 'node:fs';

/** What KWin's script reported last. */
export interface KWinFront {
  kind: 'game' | 'self' | 'other';
  /** Process of the front window (0 = none), to recognise the game by its program as well. */
  pid: number;
}

export interface KWinWatcher {
  /** Null until KWin has answered, or when it no longer does. */
  read: () => KWinFront | null;
  close: () => void;
}

const PLUGIN = 'rl-journal-focus';
const IFACE = 'com.rljournal.Focus';

/** The script KWin runs. `dest` = our name on the session bus. */
export function kwinScript(dest: string, appPid: number) {
  return `// RL Journal NewPath: tells the training timer whether Rocket League is the window in front (nothing else is sent).
var watched = null;
function kind(w) {
  if (!w) return "other";
  if (w.pid === ${appPid}) return "self";
  var cls = String(w.resourceClass) + " " + String(w.resourceName);
  if (/rocketleague|steam_app_252950/i.test(cls)) return "game";
  if (/steam_app_|steam_proton|\\.exe\\b|\\bwine\\b|gamescope/i.test(cls) && /^\\s*rocket\\s?league\\b/i.test(String(w.caption))) return "game";
  return "other";
}
function report() {
  var w = workspace.activeWindow !== undefined ? workspace.activeWindow : workspace.activeClient;
  callDBus("${dest}", "/", "${IFACE}", "front", kind(w), w ? String(w.pid) : "0");
}
function changed(w) {
  if (watched) try { watched.captionChanged.disconnect(report); } catch (e) {}
  watched = w || null;
  if (watched) try { watched.captionChanged.connect(report); } catch (e) {}
  report();
}
var activated = workspace.windowActivated !== undefined ? workspace.windowActivated : workspace.clientActivated;
activated.connect(changed);
changed(workspace.activeWindow !== undefined ? workspace.activeWindow : workspace.activeClient);
`;
}

/** Plasma on Wayland (on X11 the X server knows every window). */
export function onKWinWayland(env: NodeJS.ProcessEnv) {
  return /\bKDE\b/i.test(env.XDG_CURRENT_DESKTOP ?? '') && (env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY);
}

/** Connects to the session bus and hands KWin the script (written to `scriptFile`). Throws when it can't. */
export function watchKWin(scriptFile: string): KWinWatcher {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi');
  const lib = koffi.load('libdbus-1.so.3');
  const bus_get_private = lib.func('void* dbus_bus_get_private(int type, void* error)');
  const set_exit_on_disconnect = lib.func('void dbus_connection_set_exit_on_disconnect(void* c, uint32 exit)');
  const get_unique_name = lib.func('const char* dbus_bus_get_unique_name(void* c)');
  const is_connected = lib.func('uint32 dbus_connection_get_is_connected(void* c)');
  const close = lib.func('void dbus_connection_close(void* c)');
  const connection_unref = lib.func('void dbus_connection_unref(void* c)');
  const flush = lib.func('void dbus_connection_flush(void* c)');
  const read_write = lib.func('uint32 dbus_connection_read_write(void* c, int timeout)');
  const pop_message = lib.func('void* dbus_connection_pop_message(void* c)');
  const send = lib.func('uint32 dbus_connection_send(void* c, void* m, void* serial)');
  const call_and_block = lib.func('void* dbus_connection_send_with_reply_and_block(void* c, void* m, int timeout, void* error)');
  const new_method_call = lib.func('void* dbus_message_new_method_call(const char* dest, const char* path, const char* iface, const char* method)');
  const new_method_return = lib.func('void* dbus_message_new_method_return(void* m)');
  const is_method_call = lib.func('uint32 dbus_message_is_method_call(void* m, const char* iface, const char* method)');
  const message_unref = lib.func('void dbus_message_unref(void* m)');
  const iter_init_append = lib.func('void dbus_message_iter_init_append(void* m, void* iter)');
  const append_string = lib.func('dbus_message_iter_append_basic', 'uint32', ['void*', 'int', 'const char**']);
  const iter_init = lib.func('uint32 dbus_message_iter_init(void* m, void* iter)');
  const iter_arg_type = lib.func('int dbus_message_iter_get_arg_type(void* iter)');
  const iter_next = lib.func('uint32 dbus_message_iter_next(void* iter)');
  const get_string = lib.func('dbus_message_iter_get_basic', 'void', ['void*', koffi.out(koffi.pointer('const char*'))]);
  const get_int = lib.func('dbus_message_iter_get_basic', 'void', ['void*', koffi.out(koffi.pointer('int32'))]);
  const STRING = 115; // 's'
  const INT32 = 105; // 'i'

  const conn = bus_get_private(0, null); // the session bus
  if (!conn) throw new Error('no session bus');
  set_exit_on_disconnect(conn, 0);

  // (A DBusMessageIter is 72 bytes on 64-bit.)
  const args = (msg: unknown): (string | number)[] => {
    const it = Buffer.alloc(128);
    const out: (string | number)[] = [];
    if (!iter_init(msg, it)) return out;
    do {
      const type = iter_arg_type(it);
      if (type === STRING) {
        const v = [null as string | null];
        get_string(it, v);
        out.push(v[0] ?? '');
      } else if (type === INT32) {
        const v = [0];
        get_int(it, v);
        out.push(v[0]);
      }
    } while (iter_next(it));
    return out;
  };
  /** Call KWin; null = no answer or an error. */
  const call = (path: string, iface: string, method: string, ...strings: string[]) => {
    const msg = new_method_call('org.kde.KWin', path, iface, method);
    if (!msg) return null;
    if (strings.length) {
      const it = Buffer.alloc(128);
      iter_init_append(msg, it);
      for (const s of strings) append_string(it, STRING, [s]);
    }
    const reply = call_and_block(conn, msg, 1500, null);
    message_unref(msg);
    if (!reply) return null;
    const out = args(reply);
    message_unref(reply);
    return out;
  };
  const SCRIPTING = 'org.kde.kwin.Scripting';
  const unload = () => call('/Scripting', SCRIPTING, 'unloadScript', PLUGIN);
  const end = () => {
    close(conn);
    connection_unref(conn);
  };

  try {
    writeFileSync(scriptFile, kwinScript(get_unique_name(conn), process.pid), 'utf8');
    unload(); // left by a run that crashed
    const id = Number(call('/Scripting', SCRIPTING, 'loadScript', scriptFile, PLUGIN)?.[0] ?? -1);
    if (!(id >= 0)) throw new Error('KWin did not take the script');
    // Plasma 6, then Plasma 5's path.
    if (!call(`/Scripting/Script${id}`, 'org.kde.kwin.Script', 'run') && !call(`/${id}`, 'org.kde.kwin.Script', 'run')) throw new Error('KWin did not run the script');
  } catch (err) {
    end();
    throw err;
  }

  let front: KWinFront | null = null;
  let closed = false;
  const read = (wait = 0) => {
    if (closed || !is_connected(conn)) return null;
    read_write(conn, wait);
    for (let msg = pop_message(conn); msg; msg = pop_message(conn)) {
      if (is_method_call(msg, IFACE, 'front')) {
        const [kind, pid] = args(msg);
        if (kind === 'game' || kind === 'self' || kind === 'other') front = { kind, pid: Number(pid) || 0 };
        const reply = new_method_return(msg);
        if (reply) {
          send(conn, reply, null);
          message_unref(reply);
        }
      }
      message_unref(msg);
    }
    flush(conn);
    return front;
  };
  // The script reports what's in front as soon as it runs.
  for (let i = 0; i < 6 && !read(50); i++);
  return {
    read: () => read(),
    close: () => {
      if (closed) return;
      closed = true;
      if (is_connected(conn)) unload();
      end();
    },
  };
}
