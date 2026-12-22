// 1.17: an emblem for each rank. Drawn as SVG so they look sharp at any size. They get fancier as
// you climb: hexagons → shields → flames and blades → a possessed figure → winged globe → winged sword.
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

/** A star with `points` points around (x, y): also the jagged rim of a round medal. */
function star(x: number, y: number, outer: number, inner: number, points = 5) {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${(x + r * Math.cos(a)).toFixed(2)} ${(y + r * Math.sin(a)).toFixed(2)} `;
  }
  return d + 'Z';
}
const ROSETTE = star(32, 32, 30, 26.5, 16);

/**
 * One feather: a long leaf from (x, y) pointing `deg` degrees (0 = right, 180 = left, 270 = up). With
 * `bend` the tip curls round (clockwise) by that share of its length.
 */
function feather(x: number, y: number, deg: number, len: number, w: number, bend = 0) {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const p = (u: number, v: number) => `${(x + u * cos - v * sin).toFixed(2)} ${(y + u * sin + v * cos).toFixed(2)}`;
  const b = bend * len;
  return `M${p(0, -w * 0.3)} C${p(len * 0.35, -w * 0.62 + b * 0.12)} ${p(len * 0.78, -w * 0.52 + b * 0.6)} ${p(len, b)} C${p(len * 0.84, w * 0.4 + b * 0.55)} ${p(len * 0.35, w * 0.6 + b * 0.1)} ${p(0, w * 0.3)} Z`;
}

/**
 * 1.19.2 (Ascended): a tall left wing that hugs the middle, like a laurel. Feathers are rooted along a
 * curve from the bottom (`from`) to the top (`to`) and turn from `degFrom` to `degTo`; the top one is
 * drawn first so each feather overlaps the one above it.
 */
function tallWing(from: [number, number], ctrl: [number, number], to: [number, number], degFrom: number, degTo: number, lens: number[], w: number, bend: number) {
  const n = lens.length;
  return lens
    .map((len, i) => {
      const t = n > 1 ? i / (n - 1) : 0;
      const q = (k: 0 | 1) => (1 - t) ** 2 * from[k] + 2 * t * (1 - t) * ctrl[k] + t * t * to[k];
      return feather(q(0), q(1), degFrom + (degTo - degFrom) * t, len, w, bend);
    })
    .reverse();
}
const ASC_WING_BACK = tallWing([22.5, 49], [15, 36], [21.5, 21], 160, 245, [8, 10, 11, 12, 12, 11.5, 10.5, 9], 4.6, 0.12);
const ASC_WING_FRONT = tallWing([24, 47], [19.5, 35], [23.5, 24], 168, 240, [6, 7.5, 8.5, 9, 9, 8.5, 7.5], 4, 0.1);

/** 1.19.2 (Kami!): pointed petals swirling out of (x, y), `count` of them, starting at `start` degrees. */
function petals(x: number, y: number, count: number, start: number, len: number, w: number, twist: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = ((start + (360 / count) * i - 90) * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const p = (u: number, v: number) => `${(x + u * cos - v * sin).toFixed(2)} ${(y + u * sin + v * cos).toFixed(2)}`;
    const tw = twist * len;
    d += `M${p(0, 0)} C${p(len * 0.3, -w)} ${p(len * 0.75, -w * 0.6 + tw * 0.5)} ${p(len, tw)} C${p(len * 0.75, w * 0.6 + tw * 0.5)} ${p(len * 0.3, w)} ${p(0, 0)} Z `;
  }
  return d;
}
const KAMI_PETALS_BACK = petals(32, 35.5, 8, 0, 9.6, 2.7, 0.14);
const KAMI_PETALS_FRONT = petals(32, 35.5, 8, 22.5, 6.4, 2.2, 0.14);

/** A left wing: a fan of feathers from one point, each [direction, length, width]. */
function wing(x: number, y: number, list: [number, number, number][]) {
  return list.map(([deg, len, w]) => feather(x, y, deg, len, w));
}
// 1.19: Kami!'s wings: the long feathers at the back and the short ones in front.
const WING_BACK = wing(25, 34, [
  [236, 21, 5.6],
  [224, 23.5, 6],
  [212, 24, 6.2],
  [200, 23, 6.2],
  [188, 21.5, 6],
  [176, 19, 5.8],
  [164, 16, 5.4],
  [152, 13, 5],
]);
const WING_FRONT = wing(25.5, 35, [
  [226, 11, 4.4],
  [208, 12, 4.8],
  [190, 11.5, 4.8],
  [174, 10, 4.6],
  [158, 8, 4.2],
]);

/** Thin rays out from the middle, one every 360 / count degrees starting at `start`. */
function rays(count: number, start: number, len: number, half: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = ((start + (360 / count) * i) * Math.PI) / 180;
    const p = (u: number, v: number) => `${(32 + v * Math.cos(a) + u * Math.sin(a)).toFixed(2)} ${(32 + v * Math.sin(a) - u * Math.cos(a)).toFixed(2)}`;
    d += `M32 32 L${p(len, -half)} L${p(len, half)} Z `;
  }
  return d;
}
const RAYS_LONG = rays(8, 0, 31.5, 1.7);
const RAYS_SHORT = rays(8, 22.5, 26, 1.1);

// 1.19: Possessed, traced over the owner's picture in a 780 × 780 box (scaled down to fit the emblem).
// Black flames rising and curling on both sides.
const POS_FLAMES =
  'M-40 820 C-20 720 40 680 30 590 C20 510 70 470 56 400 C44 340 84 300 74 230 C68 180 96 140 84 70 C124 120 140 180 126 240 C116 290 150 330 160 390 C170 450 138 490 156 560 C172 620 220 660 226 820 Z ' +
  'M150 620 C136 560 170 520 162 470 C156 430 176 400 206 386 C216 382 224 378 228 370 C236 398 222 416 210 432 C194 454 208 480 202 520 C196 556 168 584 164 620 Z ' +
  'M120 230 C104 180 136 130 120 70 C112 34 128 0 122 -50 C160 -10 176 40 162 90 C150 134 170 180 150 230 Z ' +
  'M870 820 C850 720 790 680 800 590 C810 510 760 470 774 400 C786 340 746 300 756 230 C762 180 734 140 746 70 C706 120 690 180 704 240 C714 290 680 330 670 390 C660 450 692 490 674 560 C658 620 610 660 604 820 Z ' +
  'M680 620 C694 560 660 520 668 470 C674 430 654 400 624 386 C614 382 606 378 602 370 C594 398 608 416 620 432 C636 454 622 480 628 520 C634 556 662 584 666 620 Z ' +
  'M710 230 C726 180 694 130 710 70 C718 34 702 0 708 -50 C670 -10 654 40 668 90 C680 134 660 180 680 230 Z ' +
  'M256 432 C244 420 250 402 266 400 C262 412 270 420 256 432 Z M574 404 C586 392 580 374 564 372 C568 384 560 392 574 404 Z';
// The figure: a big messy mop of hair just above the eyes (tufts leaning right on top, wisps sticking
// out at the sides), a long neck and rough, furry shoulders.
const POS_FIGURE =
  'M80 840 L120 690 C128 640 140 610 160 585 ' +
  'L152 572 L178 566 L174 550 L200 548 L200 532 L226 532 L232 515 L255 517 L266 500 L288 502 L300 486 L322 486 L340 470 ' +
  'C346 440 348 400 346 362 C330 352 304 335 292 312 ' +
  'Q266 312 232 322 Q262 304 282 300 Q246 292 206 290 Q248 282 274 280 Q254 272 236 268 Q256 266 270 262 ' +
  'Q236 256 192 252 Q236 244 266 242 Q240 230 214 226 Q244 220 262 218 Q232 208 200 186 Q236 190 252 188 ' +
  'Q236 172 226 156 Q244 166 256 164 Q236 146 214 120 Q246 134 262 136 Q250 110 244 78 Q264 98 276 104 ' +
  'Q272 84 270 64 Q284 78 292 80 Q290 52 300 18 Q314 44 324 54 ' +
  'C326 30 334 6 358 -10 C350 12 356 28 368 40 C382 20 396 -6 420 -20 C414 4 418 22 428 34 Q440 14 452 2 Q452 20 460 30 ' +
  'C478 18 492 0 512 -6 C504 14 504 30 510 42 C532 30 552 16 572 14 C556 32 548 48 544 62 ' +
  'C566 66 590 60 612 62 C590 78 576 90 570 100 Q590 104 604 114 Q588 120 580 124 ' +
  'C600 126 622 126 640 132 C618 144 600 152 588 158 Q608 168 628 178 Q606 186 590 188 ' +
  'C610 198 632 206 648 216 C624 220 602 220 588 220 Q604 236 624 256 Q600 252 580 248 ' +
  'Q592 270 610 300 Q586 288 568 282 Q568 310 574 340 Q556 322 538 318 ' +
  'C518 334 500 348 490 362 C488 400 490 440 494 470 ' +
  'L512 480 L520 466 L540 480 L552 468 L568 488 L584 482 L598 502 L614 500 L624 520 L642 524 L650 544 L668 550 ' +
  'C690 590 705 640 712 690 L740 840 Z';
/** Cracks of light running down through the eyes. */
const POS_CRACKS =
  'M328 98 C340 130 324 160 338 196 C344 212 346 220 346 226 C346 250 336 268 340 290 C344 312 336 334 342 356 L346 388 M342 356 L330 384 ' +
  'M490 110 C478 140 492 170 478 204 C474 214 471 220 470 226 C470 250 482 268 476 292 C470 316 480 336 474 358 L468 392 M474 358 L488 390';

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
  // 7 · Possessed (1.18.1, figure redrawn in 1.19): a dark figure lit from behind, wild hair blown
  // upward, glowing eyes with cracks of light running through them, black flames rising around it, in
  // a red glow.
  (id, c) => (
    <>
      <defs>
        <radialGradient id={`${id}light`} cx="0.5" cy="0.6" r="0.64">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.34" stopColor="#ffe3e5" />
          <stop offset="0.52" stopColor="#ff6b74" />
          <stop offset="0.68" stopColor={c[0]} />
          <stop offset="0.88" stopColor="#4a000c" />
          <stop offset="1" stopColor="#0a0004" />
        </radialGradient>
        <clipPath id={`${id}disc`}>
          <circle cx="32" cy="32" r="29" />
        </clipPath>
        <filter id={`${id}glow`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id={`${id}soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="0.28" />
        </filter>
      </defs>
      <circle className="rk-pulse" cx="32" cy="32" r="31" fill={c[0]} opacity="0.5" filter={`url(#${id}glow)`} />
      <g clipPath={`url(#${id}disc)`}>
        <rect x="0" y="0" width="64" height="64" fill={`url(#${id}light)`} />
        <g filter={`url(#${id}soft)`}>
          <g transform="translate(32 6) scale(0.08) translate(-415 0)">
            <path d={POS_FLAMES} fill="#050507" />
            <path d={POS_FIGURE} fill="#050507" />
          </g>
        </g>
        <g filter={`url(#${id}glow)`} opacity="0.7">
          <path d={POS_CRACKS} transform="translate(32 6) scale(0.08) translate(-415 0)" fill="none" stroke={c[0]} strokeWidth="12" strokeLinejoin="round" />
        </g>
        <path d={POS_CRACKS} transform="translate(32 6) scale(0.08) translate(-415 0)" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.75" />
        <g filter={`url(#${id}glow)`}>
          <ellipse cx="26.8" cy="24" rx="3.4" ry="2.4" fill={c[0]} />
          <ellipse cx="36.4" cy="24" rx="3.4" ry="2.4" fill={c[0]} />
          <ellipse cx="26.8" cy="24" rx="2.2" ry="1.25" fill="#fff" />
          <ellipse cx="36.4" cy="24" rx="2.2" ry="1.25" fill="#fff" />
        </g>
        <ellipse cx="26.8" cy="24" rx="2.2" ry="1.15" fill="#fff" />
        <ellipse cx="36.4" cy="24" rx="2.2" ry="1.15" fill="#fff" />
        <circle cx="14" cy="13" r="0.8" fill="#fff" opacity="0.8" />
        <circle cx="50" cy="9.5" r="0.7" fill="#fff" opacity="0.7" />
        <circle cx="10.5" cy="40" r="0.6" fill={c[2]} />
        <circle cx="54" cy="42" r="0.7" fill={c[2]} />
      </g>
      <circle cx="32" cy="32" r="29.5" fill="none" stroke={c[0]} strokeWidth="1.6" />
      <circle cx="32" cy="32" r="31.4" fill="none" stroke={c[0]} strokeWidth="0.6" opacity="0.5" />
    </>
  ),
  // 8 · Ascended (1.19): a golden globe with a flame on a dark banner, a blade below, a star on top and
  // big white-gold wings.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}wb`, '#ffffff', '#e8ad32')}
        {grad(`${id}wf`, '#ffffff', '#f5cf72')}
        {grad(`${id}flame`, '#fff8dc', '#efb93c')}
        {grad(`${id}ban`, '#4d3300', '#1a1000')}
        {grad(`${id}blade`, '#ffffff', '#f3cf6b')}
        <radialGradient id={`${id}globe`} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="0.3" stopColor="#ffe27a" />
          <stop offset="0.7" stopColor={c[1]} />
          <stop offset="1" stopColor="#6b3f00" />
        </radialGradient>
        <clipPath id={`${id}ball`}>
          <circle cx="32" cy="32.5" r="9.2" />
        </clipPath>
        <filter id={`${id}blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      <circle className="rk-pulse" cx="32" cy="30" r="20" fill={c[0]} opacity="0.5" filter={`url(#${id}blur)`} />
      <g id={`${id}wing`} stroke={c[1]} strokeOpacity="0.8" strokeWidth="0.6" strokeLinejoin="round">
        {ASC_WING_BACK.map((d, i) => <path key={i} d={d} fill={`url(#${id}wb)`} />)}
        {ASC_WING_FRONT.map((d, i) => <path key={'f' + i} d={d} fill={`url(#${id}wf)`} />)}
      </g>
      <use href={`#${id}wing`} transform="matrix(-1 0 0 1 64 0)" />
      <path d="M20.5 10 H43.5 L41.5 14 V44.5 L32 51 L22.5 44.5 V14 Z" fill={`url(#${id}ban)`} stroke="#ffd76a" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M25 15.5 H39 V43.5 L32 48.3 L25 43.5 Z" fill="none" stroke="#ffd76a" strokeOpacity="0.35" strokeWidth="0.7" />
      <path d="M24 11.6 H40 L32 20.5 Z" fill={`url(#${id}f)`} opacity="0.45" />
      <rect x="19.5" y="8.6" width="25" height="3" rx="1.2" fill={`url(#${id}f)`} stroke="#8a5a00" strokeWidth="0.5" />
      <path d="M29.8 40 H34.2 V54.5 L32 61.5 L29.8 54.5 Z" fill={`url(#${id}blade)`} stroke="#8a5a00" strokeWidth="0.6" strokeLinejoin="round" />
      <path d="M32 46 V58.5" stroke="#fff" strokeWidth="0.6" opacity="0.8" />
      <circle cx="32" cy="32.5" r="9.2" fill={`url(#${id}globe)`} stroke="#7a4b00" strokeWidth="0.8" />
      <g clipPath={`url(#${id}ball)`} fill="#9a5f00" opacity="0.55">
        <path d="M24.5 29.5 C26.5 26.5 30.5 26.4 31.6 28.6 C32.6 30.6 29.8 32.4 30.8 34.6 C31.8 37.6 28.8 39.8 26.8 37.8 C24.8 35.8 23.6 32.6 24.5 29.5 Z" />
        <path d="M34 25.6 C37.2 24.8 40.4 27.6 40.6 31 C38.6 31.2 36.6 30.2 35.4 32 C34.2 30.2 32.8 27.8 34 25.6 Z" />
        <path d="M35.2 34.8 C38.2 33.8 40.6 36 40 38.6 C38.6 40.8 35.4 40.8 34.8 38.2 C34.5 37 34.6 35.8 35.2 34.8 Z" />
      </g>
      <ellipse cx="28.6" cy="28.4" rx="3.6" ry="2.2" fill="#fff" opacity="0.55" transform="rotate(-30 28.6 28.4)" />
      <path d="M29.3 22 H34.7 L33.7 24.2 H30.3 Z" fill={`url(#${id}f)`} stroke="#7a4b00" strokeWidth="0.5" strokeLinejoin="round" />
      <path className="rk-pulse" d="M32 13.5 C35.6 17.5 36 20 34.2 22.4 H29.8 C28 20 28.4 17.5 32 13.5 Z" fill="#fff6c8" filter={`url(#${id}blur)`} />
      <path d="M32 14.5 C35 18 35.4 20.2 33.9 22.2 H30.1 C28.6 20.2 29 18 32 14.5 Z" fill={`url(#${id}flame)`} stroke="#8a5a00" strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M32 17.5 C33.4 19.2 33.5 20.6 32.8 22 H31.2 C30.5 20.6 30.6 19.2 32 17.5 Z" fill="#fff" />
      <circle className="rk-pulse" cx="32" cy="5" r="4.5" fill="#fff6c8" filter={`url(#${id}blur)`} />
      <path d={star(32, 5.2, 3.8, 1.6)} fill={`url(#${id}f)`} stroke="#8a5a00" strokeWidth="0.5" strokeLinejoin="round" />
    </>
  ),
  // 9 · Kami! (1.19, medal redrawn in 1.19.2): a sword through a thick golden medal with glowing pink
  // petals swirling round a bright star, sitting in a gold holder, white-gold wings, a crest of red
  // flames and a red glow.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}gold`, '#fff0b0', '#e0a400')}
        {grad(`${id}wb`, '#ffffff', '#ffe2a8')}
        {grad(`${id}wf`, '#fff6dc', '#ffae6e')}
        {grad(`${id}blade`, '#fff6d0', '#ff9a2e')}
        {grad(`${id}crest`, '#ffcf70', '#b0000f')}
        {grad(`${id}red`, '#ff8a8a', '#c0101e')}
        <radialGradient id={`${id}glow`}>
          <stop offset="0.3" stopColor={c[0]} stopOpacity="0.8" />
          <stop offset="1" stopColor={c[0]} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}core`} cx="32" cy="35.5" r="9.4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff7aa0" />
          <stop offset="0.5" stopColor="#b0124a" />
          <stop offset="1" stopColor="#4a0018" />
        </radialGradient>
        <radialGradient id={`${id}pb`} cx="32" cy="35.5" r="9" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff1f4" />
          <stop offset="0.35" stopColor="#ff8fb0" />
          <stop offset="0.75" stopColor="#e0306a" />
          <stop offset="1" stopColor="#8a0030" />
        </radialGradient>
        <radialGradient id={`${id}pf`} cx="32" cy="35.5" r="6.6" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#ffc2d4" />
          <stop offset="1" stopColor="#ff5c8a" />
        </radialGradient>
        <filter id={`${id}blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
      </defs>
      <circle className="rk-pulse" cx="32" cy="32" r="31" fill={`url(#${id}glow)`} />
      <g className="rk-rays" fill={c[2]}>
        <path d={RAYS_LONG} opacity="0.35" />
        <path d={RAYS_SHORT} opacity="0.22" />
      </g>
      <path
        d="M17 22 C11 17 9.5 10 12 3.5 C14.5 8.5 18 10.5 22.5 11 C22 7 24 3.5 27.5 1.5 C27.5 6 29.5 8.5 32 9.5 C34.5 8.5 36.5 6 36.5 1.5 C40 3.5 42 7 41.5 11 C46 10.5 49.5 8.5 52 3.5 C54.5 10 53 17 47 22 Z"
        fill={c[0]}
        filter={`url(#${id}blur)`}
      />
      <path
        d="M17 22 C11 17 9.5 10 12 3.5 C14.5 8.5 18 10.5 22.5 11 C22 7 24 3.5 27.5 1.5 C27.5 6 29.5 8.5 32 9.5 C34.5 8.5 36.5 6 36.5 1.5 C40 3.5 42 7 41.5 11 C46 10.5 49.5 8.5 52 3.5 C54.5 10 53 17 47 22 Z"
        fill={`url(#${id}crest)`}
        stroke={c[1]}
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <g transform="translate(0 3)">
        <g id={`${id}wing`} stroke={c[1]} strokeOpacity="0.8" strokeWidth="0.7" strokeLinejoin="round">
          {WING_BACK.map((d, i) => <path key={i} d={d} fill={`url(#${id}wb)`} />)}
          {WING_FRONT.map((d, i) => <path key={'f' + i} d={d} fill={`url(#${id}wf)`} />)}
        </g>
        <use href={`#${id}wing`} transform="matrix(-1 0 0 1 64 0)" />
      </g>
      <path d="M29.4 19 H34.6 V51 L32 62.5 L29.4 51 Z" fill="none" stroke={c[0]} strokeWidth="3" filter={`url(#${id}blur)`} />
      <path d="M29.4 19 H34.6 V51 L32 62.5 L29.4 51 Z" fill={`url(#${id}blade)`} stroke="#8a2a00" strokeWidth="0.6" strokeLinejoin="round" />
      <path d="M32 21 V59" stroke="#fff" strokeWidth="0.6" opacity="0.8" />
      <rect x="30.6" y="8.4" width="2.8" height="7.6" rx="0.6" fill={c[1]} stroke="#ffd75e" strokeWidth="0.5" />
      <path d="M30.6 10.4 L33.4 11.4 M30.6 12.6 L33.4 13.6" stroke="#ffd75e" strokeWidth="0.5" />
      <path
        d="M20.5 16.8 C24 14.8 28 15.6 32 15.6 C36 15.6 40 14.8 43.5 16.8 L42.5 19.6 C39 18.4 35.5 19 32 19 C28.5 19 25 18.4 21.5 19.6 Z"
        fill={`url(#${id}gold)`}
        stroke="#7a4b00"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <circle cx="21" cy="18.2" r="1.3" fill={c[0]} stroke="#7a4b00" strokeWidth="0.4" />
      <circle cx="43" cy="18.2" r="1.3" fill={c[0]} stroke="#7a4b00" strokeWidth="0.4" />
      <circle cx="32" cy="6.6" r="2.2" fill={`url(#${id}gold)`} stroke="#7a4b00" strokeWidth="0.5" />
      <circle cx="32" cy="6.6" r="1.1" fill={c[0]} />
      <circle cx="32" cy="35.5" r="12" fill={`url(#${id}gold)`} stroke="#7a4b00" strokeWidth="0.8" />
      <circle cx="32" cy="35.5" r="10.9" fill="none" stroke="#a86f00" strokeOpacity="0.6" strokeWidth="0.5" />
      <path d="M22.6 30 C24 26.6 27 24.4 30 23.9 M41.4 30 C40 26.6 37 24.4 34 23.9" fill="none" stroke="#fff6c8" strokeOpacity="0.7" strokeWidth="0.7" strokeLinecap="round" />
      <circle cx="32" cy="35.5" r="9.4" fill={`url(#${id}core)`} stroke="#7a4b00" strokeWidth="0.6" />
      <path d={KAMI_PETALS_BACK} fill={`url(#${id}pb)`} stroke="#7a0030" strokeOpacity="0.5" strokeWidth="0.3" strokeLinejoin="round" />
      <path d={KAMI_PETALS_FRONT} fill={`url(#${id}pf)`} stroke="#b0124a" strokeOpacity="0.5" strokeWidth="0.3" strokeLinejoin="round" />
      <path d="M30 19.4 H34 L33.2 29 L32 31.6 L30.8 29 Z" fill={`url(#${id}red)`} stroke={c[1]} strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M32 20.2 V29.4" stroke="#ffd0d0" strokeWidth="0.5" opacity="0.8" />
      <circle className="rk-pulse" cx="32" cy="35.5" r="5" fill="#fff6c8" filter={`url(#${id}blur)`} />
      <path d={sparkle(32, 35.5, 6)} fill="#fff3b0" />
      <path d={star(32, 35.5, 3.6, 0.9, 4)} transform="rotate(45 32 35.5)" fill="#fff" opacity="0.9" />
      <circle cx="32" cy="35.5" r="1.3" fill="#fff" />
      <path d="M21.4 40.4 C23.6 47.6 40.4 47.6 42.6 40.4 L43.4 43.2 C40.6 51.4 23.4 51.4 20.6 43.2 Z" fill={`url(#${id}gold)`} stroke="#7a4b00" strokeWidth="0.6" strokeLinejoin="round" />
      <path d="M22.4 43.4 C25.4 48.8 38.6 48.8 41.6 43.4" fill="none" stroke="#7a4b00" strokeOpacity="0.5" strokeWidth="0.5" />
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
