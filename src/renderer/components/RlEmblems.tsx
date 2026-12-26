// 1.40 (owner's wish): emblems for the Rocket League style of the ranks (Wood, Bronze … Supersonic Legend).
// 1.41 (owner's wish): closer to the game's: glowing chrome outlines, one simple shape per rank (ring, hexagon, cut
// triangle, star, gem), then a rhombus crest (Champion) and winged crests (Grand Champion, Supersonic Legend). Drawn by
// us in that style, not the game's own picture files. Wood is ours: a frame of nailed planks.
// 1.42 (owner's wish): in the style of the game's III ranks (plates on the frame, three bars inside, full wings); Supersonic
// Legend has only one version.
import type { ReactNode } from 'react';


type Art = (id: string) => ReactNode;

/** A top-to-bottom gradient over the whole picture, from [offset, colour] stops. */
const metal = (id: string, list: [number, string][]) => (
  <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="60">
    {list.map((s, i) => (
      <stop key={i} offset={s[0]} stopColor={s[1]} />
    ))}
  </linearGradient>
);

/** The glow round a drawing: tight and strong, then wide and soft. */
const glow = (id: string, color: string) => (
  <filter id={id} x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="0" stdDeviation="0.9" floodColor={color} floodOpacity="0.9" />
    <feDropShadow dx="0" dy="0" stdDeviation="2.4" floodColor={color} floodOpacity="0.55" />
  </filter>
);

/** An outlined shape in chrome with armour `plates` on its frame and a `mark` inside it that never leaves the shape. */
function outline(shape: string, plates: string, light: string, stops: [number, string][], halo: string, mark: string): Art {
  return (id) => (
    <>
      <defs>
        {metal(`${id}m`, stops)}
        {glow(`${id}g`, halo)}
        <clipPath id={`${id}c`}>
          <path d={shape} />
        </clipPath>
      </defs>
      <g filter={`url(#${id}g)`}>
        <path d={shape} fill={halo} fillOpacity="0.1" />
        <g clipPath={`url(#${id}c)`} fill={`url(#${id}m)`} stroke={light} strokeWidth="0.6" strokeLinejoin="round">
          <path d={mark} />
        </g>
        <path d={shape} fill="none" stroke={light} strokeWidth="5.2" strokeLinejoin="miter" />
        <path d={plates} fill={light} stroke={light} strokeWidth="1" strokeLinejoin="miter" />
        <path d={shape} fill="none" stroke={`url(#${id}m)`} strokeWidth="4.2" strokeLinejoin="miter" />
        <path d={plates} fill={`url(#${id}m)`} />
      </g>
    </>
  );
}

const RING = 'M32 9 A23 23 0 1 1 31.99 9 Z';
const HEXAGON = 'M20 11.5 H44 L57 32 L44 52.5 H20 L7 32 Z';
const TRIANGLE = 'M27 9.5 H37 L56.5 42 L49 53.5 H15 L7.5 42 Z';
const STAR = 'M29.6 7.5 H34.4 L39.6 23.4 H56.4 L57.6 27.6 L44.4 37.4 L49.6 52.8 L45.8 55.6 L32 45.8 L18.2 55.6 L14.4 52.8 L19.6 37.4 L6.4 27.6 L7.6 23.4 H24.4 Z';
const GEM = 'M18.5 11.5 H45.5 L56.5 26 L32 55.5 L7.5 26 Z';

