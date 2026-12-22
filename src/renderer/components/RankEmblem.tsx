// 1.17: an emblem for each rank. Drawn as SVG so they look sharp at any size. They get fancier as
// you climb: hexagons → shields → flames and blades → a possessed figure → wings → a crown in the sun.
import { useId, type ReactNode } from 'react';
import { rankDef } from '../lib/ranks';

type Colors = [string, string, string];
type Art = (id: string, c: Colors) => ReactNode;

const HEX = 'M32 4 L56 17.5 V46.5 L32 60 L8 46.5 V17.5 Z';
const HEX_IN = 'M32 10 L50.5 20.5 V43.5 L32 54 L13.5 43.5 V20.5 Z';
const HEX_GLOSS = 'M32 6.3 L54 18.7 V27 C40 23 24 23 10 27 V18.7 Z';
const SHIELD = 'M32 4 L54 11 V30 C54 44.5 44.5 54.5 32 60 C19.5 54.5 10 44.5 10 30 V11 Z';
const SHIELD_IN = 'M32 9 L49 14.5 V30 C49 41.5 41.5 49.5 32 54.5 C22.5 49.5 15 41.5 15 30 V14.5 Z';
const SHIELD_GLOSS = 'M32 6.2 L52 12.5 V24 C40 20 24 20 12 24 V12.5 Z';