/** A piece of a ring round (32, 32), between radius `r0` and `r1`, from `a0` to `a1` degrees (0 = right, 90 = down). */
function arc(r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => `${(32 + r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(32 + r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  return `M${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)} Z `;
}

const RING_PLATES = arc(20.9, 27.6, -128, -52) + arc(20.9, 26.8, 62, 118) + arc(20.9, 26.8, -14, 22) + arc(20.9, 26.8, 158, 194);
const HEXAGON_PLATES =
  'M17.6 7 H46.4 L51.4 15 L47.8 17.4 L43.4 13.6 H20.6 L16.2 17.4 L12.6 15 Z M17.6 57 H46.4 L51.4 49 L47.8 46.6 L43.4 50.4 H20.6 L16.2 46.6 L12.6 49 Z M3.4 32 L7.4 25.6 L10.6 30 V34 L7.4 38.4 Z M60.6 32 L56.6 25.6 L53.4 30 V34 L56.6 38.4 Z';
const TRIANGLE_PLATES =
  'M25 5.4 H39 L44.4 15 L40.6 18.4 L35.8 11.6 H28.2 L23.4 18.4 L19.6 15 Z M3.6 42 L9.6 31.6 L14.2 34 L10 41.8 L16.2 51.4 H23 V57.4 H13 Z M60.4 42 L54.4 31.6 L49.8 34 L54 41.8 L47.8 51.4 H41 V57.4 H51 Z';
const STAR_PLATES =
  'M20.6 18.4 H27.6 L25.6 25.4 H17.6 Z M43.4 18.4 H36.4 L38.4 25.4 H46.4 Z M12.4 35.4 L18.4 33.4 L21.6 38.2 L18.4 43.4 L14.4 42 Z M51.6 35.4 L45.6 33.4 L42.4 38.2 L45.6 43.4 L49.6 42 Z';
const GEM_PLATES =
  'M20.4 6.8 H43.6 L46.4 10 V13.6 H17.6 V10 Z M3 26 L9.4 16.8 L13.8 19.6 L10.2 25.8 L16.6 33.6 L13.6 37.8 Z M61 26 L54.6 16.8 L50.2 19.6 L53.8 25.8 L47.4 33.6 L50.4 37.8 Z';

/** The marks: three bars each. */
const FAN = 'M29.7 10 H34.3 L36.8 58 H27.2 Z M22.4 13 L26.6 11.4 L23.4 58 L9.6 54 Z M41.6 13 L37.4 11.4 L40.6 58 L54.4 54 Z';
const HEXAGON_BARS = 'M9 46 L25.6 17.2 L30 20.4 L15 50 Z M21.4 56 L38.6 17.6 L43.2 21 L28 56 Z M34.4 56 L47.6 26.6 L52 30.4 L41 56 Z';
const TRIANGLE_BARS =
  'M20 17.6 L23.8 15.6 L32 24.6 L40.2 15.6 L44 17.6 L32 30.6 Z M14.6 26.6 L18.6 24.8 L32 38.6 L45.4 24.8 L49.4 26.6 L32 44.6 Z M9.6 36.2 L13.4 34.2 L32 50.4 L50.6 34.2 L54.4 36.2 L32 56 Z';
const STAR_BARS = 'M32 13.6 L35.4 52 H28.6 Z M24 22 L28.4 26 L23.4 58 L12 58 Z M40 22 L35.6 26 L40.6 58 L52 58 Z';
const GEM_BARS = 'M12 36 L27.4 16.2 L32 19.4 L17 40 Z M20.4 46 L39.4 18.6 L44 22 L25.4 50 Z M29 56 L47.6 28 L52.6 30 L34.6 57 Z';

/** The left wings: Champion's in one piece, Grand Champion's in separate feathers. */
const CHAMPION_WING = 'M1.6 10.4 C9 15.8 17 18.2 27 18.2 V56 H21.4 L18.8 48.4 L10.8 43 L8 32.6 L2.2 26.8 Z';
const GC_FEATHERS = [
  'M1.4 8.6 C8 14 14 16.4 21.4 17.4 L18.6 22 C12 21 6 18.8 2 15.4 Z',
  'M1.8 19.4 C7 22.8 12 24.2 17.4 24.6 L14.8 29 C10 28.4 6 27 2.8 25 Z',
  'M4.4 29.6 L13.8 31 L14.4 35.4 L8.4 34.8 Z',
  'M8.6 38.2 L15.2 37.6 L18.4 42 L12.6 43 Z',
  'M15.6 46.6 L21.2 44 L25.2 49.6 L16.8 52.4 Z',
  'M21.8 8.4 L27 12.8 L23.4 17 L19 14.4 Z',
];
const SSL_WING = 'M1 9 C7 14.6 13 17.4 21 18.6 L14.8 29.6 L16.4 37 L10.8 35 L8.4 26.4 L1.6 21.6 Z';
const SSL_FIN = 'M9.4 38.4 L13.6 38.2 L15.8 42.4 L8 46.4 Z M16.6 38.6 L20.8 39.8 L23.2 44 L18.8 43.8 Z';

/** Wood, Bronze, Silver, Gold, Platinum, Diamond, Champion, Grand Champion, Supersonic Legend. */
const RL_ART: Art[] = [
  // Wood: four planks and a cross plank, held by nails.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0, '#d9a469'], [0.5, '#9a6433'], [1, '#6e4320']])}
        {glow(`${id}g`, '#7a4a20')}
      </defs>
      <g filter={`url(#${id}g)`} fill={`url(#${id}m)`} stroke="#3d220d" strokeWidth="0.9" strokeLinejoin="round">
        <path d="M12 34 L28.4 12.6 L33.4 16.2 L16.4 39 Z" />
        <path d="M18.4 49 L42.4 15 L47.4 18.6 L24.4 51 Z" />
        <path d="M32 50 L48.4 27.6 L53 31.4 L38.4 52 Z" />
        <path d="M10.5 9 H17.5 V55 H10.5 Z" />
        <path d="M46.5 9 H53.5 V55 H46.5 Z" />
        <path d="M7.5 11.5 L56.5 10.5 V18 L7.5 18.6 Z" />
        <path d="M7.5 45.6 L56.5 46 V53.4 L7.5 52.8 Z" />
      </g>
      <path d="M12.8 20 V44 M15.4 21 V40 M48.8 21 V43 M51.2 20 V38 M20 13.4 H44 M24 16 H40 M20 48.4 H45 M22 50.6 H38 M23.4 45 L43 18.4" fill="none" stroke="#3d220d" strokeOpacity="0.5" strokeWidth="0.7" strokeLinecap="round" />
      <path d="M8.4 12.3 L55.6 11.4 M8.4 46.5 L55.6 46.9" fill="none" stroke="#f3cd9b" strokeOpacity="0.7" strokeWidth="0.7" />
      <path d="M5.8 8.6 H20 L17 14.6 L12.6 20.6 L5.8 22 Z M58.2 8.6 H44 L47 14.6 L51.4 20.6 L58.2 22 Z M5.8 55.4 H20 L17 49.4 L12.6 43.4 L5.8 42 Z M58.2 55.4 H44 L47 49.4 L51.4 43.4 L58.2 42 Z" fill="#8c949e" stroke="#2c2f35" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M6.8 9.6 H18.2 M45.8 9.6 H57.2" stroke="#dfe4ea" strokeOpacity="0.8" strokeWidth="0.7" />
      <g fill="#eef1f4" stroke="#2c2f35" strokeWidth="0.5">
        <circle cx="11" cy="14" r="1.4" />
        <circle cx="53" cy="14" r="1.4" />
        <circle cx="11" cy="50" r="1.4" />
        <circle cx="53" cy="50" r="1.4" />
      </g>
    </>
  ),
  outline(RING, RING_PLATES, '#ffcf9a', [[0, '#ffe0c2'], [0.35, '#c67a35'], [0.52, '#5e2f0a'], [0.66, '#a85c1c'], [1, '#f0a24e']], '#ff8a1e', FAN),
  outline(HEXAGON, HEXAGON_PLATES, '#ffffff', [[0, '#ffffff'], [0.4, '#a9adb3'], [0.55, '#4d5157'], [0.7, '#9da1a7'], [1, '#f1f3f5']], '#c9d3de', HEXAGON_BARS),
  outline(TRIANGLE, TRIANGLE_PLATES, '#fff08a', [[0, '#fffbe0'], [0.3, '#ffd92e'], [0.55, '#8a6200'], [0.75, '#d9a514'], [1, '#ffd93b']], '#ffb400', TRIANGLE_BARS),
  outline(STAR, STAR_PLATES, '#e6ffff', [[0, '#ffffff'], [0.35, '#d5fbff'], [0.52, '#27b4f0'], [0.7, '#7fe6ff'], [1, '#d8fbff']], '#35c9f5', STAR_BARS),
  outline(GEM, GEM_PLATES, '#9fe4ff', [[0, '#ffffff'], [0.25, '#7fe9ff'], [0.5, '#1187ee'], [0.68, '#0a4fc4'], [1, '#8fd0ff']], '#0a62ff', GEM_BARS),
  // Champion: violet wings, a pale rhombus and a white crest with a dark stone.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.15, '#ffffff'], [0.42, '#b98cff'], [0.56, '#4a2596'], [0.66, '#8d5be0'], [0.9, '#efe2ff']])}
        {glow(`${id}g`, '#8a4bff')}
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`}>
          <path d={CHAMPION_WING} fill={`url(#${id}m)`} stroke="#efe2ff" strokeWidth="0.8" strokeLinejoin="round" />
          <path d="M2.2 26.8 L8 32.6 L10.8 43 L18.8 48.4 L18 34 L9 24 Z" fill="#fff" opacity="0.14" />
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M32 3 L47.4 32 L32 61 L16.6 32 Z" fill="#d9c4ff" stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
        <path d="M32 3 L47.4 32 L32 61 Z" fill="#8d5be0" opacity="0.4" />
        <path d="M32 12.6 L38.4 21.6 H44.4 L42 32 L44.4 42.4 H38.4 L32 51.4 L25.6 42.4 H19.6 L22 32 L19.6 21.6 H25.6 Z" fill="#fff" />
        <path d="M32 20.6 L38.6 32 L32 43.4 L25.4 32 Z" fill="#5a2fb5" />
        <path d="M32 25 L36.2 32 L32 39 L27.8 32 Z" fill="#2c1366" />
      </g>
    </>
  ),
  // Grand Champion: wings of separate red feathers, a white band and a cut ruby.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.1, '#ffb3b0'], [0.35, '#ff4a4f'], [0.6, '#ff9a98'], [0.75, '#ffffff']])}
        {glow(`${id}g`, '#ff2a3a')}
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`}>
          {GC_FEATHERS.map((d, i) => (
            <path key={i} d={d} fill={`url(#${id}m)`} stroke="#ffe3e1" strokeWidth="0.9" strokeLinejoin="round" />
          ))}
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M24 21.4 H40 L47.4 32 L40 42.6 H24 L16.6 32 Z" fill="#fff" stroke="#ffb0ae" strokeWidth="0.6" />
        <path d="M16.6 32 H47.4 L40 42.6 H24 Z" fill="#ff8e8c" opacity="0.45" />
        <path d="M32 9.5 L46 32 L32 54.5 L18 32 Z" fill="#ff8f8d" stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M32 15 L42.6 32 L32 49 L21.4 32 Z" fill="#4a0f1c" />
      </g>
      <path d="M32 18.6 L40.4 32 L32 45.4 L23.6 32 Z" fill="#f0123c" />
      <path d="M32 18.6 L23.6 32 H32 Z" fill="#ff8c92" />
      <path d="M32 18.6 L40.4 32 H32 Z" fill="#ff5361" />
      <path d="M32 45.4 L40.4 32 H32 Z" fill="#c4002c" />
      <path className="rk-pulse" d="M32 25 L33.4 30.6 L38 32 L33.4 33.4 L32 39 L30.6 33.4 L26 32 L30.6 30.6 Z" fill="#fff" opacity="0.8" />
    </>
  ),
  // Supersonic Legend: silver wings and fins, a pointed crest and a glowing magenta stone.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.05, '#ffffff'], [0.3, '#f4f6f8'], [0.45, '#b3b8bf'], [0.62, '#ffffff'], [1, '#c4c8ce']])}
        {glow(`${id}g`, '#ffffff')}
        <radialGradient id={`${id}s`} gradientUnits="userSpaceOnUse" cx="32" cy="30" r="10">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.3" stopColor="#ff7df5" />
          <stop offset="0.65" stopColor="#c000c8" />
          <stop offset="1" stopColor="#4a0060" />
        </radialGradient>
        <filter id={`${id}b`} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`} fill={`url(#${id}m)`} stroke="#8f959d" strokeWidth="0.4" strokeLinejoin="round">
          <path d={SSL_WING} />
          <path d={SSL_FIN} />
          <path d="M21 18.6 L14.8 29.6 L12 28 L13.4 17 Z" fill="#9ba1a9" opacity="0.45" stroke="none" />
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M22.6 19.4 H41.4 L48 29.6 L42.4 37.6 L32 53 L21.6 37.6 L16 29.6 Z" fill={`url(#${id}m)`} stroke="#7d838b" strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M22.6 19.4 H41.4 L38.8 23.4 H25.2 Z" fill="#fff" />
        <path d="M16 29.6 L22.6 19.4 L25.2 23.4 L21 29.6 L32 46 V53 Z" fill="#fff" opacity="0.6" />
        <path d="M42.4 37.6 L48 29.6 L43 29.6 L32 46 V53 Z" fill="#858b94" opacity="0.4" />
      </g>
      <path d="M23.4 25 H40.6 L41.6 28.4 L32 43 L22.4 28.4 Z" fill="#1c0626" />
      <path d="M25 26.4 H39 L39.8 28.8 L32 40.4 L24.2 28.8 Z" fill={`url(#${id}s)`} />
      <path className="rk-pulse" d="M32 20 L33.2 28.6 L42 30.4 L33.2 32 L32 42 L30.8 32 L22 30.4 L30.8 28.6 Z" fill="#ff8cf8" filter={`url(#${id}b)`} />
      <path d="M32 22 L32.8 29.4 L40 30.4 L32.8 31.3 L32 39 L31.2 31.3 L24 30.4 L31.2 29.4 Z" fill="#fff" />
    </>
  ),
];

/** The drawing for a level (1 … 10; the first two are both Wood). */
export function rlArt(level: number, id: string) {
  return RL_ART[Math.max(0, level - 2)](id);
}