/** A round medal with a jagged rim of `points` points. */
function rosette(points: number, outer: number, inner: number) {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${(32 + r * Math.cos(a)).toFixed(2)} ${(32 + r * Math.sin(a)).toFixed(2)} `;
  }
  return d + 'Z';
}
const ROSETTE = rosette(16, 30, 26.5);

/** A four-pointed sparkle. */
function sparkle(x: number, y: number, r: number) {
  const k = r * 0.28;
  return `M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k} Z`;
}

const grad = (id: string, from: string, to: string) => (
  <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stopColor={from} />
    <stop offset="1" stopColor={to} />
  </linearGradient>
);

const ART: Art[] = [
  // 1 · Not Invested: a dull hexagon with a flat line.
  (id, c) => (
    <>
      <path d={HEX} fill={`url(#${id}f)`} stroke={c[2]} strokeOpacity="0.35" strokeWidth="2" />
      <path d={HEX_IN} fill="none" stroke="#fff" strokeOpacity="0.1" strokeWidth="1.5" />
      <path d={HEX_GLOSS} fill="#fff" opacity="0.07" />
      <path d="M17 33 H47" stroke={c[2]} strokeWidth="3.5" strokeLinecap="round" opacity="0.75" />
    </>
  ),
  // 2 · Casual: a copper hexagon, and the line starts to beat.
  (id, c) => (
    <>
      <path d={HEX} fill={`url(#${id}f)`} stroke={c[2]} strokeWidth="2" />
      <path d={HEX_IN} fill="none" stroke={c[2]} strokeOpacity="0.35" strokeWidth="1.5" />
      <path d={HEX_GLOSS} fill="#fff" opacity="0.12" />
      <path d="M15 34 H23.5 L27.5 25 L32.5 42 L36.5 29.5 L39.5 34 H49" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // 3 · Rookie Trainer: a silver shield with a training cone.
  (id) => (
    <>
      <defs>{grad(`${id}cone`, '#ffa260', '#e2561b')}</defs>
      <path d={SHIELD} fill={`url(#${id}f)`} stroke="#fff" strokeOpacity="0.75" strokeWidth="2" />
      <path d={SHIELD_IN} fill="none" stroke="#3b4252" strokeOpacity="0.3" strokeWidth="1.5" />
      <path d={SHIELD_GLOSS} fill="#fff" opacity="0.2" />
      <path d="M32 15 L42 44 H22 Z" fill={`url(#${id}cone)`} />
      <path d="M28.21 26 H35.79 L37.17 30 H26.83 Z M25.45 34 H38.55 L39.93 38 H24.07 Z" fill="#fff" />
      <rect x="18.5" y="43.5" width="27" height="5" rx="2" fill="#c7471a" />
    </>
  ),
  // 4 · Enthusiast (1.18): a blue medal with a rocket taking off.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}fire`, '#fff3b0', '#ff7a2e')}
        {grad(`${id}body`, '#ffffff', '#d6ebf8')}
      </defs>
      <path d={ROSETTE} fill={`url(#${id}f)`} stroke={c[2]} strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="22" fill={c[1]} opacity="0.3" />
      <circle cx="32" cy="32" r="22" fill="none" stroke={c[2]} strokeOpacity="0.5" strokeWidth="1.4" />
      <path d="M10.8 26 A22 22 0 0 1 53.2 26 C42 21.5 22 21.5 10.8 26 Z" fill="#fff" opacity="0.14" />
      <path d={sparkle(18.5, 19.5, 2.6)} fill="#fff" opacity="0.9" />
      <path d={sparkle(46.5, 45, 2)} fill="#fff" opacity="0.75" />
      <circle cx="44" cy="17" r="1" fill="#fff" opacity="0.7" />
      <circle cx="16" cy="40" r="0.9" fill="#fff" opacity="0.6" />
      <g transform="rotate(40 32 32) translate(32 32) scale(0.8) translate(-32 -33)">
        <path d="M26.5 45 C27 50 29.5 53.5 32 58.5 C34.5 53.5 37 50 37.5 45 Z" fill={`url(#${id}fire)`} />
        <path d="M29 45 C29.5 48.5 30.8 50.5 32 53.5 C33.2 50.5 34.5 48.5 35 45 Z" fill="#fffbe6" />
        <path d="M24.5 31 L16.5 41 L17 47.5 L24.5 42.5 Z M39.5 31 L47.5 41 L47 47.5 L39.5 42.5 Z" fill="#ff6b4a" stroke="#b8381f" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M32 8.5 C38.8 14.2 40.6 23 40.6 31 V44.5 H23.4 V31 C23.4 23 25.2 14.2 32 8.5 Z" fill={`url(#${id}body)`} stroke={c[1]} strokeOpacity="0.45" strokeWidth="1" />
        <path d="M32 8.5 C35.6 11.5 37.7 15.2 38.9 19.5 H25.1 C26.3 15.2 28.4 11.5 32 8.5 Z" fill="#ff6b4a" />
        <circle cx="32" cy="27.5" r="4.8" fill="#9be7ff" stroke="#0a3f66" strokeWidth="1.8" />
        <circle cx="30.5" cy="26" r="1.3" fill="#fff" opacity="0.85" />
        <rect x="26.5" y="44.2" width="11" height="2.8" rx="0.8" fill="#55625b" />
      </g>
    </>
  ),
  // 5 · Passionate: a burning shield with flames licking out the top.
  (id, c) => (
    <>
      <defs>{grad(`${id}fire`, '#ffe08a', c[0])}</defs>
      <path
        d="M14 24 C7 21 5 14 7 7 C9 11 11 12 13 12 C12 8 14 4 18 1 C18 6 20 8 23 9 Z M50 24 C57 21 59 14 57 7 C55 11 53 12 51 12 C52 8 50 4 46 1 C46 6 44 8 41 9 Z"
        fill={`url(#${id}fire)`}
      />
      <path d={SHIELD} fill={`url(#${id}f)`} stroke="#ffd27a" strokeWidth="2" />
      <path d={SHIELD_IN} fill="none" stroke="#ffd27a" strokeOpacity="0.4" strokeWidth="1.5" />
      <path d={SHIELD_GLOSS} fill="#fff" opacity="0.14" />
      <path
        d="M32 15 C34 22.5 42.5 25.5 42.5 36 C42.5 43.5 37.8 48.5 32 48.5 C26.2 48.5 21.5 43.5 21.5 36 C21.5 30.5 24.5 27.5 26.8 24.8 C27.3 28.8 28.8 30.8 30.4 31.4 C29.8 26 30.3 20.3 32 15 Z"
        fill="#ffd166"
      />
      <path
        d="M32 29.5 C33.6 33.8 37.2 35.8 37.2 40.5 C37.2 43.6 34.9 45.8 32 45.8 C29.1 45.8 26.8 43.6 26.8 40.5 C26.8 37.4 29.4 35.4 30.4 33.3 C30.9 34.8 31.5 35.6 32.3 35.9 C31.8 33.9 31.6 31.6 32 29.5 Z"
        fill={c[2]}
      />
    </>
  ),
  // 6 · Grinder: a steel-blue shield with a gear, blades and rivets.
  (id, c) => (
    <>
      <path d="M12 16 L2 22 L10 26 L3 32 L12 35 Z M52 16 L62 22 L54 26 L61 32 L52 35 Z" fill={c[1]} stroke={c[0]} strokeWidth="1.2" strokeLinejoin="round" />
      <path d={SHIELD} fill={`url(#${id}f)`} stroke={c[2]} strokeWidth="2" />
      <path d={SHIELD_IN} fill="none" stroke={c[2]} strokeOpacity="0.35" strokeWidth="1.5" />
      <path d={SHIELD_GLOSS} fill="#fff" opacity="0.14" />
      <circle cx="17.5" cy="17.5" r="1.5" fill={c[2]} />
      <circle cx="46.5" cy="17.5" r="1.5" fill={c[2]} />
      <circle cx="32" cy="33" r="12" fill="none" stroke="#fff" strokeWidth="5.5" strokeDasharray="4.4 3.14" />
      <circle cx="32" cy="33" r="10" fill="#fff" />
      <circle cx="32" cy="33" r="4.2" fill={c[1]} />
    </>
  ),
  // 7 · Possessed (1.18.1): a dark spiky-haired figure lit from behind, glowing eyes with light running
  // down from them, black flames rising around it, in a red glow.
  (id, c) => (
    <>
      <defs>
        <radialGradient id={`${id}light`} cx="0.5" cy="0.5" r="0.62">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#ffe3e5" />
          <stop offset="0.56" stopColor="#ff6b74" />
          <stop offset="0.72" stopColor={c[0]} />
          <stop offset="0.9" stopColor="#4a000c" />
          <stop offset="1" stopColor="#0a0004" />
        </radialGradient>
        <linearGradient id={`${id}tear`} x1="0" y1="34" x2="0" y2="45" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}disc`}>
          <circle cx="32" cy="32" r="29" />
        </clipPath>
        <filter id={`${id}glow`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id={`${id}soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="0.6" />
        </filter>
      </defs>
      <circle className="rk-pulse" cx="32" cy="32" r="31" fill={c[0]} opacity="0.5" filter={`url(#${id}glow)`} />
      <g clipPath={`url(#${id}disc)`}>
        <rect x="0" y="0" width="64" height="64" fill={`url(#${id}light)`} />
        <g fill="#050507" filter={`url(#${id}soft)`}>
          <path d="M0 64 C2 54 9 50 7 40 C5.5 33 10 27 9 18 C13 24 15 30 14 37 C13.5 43 17 46 19 52 C20 57 18 61 19 64 Z" />
          <path d="M12 64 C13 56 17 52 15.5 45 C14.5 39 17 34 16.5 26 C20 31 21 37 20 43 C19.5 48 22 52 22 58 Z" opacity="0.9" />
          <path d="M4 30 C2 25 5 21 4 16 C7 19 8 23 7 28 Z" opacity="0.85" />
          <path d="M64 64 C62 54 55 50 57 40 C58.5 33 54 26 55 12 C51 20 49 28 50 36 C50.5 43 47 46 45 52 C44 57 46 61 45 64 Z" />
          <path d="M52 64 C51 56 47 52 48.5 45 C49.5 39 47 33 47.5 22 C44 28 43 35 44 42 C44.5 48 42 52 42 58 Z" opacity="0.9" />
          <path d="M60 28 C62 23 59 19 60 14 C57 17 56 21 57 26 Z" opacity="0.85" />
          <path d="M23 36 C22 33 21.5 30 21 28 L16.5 27.5 L20.5 25 L15 21.5 L21 21.5 L17.5 15.5 L23.5 18.5 L22.5 11.5 L27 16 L28.5 8.5 L31 14.5 L33.5 7 L35 14 L39 9.5 L38.8 16.5 L44 13 L42.5 19.5 L48 18.5 L43.8 23 L48.5 25.5 L43.2 27.5 C42.6 30 42 33 41 36 C39.5 40.5 36.5 43.5 34.5 44.5 L35 48.5 C42 49.5 50 52.5 55 57 L58 66 H6 L9 57 C14 52.5 22 49.5 29 48.5 L29.5 44.5 C27.5 43.5 24.5 40.5 23 36 Z" />
        </g>
        <path d="M28 34.6 L27.6 43.5 M36 34.6 L36.4 43.5" stroke={`url(#${id}tear)`} strokeWidth="0.9" strokeLinecap="round" />
        <g filter={`url(#${id}glow)`}>
          <circle cx="28" cy="33.3" r="3" fill={c[0]} />
          <circle cx="36" cy="33.3" r="3" fill={c[0]} />
          <circle cx="28" cy="33.3" r="1.7" fill="#fff" />
          <circle cx="36" cy="33.3" r="1.7" fill="#fff" />
        </g>
        <path d="M25.6 32.4 L30.4 33.3 L29.8 34.3 L26.2 33.7 Z M38.4 32.4 L33.6 33.3 L34.2 34.3 L37.8 33.7 Z" fill="#fff" />
        <circle cx="14" cy="12" r="0.8" fill="#fff" opacity="0.8" />
        <circle cx="50" cy="9.5" r="0.7" fill="#fff" opacity="0.7" />
        <circle cx="10.5" cy="38" r="0.6" fill={c[2]} />
        <circle cx="54" cy="40" r="0.7" fill={c[2]} />
      </g>
      <circle cx="32" cy="32" r="29.5" fill="none" stroke={c[0]} strokeWidth="1.6" />
      <circle cx="32" cy="32" r="31.4" fill="none" stroke={c[0]} strokeWidth="0.6" opacity="0.5" />
    </>
  ),
  // 8 · Ascended: a golden shield with wings and a halo.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}wing`, '#ffffff', '#ffd76a')}
        <filter id={`${id}blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      <g fill={`url(#${id}wing)`} stroke={c[1]} strokeOpacity="0.55" strokeWidth="0.9" strokeLinejoin="round">
        <path d="M22 26 C14 20 7 19 2 14 C3 24 9 30 17 33 Z" />
        <path d="M21 33 C13 31 7 31 3 28 C5 36 11 40 19 40 Z" />
        <path d="M21 40 C15 40 10 41 6 40 C9 46 15 48 22 46 Z" />
        <path d="M42 26 C50 20 57 19 62 14 C61 24 55 30 47 33 Z" />
        <path d="M43 33 C51 31 57 31 61 28 C59 36 53 40 45 40 Z" />
        <path d="M43 40 C49 40 54 41 58 40 C55 46 49 48 42 46 Z" />
      </g>
      <ellipse className="rk-pulse" cx="32" cy="5.6" rx="10" ry="2.8" fill="none" stroke="#fff6c8" strokeWidth="3" filter={`url(#${id}blur)`} />
      <ellipse cx="32" cy="5.6" rx="10" ry="2.8" fill="none" stroke="#fff3b8" strokeWidth="1.8" />
      <path d="M32 10 L47 15 V31 C47 41.5 40.5 49.5 32 54.5 C23.5 49.5 17 41.5 17 31 V15 Z" fill={`url(#${id}f)`} stroke="#fff" strokeWidth="2" />
      <path d="M32 12 L45 16.4 V22 C37 19.5 27 19.5 19 22 V16.4 Z" fill="#fff" opacity="0.3" />
      <path d="M32 18 L35.5 22.5 L32 27 L28.5 22.5 Z" fill="#fff" stroke="#7a4b00" strokeWidth="1" strokeLinejoin="round" />
      <path d="M25 38 L32 32 L39 38 M25 46 L32 40 L39 46" fill="none" stroke="#7a4b00" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // 9 · Kami!: a crimson shield with a golden shrine gate, a crown and rays of light.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}gold`, '#fff0b0', '#e0a400')}
        <radialGradient id={`${id}glow`}>
          <stop offset="0.35" stopColor={c[2]} stopOpacity="0.55" />
          <stop offset="1" stopColor={c[2]} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="rk-pulse" cx="32" cy="33" r="31" fill={`url(#${id}glow)`} />
      <g className="rk-rays" fill={c[2]}>
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={i % 2 ? 'M32 32 L30.9 6 H33.1 Z' : 'M32 32 L30.3 0.5 H33.7 Z'} opacity={i % 2 ? 0.45 : 0.7} transform={`rotate(${i * 22.5} 32 32)`} />
        ))}
      </g>
      <circle cx="32" cy="33" r="24.5" fill="none" stroke={c[2]} strokeOpacity="0.45" strokeWidth="1" />
      <path d="M32 13 L50 18.5 V33 C50 44.5 42.5 52.5 32 58 C21.5 52.5 14 44.5 14 33 V18.5 Z" fill={`url(#${id}f)`} stroke={c[2]} strokeWidth="2.4" />
      <path d="M32 17.5 L46 22 V33 C46 42 40 48.5 32 53 C24 48.5 18 42 18 33 V22 Z" fill="none" stroke={c[2]} strokeOpacity="0.4" strokeWidth="1" />
      <g fill={`url(#${id}gold)`}>
        <path d="M19 25.5 C25 27 39 27 45 25.5 L46.5 22 C39 24 25 24 17.5 22 Z" />
        <rect x="21" y="27" width="22" height="2" />
        <rect x="20" y="32" width="24" height="2.6" rx="0.5" />
        <rect x="23" y="27" width="3.4" height="21" />
        <rect x="37.6" y="27" width="3.4" height="21" />
        <rect x="30.6" y="29" width="2.8" height="3" />
        <rect x="22" y="47" width="5.4" height="2" rx="0.6" />
        <rect x="36.6" y="47" width="5.4" height="2" rx="0.6" />
      </g>
      <path d="M21.5 16.5 L23 6.5 L28 11.5 L32 4 L36 11.5 L41 6.5 L42.5 16.5 Z" fill={`url(#${id}gold)`} stroke="#7a4b00" strokeOpacity="0.6" strokeWidth="0.8" strokeLinejoin="round" />
      <circle cx="23" cy="6.5" r="1.6" fill="#fff" />
      <circle cx="32" cy="4" r="1.8" fill="#fff" />
      <circle cx="41" cy="6.5" r="1.6" fill="#fff" />
    </>
  ),
];

export function RankEmblem(props: {
  level: number;
  size?: number;
  /** Slow glow / rays on the big emblems (off when the system asks for less motion). */
  animated?: boolean;
  /** Greyed out (a rank not reached yet). */
  dim?: boolean;
  className?: string;
  title?: string;
}) {
  const id = 'rk' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const r = rankDef(props.level);
  const c = r.colors;
  const size = props.size ?? 48;
  const cls = ['rank-emblem', `rk-${r.level}`, props.animated ? 'animated' : '', props.dim ? 'dim' : '', props.className ?? ''].filter(Boolean).join(' ');
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={cls} style={{ ['--rk' as any]: c[0] }} role="img" aria-label={props.title ?? r.name}>
      <title>{props.title ?? r.name}</title>
      <defs>{grad(`${id}f`, c[0], c[1])}</defs>
      {ART[r.level - 1](id, c)}
    </svg>
  );
}
