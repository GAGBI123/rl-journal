// 1.17: an emblem for each rank. Drawn as SVG so they look sharp at any size. They get fancier as
// you climb: hexagons → shields → a rocket medal → a compass medal (1.25) → flame wings (1.20) → a horned
// beast (1.20) → a possessed figure → winged globe → winged sword.
import { useId, type ReactNode } from 'react';
import { rankDef } from '../lib/ranks';
import { rankStyle } from '../lib/rankStyle';
import { rlArt } from './RlEmblems';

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

/** 1.47 (Ascended and Kami!, drawn sharper): gradients with any number of colours: down the shape, down the emblem (y1 to y2), or round. */
function boxStops(id: string, colors: string[]) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      {colors.map((c, i) => <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />)}
    </linearGradient>
  );
}
function tallStops(id: string, y1: number, y2: number, colors: string[]) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1={y1} x2="0" y2={y2}>
      {colors.map((c, i) => <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />)}
    </linearGradient>
  );
}
/** `stops`: [place, colour, see-through (1 = solid)]. */
function roundStops(id: string, x: number, y: number, r: number, stops: (number | string)[][]) {
  return (
    <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={x} cy={y} r={r}>
      {stops.map((s, i) => <stop key={i} offset={s[0]} stopColor={String(s[1])} stopOpacity={s[2] ?? 1} />)}
    </radialGradient>
  );
}

/** 1.47: a sharp feather split along its spine: [whole shape, lit half, spine]. */
function sharpFeather(x: number, y: number, deg: number, len: number, w: number, bend: number) {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const p = (u: number, v: number) => `${(x + u * cos - v * sin).toFixed(2)} ${(y + u * sin + v * cos).toFixed(2)}`;
  const b = bend * len;
  const h = w / 2;
  const up = `M${p(0, 0)} C${p(len * 0.22, -h * 1.05 + b * 0.1)} ${p(len * 0.68, -h + b * 0.5)} ${p(len, b)}`;
  return [
    `${up} C${p(len * 0.72, h * 0.85 + b * 0.6)} ${p(len * 0.22, h * 1.05 + b * 0.1)} ${p(0, 0)} Z`,
    `${up} Q${p(len * 0.55, b * 0.18)} ${p(0, 0)} Z`,
    `M${p(len * 0.08, 0)} Q${p(len * 0.55, b * 0.18)} ${p(len * 0.93, b * 0.93)}`,
  ];
}

/**
 * A left wing of sharp feathers, rooted along a curve from the bottom (`from`) to the top (`to`) and turning
 * from `degFrom` to `degTo`; the top one is drawn first so each feather overlaps the one above it.
 */
function sharpWing(from: [number, number], ctrl: [number, number], to: [number, number], degFrom: number, degTo: number, lens: number[], w: number, bend: number) {
  return lens
    .map((len, i) => {
      const t = i / (lens.length - 1);
      const q = (k: 0 | 1) => (1 - t) ** 2 * from[k] + 2 * t * (1 - t) * ctrl[k] + t * t * to[k];
      return sharpFeather(q(0), q(1), degFrom + (degTo - degFrom) * t, len, w, bend);
    })
    .reverse();
}
function wingLayer(name: string, feathers: string[][], lit: string, shade: string, line: string, spine: string, width: number) {
  return feathers.map((f, i) => (
    <g key={name + i}>
      <path d={f[0]} fill={shade} stroke={line} strokeWidth={width} strokeLinejoin="round" />
      <path d={f[1]} fill={lit} />
      <path d={f[2]} fill="none" stroke={spine} strokeWidth="0.22" strokeLinecap="round" />
    </g>
  ));
}

/** 1.47: a star cut like a gem: every point has a lit and a shaded side. */
function facetStar(x: number, y: number, outer: number, inner: number, points: number, lit: string, shade: string, line: string, width: number) {
  let left = '';
  for (let i = 0; i < points; i++) {
    const a = ((i * 360) / points - 90) * (Math.PI / 180);
    const p = (r: number, turn: number) => `${(x + r * Math.cos(a + turn)).toFixed(2)} ${(y + r * Math.sin(a + turn)).toFixed(2)}`;
    left += `M${x} ${y} L${p(inner, -Math.PI / points)} L${p(outer, 0)} Z `;
  }
  return (
    <g>
      <path d={star(x, y, outer, inner, points)} fill={shade} stroke={line} strokeWidth={width} strokeLinejoin="round" />
      <path d={left} fill={lit} />
    </g>
  );
}

const ASC_LINE = '#5a3300';
const ASC_FEATHERS_BACK = sharpWing([23, 49.5], [14.5, 36], [21, 19], 158, 250, [9, 11.5, 13, 14, 14.2, 14, 13, 11.5, 9.5], 5.5, 0.14);
const ASC_FEATHERS_FRONT = sharpWing([24.5, 47], [19, 35], [23.5, 23], 166, 244, [6.5, 8, 9.2, 9.8, 9.8, 9.2, 8], 4.3, 0.12);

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
const KAMI_PETALS_BACK = petals(32, 35.5, 8, 0, 9.5, 2.6, 0.16);
const KAMI_PETALS_FRONT = petals(32, 35.5, 8, 22.5, 6.6, 2.1, 0.16);

const KAMI_LINE = '#4a0008';
const KAMI_GOLD_LINE = '#5a2e00';
const KAMI_FEATHERS_BACK = sharpWing([24, 47.5], [15.5, 37], [22, 24.5], 166, 250, [13, 16, 18.2, 19.4, 19.8, 19.4, 18.2, 16, 13], 5.4, 0.17);
const KAMI_FEATHERS_FRONT = sharpWing([24.5, 45], [19.5, 36], [24, 27.5], 172, 242, [9, 10.8, 12, 12.4, 12, 10.8], 3.9, 0.14);
/** The crest of flames on top, and its brighter inside. */
const KAMI_CREST =
  'M17 23 C10.4 18 8.2 10.4 11 2.4 C12.8 7.6 16 10 20.6 10.8 C20.2 6.4 22.4 2.6 26.6 -.4 C26.4 4.6 28.6 7.6 32 8.8 C35.4 7.6 37.6 4.6 37.4 -.4 C41.6 2.6 43.8 6.4 43.4 10.8 C48 10 51.2 7.6 53 2.4 C55.8 10.4 53.6 18 47 23 Z';
const KAMI_CREST_IN =
  'M19.4 21.6 C14.6 17.8 12.4 12.8 12.6 8 C15.2 12 18.4 13.4 22.6 13.6 C22.2 9.6 23.2 6.2 25.2 3.8 C25.8 8.2 28.4 10.8 32 11.8 C35.6 10.8 38.2 8.2 38.8 3.8 C40.8 6.2 41.8 9.6 41.4 13.6 C45.6 13.4 48.8 12 51.4 8 C51.6 12.8 49.4 17.8 44.6 21.6 Z';

/** Thin pointed rays out from behind the medal, long and short in turn. */
function sharpRays(count: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    const half = i % 2 ? 0.9 : 1.5;
    const p = (u: number, v: number) => `${(32 + v * Math.cos(a) + u * Math.sin(a)).toFixed(2)} ${(32 + v * Math.sin(a) - u * Math.cos(a)).toFixed(2)}`;
    d += `M${p(-half, 14)} L${p(0, i % 2 ? 27 : 31.5)} L${p(half, 14)} Z `;
  }
  return d;
}
const KAMI_RAYS = sharpRays(16);

/** 1.25 (Journeyman): `count` short ticks round a compass ring centred on (x, y), from radius r1 to r2. */
function ticks(x: number, y: number, r1: number, r2: number, count: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    d += `M${(x + r1 * Math.sin(a)).toFixed(2)} ${(y - r1 * Math.cos(a)).toFixed(2)} L${(x + r2 * Math.sin(a)).toFixed(2)} ${(y - r2 * Math.cos(a)).toFixed(2)} `;
  }
  return d;
}
const JM_TICKS = ticks(32, 32, 18.4, 20.3, 24);

/** 1.46 (Journeyman): four compass points round (32, 32), `r` long and `w` half as wide: [left halves, right halves]. */
function compassPoints(r: number, w: number, turn: number) {
  let left = '';
  let right = '';
  for (let i = 0; i < 4; i++) {
    const a = ((turn + i * 90) * Math.PI) / 180;
    const p = (u: number, v: number) => `${(32 + v * Math.sin(a) + u * Math.cos(a)).toFixed(2)} ${(32 - v * Math.cos(a) + u * Math.sin(a)).toFixed(2)}`;
    left += `M${p(0, r)} L${p(-w, 17)} L${p(0, 17)} Z `;
    right += `M${p(0, r)} L${p(w, 17)} L${p(0, 17)} Z `;
  }
  return [left, right];
}
const JM_POINTS = compassPoints(31.5, 7, 0);
const JM_POINTS_SMALL = compassPoints(27.5, 6, 45);
const KAMI_TICKS = ticks(32, 35.5, 10.4, 11.1, 24);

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

// 1.20: Passionate, traced over the owner's picture (orange flame colours, own flame in the middle).
// Drawn in the picture's own pixels (a 217 wide box, middle at x = 108.5) and scaled down to fit.
// One wing of six feathers rooted round the ring (drawn once and mirrored), a ring open at the top,
// and a triangle with a flame cut out of it.
const PAS_WING =
  'M65 112.5 C57 105 47 95 45 83 C43.5 74 43 64 45.5 57 C41 64 35 78 35 88 C35 96 37 102 37.5 107.5 C33 97 30.5 89 29.5 83.5 ' +
  'C27 92 26.5 108 29 116 C30.5 121 32 125 33 127.5 C28 122 24 116 22.5 110 C21.5 124 25 138 33 145 C37 148.5 41 152 45.5 155 ' +
  'C38 152.5 31 149 26.5 144 C26 152 32 161 42 165 C45 166.5 48 168 50 169.5 C45 169 40 167.5 36.5 166 C38 170 44 175 52 177 ' +
  'C56 178 60 179.5 63 181 C57 180.5 52 179.8 48.5 179.5 C51 183 56 186.5 66 188.5 C72 189.5 78 189.7 84 189.5 A52 52 0 0 1 64 117 Z';
const PAS_RING = 'M71.5 117 A45.5 45.5 0 1 0 145.5 117 L144.8 117 A43 43 0 1 1 72.2 117 Z';
const PAS_TRIANGLE =
  'M108.5 99 L142.5 160 Q143.6 162.5 140.8 162.5 L76.2 162.5 Q73.4 162.5 74.5 160 Z ' +
  'M108.5 113 C111 122 121.5 129 121.5 141 C121.5 149 115.8 154.5 108.5 154.5 C101.2 154.5 95.5 149 95.5 141 C95.5 134.5 98.5 130.5 101.5 127.5 C102 132 103.5 135 105.8 136.2 C104.6 128 105.5 120 108.5 113 Z';
const PAS_CORE =
  'M108.5 127 C110.2 133.5 116.5 137.5 116.5 145 C116.5 150 113 152.5 108.5 152.5 C104 152.5 100.5 150 100.5 145 C100.5 141 103 138.5 105.2 136.4 C105.7 139.6 106.8 141.2 108.1 141.6 C107.4 136.8 107.5 131.5 108.5 127 Z';

// 1.20: Warrior, modelled on the owner's picture in white and light blue: a dark diamond with big curled
// horns, a beast's mask, rings and bands, three bars on each side, a crest on top and spikes below.
// Drawn in the picture's own pixels (middle at x = 143) and scaled down to fit. The left half of the
// sides is drawn once and mirrored.
const GR_HORN =
  'M126 101 L125.5 66 C125 59 120 54 113 50.5 C106 47 99 45 92 45.2 C83 45.5 75 49.5 70 56 C65 62 62.3 70 62.2 79 C62 89 65 97 70.5 104 ' +
  'C75 110 80.5 115 83.5 121 C85.5 126 85.5 131 83.5 137.5 C87.5 133 90.5 127 90 120.5 C89.5 113 85 107 82 101 C79.5 95 78.7 88 79 82 ' +
  'C79.5 75 83 69.5 88.5 67 C94 64.5 102 64 107 65.5 C110 67 110.8 70 110.8 74 L110.8 96 L113 101 Z';
/** The dark inside of the horn's curl. */
const GR_HORN_BACK =
  'M126 101 L125.5 66 C125 59 120 54 113 50.5 C106 47 99 45 92 45.2 C83 45.5 75 49.5 70 56 C65 62 62.3 70 62.2 79 C62 89 65 97 70.5 104 ' +
  'C75 110 80.5 115 83.5 121 C85.5 126 85.5 131 83.5 137.5 L104 128 Z';
const GR_HORN_STRIPE = 'M118.5 98 L118.5 68 C118 60 112 56 104 54.5 C95 53 85 54.5 78.5 59.5 C72 65 69 72 68.8 80 C68.6 90 72 98 77.5 105 C81 109.5 84 114 85.5 120';
/** The horn's thin inner layer with two little spikes. */
const GR_HORN_INNER =
  'M97 66 C102.5 66.5 106 69.5 106.6 75.5 L107 91.5 C107.3 95.5 109.5 98.3 113 99.8 L111.5 102 C106 100.5 102.6 97 102.2 92 L101.6 76 C101.4 71.5 99.8 68 97 66 Z ' +
  'M101.7 78 L97.6 81.2 L101.8 82.6 Z M101.9 85.5 L98 89 L102 90 Z';
const GR_FACE =
  'M143 104 L138 96 L127 95 L117 97 L110 101.5 L111 108.5 L116 114 L112.5 122.5 L119 127 L120 137 L126 143 L132 145.5 L134.5 158.5 L137.5 147 ' +
  'L140.5 147.5 L143 153 L145.5 147.5 L148.5 147 L151.5 158.5 L154 145.5 L160 143 L166 137 L167 127 L173.5 122.5 L170 114 L175 108.5 ' +
  'L176 101.5 L169 97 L159 95 L148 96 Z';
const GR_SOCKETS = 'M118 106.5 L136 111.5 L139 121.5 L123.5 119 Z M168 106.5 L150 111.5 L147 121.5 L162.5 119 Z';
const GR_EYES = 'M122 110 L134.5 113.5 L136.5 118.5 L126 116.5 Z M164 110 L151.5 113.5 L149.5 118.5 L160 116.5 Z';
const GR_EYE_CORES = 'M125.5 112.2 L133.5 114.6 L134.6 117 L128 115.6 Z M160.5 112.2 L152.5 114.6 L151.4 117 L158 115.6 Z';
const GR_FACE_LINES =
  'M116 114 L125 123.5 M170 114 L161 123.5 M125 137 L131 140.5 L143 141.5 L155 140.5 L161 137 M131.5 140.6 L132.6 145 M137.2 141.2 L137.9 146.4 ' +
  'M148.8 141.2 L148.1 146.4 M154.5 140.6 L153.4 145';
const GR_NOSE = 'M139.5 124 L146.5 124 L143 131 Z';
const GR_GEM = 'M143 104.5 L145.6 108.6 L143 112.7 L140.4 108.6 Z';
const GR_BARS = 'M16 149.5 L57 149.5 L75 168.5 L33.5 168.5 Z M38 171 L79 171 L97 190 L55.5 190 Z M60 192.5 L101 192.5 L118.5 211 L76.5 211 Z';
const GR_BAND_UP = 'M57.5 124 L113.5 180.5 L126 180.5';
const GR_BAND_LOW = 'M60.5 143 L72 160.5 L82.5 163.5 L110.5 192 C116 198 123 203 131 205.5';
const GR_BRACKET = 'M43.5 83.5 H54.5 V100 M49.5 104 L53.5 109.5 L57.5 104';
const GR_CREST = 'M125.5 31 L143 9.5 L160.5 31';
const GR_CREST_IN = 'M137 31 L143 23 L149 31';
const GR_CREST_ARMS = 'M131 19.5 L104.5 26 M155 19.5 L181.5 26 M92 31.5 H124 M162 31.5 H194 M93 31.5 L106.5 41.5 V31.5 M193 31.5 L179.5 41.5 V31.5';
const GR_CREST_TRI = 'M119.5 34.5 L126 43.5 L113 43.5 Z M166.5 34.5 L173 43.5 L160 43.5 Z';
const GR_BOTTOM =
  'M128 222 Q143 208 158 222 Q143 230 128 222 Z M131 230 L155 230 L143 243 Z M133 245 L139 245 L138.5 261 Z M153 245 L147 245 L147.5 261 Z ' +
  'M143 245 L145.5 248 L143 251 L140.5 248 Z M113 218 L117.5 219.5 L120 238 Z M173 218 L168.5 219.5 L166 238 Z';

/** A vertical gradient in the drawing's own units (for art drawn in a picture's pixels). */
const vgrad = (id: string, y1: number, y2: number, stops: [number, string][]) => (
  <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1={y1} x2="0" y2={y2}>
    {stops.map(([o, c]) => (
      <stop key={o} offset={o} stopColor={c} />
    ))}
  </linearGradient>
);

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
  // 5 · Journeyman (1.25, redrawn in 1.46): a purple compass (owner's pick, so it doesn't look like the blue ranks):
  // a guiding star over mountains and a winding road, compass points, a cut diamond on top and a banner with stars.
  (id, c) => (
    <>
      <defs>
        {grad(`${id}rim`, '#bd86ff', c[1])}
        {grad(`${id}ban`, '#d3adff', '#6322c7')}
        {grad(`${id}sky`, '#4c1f9c', '#160637')}
        {grad(`${id}mtn`, '#ffffff', '#c49bff')}
        {grad(`${id}hill`, '#8a4be8', '#38107c')}
        {grad(`${id}gem`, '#f6ecff', '#a25cff')}
        <radialGradient id={`${id}glow`}>
          <stop offset="0" stopColor={c[2]} stopOpacity="0.95" />
          <stop offset="1" stopColor={c[2]} stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}disc`}>
          <circle cx="32" cy="32" r="16.6" />
        </clipPath>
      </defs>
      <g stroke="#2b0a63" strokeWidth="0.5" strokeLinejoin="round">
        <path d={JM_POINTS_SMALL[0]} fill="#d3adff" />
        <path d={JM_POINTS_SMALL[1]} fill="#6322c7" />
        <path d={JM_POINTS[0]} fill={c[2]} />
        <path d={JM_POINTS[1]} fill="#bd86ff" />
      </g>
      <circle cx="32" cy="32" r="22" fill={`url(#${id}rim)`} stroke={c[2]} strokeWidth="1.3" />
      <path d={JM_TICKS} stroke={c[2]} strokeOpacity="0.8" strokeWidth="0.9" strokeLinecap="round" />
      <path d="M12.2 26 A20.7 20.7 0 0 1 51.8 26 C42 20 22 20 12.2 26 Z" fill="#fff" opacity="0.18" />
      <circle cx="32" cy="32" r="16.6" fill={`url(#${id}sky)`} stroke="#2b0a63" strokeWidth="1.1" />
      <g clipPath={`url(#${id}disc)`}>
        <circle cx="21.5" cy="25" r="0.6" fill="#fff" opacity="0.8" />
        <circle cx="43" cy="26" r="0.6" fill="#fff" opacity="0.8" />
        <circle cx="39" cy="19.5" r="0.45" fill="#fff" opacity="0.7" />
        <path d="M12 46 L22 33.5 L26.5 38 L33 29.5 L39.5 37 L43 33.5 L53 46 Z" fill={`url(#${id}mtn)`} />
        <path d="M33 29.5 L33 34 L35.5 37 L34.5 40 L42 46 L53 46 L43 33.5 L39.5 37 Z M22 33.5 L22.6 37 L25 40 L26.5 38 Z" fill={c[1]} opacity="0.42" />
        <path d="M12 45 Q22 38.5 32 41.4 Q43 38.5 52 45 V52 H12 Z" fill={`url(#${id}hill)`} />
        <path d="M26.5 50 C28.5 46.6 35 45.6 33.6 42.8 C33 41.6 32 41.2 32.4 39.9 H33 C33 41.2 34.2 41.6 35.2 42.8 C37.4 45.8 34.4 47 38.5 50 Z" fill="#fff" />
      </g>
      <circle className="rk-pulse" cx="32" cy="24.2" r="7.5" fill={`url(#${id}glow)`} opacity="0.75" />
      <path d={star(32, 24.2, 7.4, 1.7, 4)} fill="#fff" stroke="#2b0a63" strokeWidth="0.35" strokeLinejoin="round" />
      <path d="M13.5 48.2 Q32 55.6 50.5 48.2 L48.6 55 Q32 61.4 15.4 55 Z" fill={`url(#${id}ban)`} stroke={c[2]} strokeWidth="1" strokeLinejoin="round" />
      <path d={star(32, 55, 3.1, 1.3, 5)} fill="#fff" />
      <path d={star(23.8, 53.6, 1.9, 0.8, 5) + star(40.2, 53.6, 1.9, 0.8, 5)} fill="#fff" opacity="0.85" />
      <path d="M27.6 5.4 L30 2.2 H34 L36.4 5.4 L32 10.6 Z" fill={`url(#${id}gem)`} stroke="#2b0a63" strokeWidth="0.6" strokeLinejoin="round" />
      <path d="M27.6 5.4 H36.4 M30 2.2 L31 5.4 L32 10.6 L33 5.4 L34 2.2" fill="none" stroke="#2b0a63" strokeWidth="0.35" strokeLinejoin="round" />
    </>
  ),
  // 6 · Passionate (1.20, like the owner's picture): flame-coloured wings of six feathers round a ring
  // that's open at the top, and a triangle with a flame in it, glowing in the middle.
  (id) => (
    <>
      <defs>
        {vgrad(`${id}wing`, 57, 190, [
          [0, '#fff6c4'],
          [0.32, '#ffc24a'],
          [0.68, '#ff8a24'],
          [1, '#ee4a1a'],
        ])}
        {vgrad(`${id}ring`, 112, 190, [
          [0, '#ffd36a'],
          [0.5, '#ff8f2a'],
          [1, '#e9461b'],
        ])}
        {vgrad(`${id}tri`, 99, 163, [
          [0, '#fff8d6'],
          [0.45, '#ffd25e'],
          [1, '#ff9326'],
        ])}
        {vgrad(`${id}core`, 127, 153, [
          [0, '#fffbe6'],
          [1, '#ffb43c'],
        ])}
        <radialGradient id={`${id}dark`} gradientUnits="userSpaceOnUse" cx="108.5" cy="140" r="44">
          <stop offset="0" stopColor="#5a1806" stopOpacity="0.95" />
          <stop offset="0.8" stopColor="#2e0a02" stopOpacity="0.75" />
          <stop offset="1" stopColor="#2e0a02" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}glow`} gradientUnits="userSpaceOnUse" cx="108.5" cy="128" r="85">
          <stop offset="0" stopColor="#ff9a3c" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff9a3c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="translate(32 32) scale(0.355) translate(-108.5 -123)">
        <circle className="rk-pulse" cx="108.5" cy="128" r="85" fill={`url(#${id}glow)`} />
        <circle cx="108.5" cy="140" r="44" fill={`url(#${id}dark)`} />
        <g id={`${id}pw`}>
          <path d={PAS_WING} fill={`url(#${id}wing)`} stroke="#8a2400" strokeOpacity="0.45" strokeWidth="1.2" strokeLinejoin="round" />
        </g>
        <use href={`#${id}pw`} transform="matrix(-1 0 0 1 217 0)" />
        <path d={PAS_RING} fill={`url(#${id}ring)`} stroke="#8a2400" strokeOpacity="0.45" strokeWidth="1" strokeLinejoin="round" />
        <path d={PAS_TRIANGLE} fillRule="evenodd" fill={`url(#${id}tri)`} stroke="#8a2400" strokeOpacity="0.45" strokeWidth="1.2" strokeLinejoin="round" />
        <path d={PAS_CORE} fill={`url(#${id}core)`} />
      </g>
    </>
  ),
  // 7 · Warrior (1.20, like the owner's picture, in white and light blue): big curled horns over a dark
  // diamond, a beast's mask with glowing eyes, rings joined by bands, three bars on each side, a crest
  // on top and spikes below.
  (id) => (
    <>
      <defs>
        {vgrad(`${id}bg`, 38, 224, [
          [0, '#1f5a92'],
          [1, '#071a33'],
        ])}
        {vgrad(`${id}horn`, 45, 138, [
          [0, '#ffffff'],
          [1, '#c4e8ff'],
        ])}
        {vgrad(`${id}face`, 95, 159, [
          [0, '#ffffff'],
          [1, '#cdeaff'],
        ])}
        {vgrad(`${id}bar`, 149, 211, [
          [0, '#ffffff'],
          [1, '#d2efff'],
        ])}
        {vgrad(`${id}dot`, 170, 200, [
          [0, '#ffffff'],
          [1, '#a9e0ff'],
        ])}
        <radialGradient id={`${id}glow`} gradientUnits="userSpaceOnUse" cx="143" cy="128" r="125">
          <stop offset="0" stopColor="#8fd8ff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#8fd8ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}inner`} gradientUnits="userSpaceOnUse" cx="143" cy="125" r="70">
          <stop offset="0" stopColor="#cdeeff" stopOpacity="0.6" />
          <stop offset="1" stopColor="#cdeeff" stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}blur`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" />
        </filter>
        <filter id={`${id}bloom`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="5.5" />
        </filter>
      </defs>
      <g transform="translate(32 32) scale(0.248) translate(-143 -133.5)">
        <circle className="rk-pulse" cx="143" cy="128" r="125" fill={`url(#${id}glow)`} />
        <g id={`${id}side`}>
          <path d={GR_BARS} fill={`url(#${id}bar)`} stroke="#9fdcff" strokeWidth="1.6" strokeLinejoin="round" />
          <path d={GR_BRACKET} fill="none" stroke="#9fdcff" strokeWidth="2.8" />
        </g>
        <use href={`#${id}side`} transform="matrix(-1 0 0 1 286 0)" />
        <path d="M143 38 L236 131 L143 224 L50 131 Z" fill={`url(#${id}bg)`} stroke="#9fdcff" strokeOpacity="0.35" strokeWidth="1.5" />
        <path d="M143 40 L201 154 L85 154 Z" fill="#9fdcff" opacity="0.14" />
        <circle cx="143" cy="125" r="70" fill={`url(#${id}inner)`} />
        <g id={`${id}half`}>
          <path d={GR_BAND_UP} fill="none" stroke="#9fdcff" strokeWidth="5" />
          <path d={GR_BAND_LOW} fill="none" stroke="#9fdcff" strokeWidth="4.5" />
          <circle cx="44.5" cy="131.5" r="14.5" fill="#0b2747" stroke="#9fdcff" strokeWidth="3" />
          <circle cx="44.5" cy="131.5" r="7" fill={`url(#${id}dot)`} />
          <path d={GR_HORN_BACK} fill="#0b2747" opacity="0.92" />
          <path d={GR_HORN} fill="#9fdcff" filter={`url(#${id}bloom)`} opacity="0.95" />
          <path d={GR_HORN} fill={`url(#${id}horn)`} stroke="#3f86c8" strokeWidth="1.2" strokeLinejoin="round" />
          <path d={GR_HORN_STRIPE} fill="none" stroke="#9fdcff" strokeWidth="2.4" strokeLinecap="round" />
          <path d={GR_HORN_INNER} fill={`url(#${id}horn)`} stroke="#3f86c8" strokeWidth="0.8" strokeLinejoin="round" />
        </g>
        <use href={`#${id}half`} transform="matrix(-1 0 0 1 286 0)" />
        <circle cx="143" cy="189" r="18.5" fill="#0b2747" stroke="#9fdcff" strokeWidth="4.5" />
        <circle cx="143" cy="189" r="10" fill={`url(#${id}dot)`} />
        <path d={GR_BOTTOM} fill="#9fdcff" />
        <g transform="translate(143 122) scale(1.08) translate(-143 -122)">
          <path d={GR_FACE} fill="#9fdcff" filter={`url(#${id}bloom)`} opacity="0.95" />
          <path d={GR_FACE} fill={`url(#${id}face)`} stroke="#3f86c8" strokeWidth="1.2" strokeLinejoin="round" />
          <path d={GR_SOCKETS} fill="#0b2747" />
          <path className="rk-pulse" d={GR_EYES} fill="#7fe0ff" filter={`url(#${id}blur)`} />
          <path d={GR_EYES} fill="#8fe6ff" />
          <path d={GR_EYE_CORES} fill="#fff" />
          <path d={GR_FACE_LINES} fill="none" stroke="#2c5f96" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d={GR_NOSE} fill="#0b2747" />
          <path d={GR_GEM} fill="#8fe6ff" stroke="#2c5f96" strokeWidth="0.8" />
        </g>
        <path d={GR_CREST_ARMS} fill="none" stroke="#fff" strokeWidth="2.6" />
        <path d={GR_CREST_TRI} fill="none" stroke="#9fdcff" strokeWidth="1.8" />
        <path d={GR_CREST} fill="none" stroke="#fff" strokeWidth="3.6" />
        <path d={GR_CREST_IN} fill="none" stroke="#9fdcff" strokeWidth="2.2" />
      </g>
    </>
  ),
  // 8 · Possessed (1.18.1, figure redrawn in 1.19): a dark figure lit from behind, wild hair blown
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
  // 9 · Ascended (1.19, drawn sharper in 1.47): a golden globe in a ring with a flame on a dark banner, a blade below,
  // a cut star on top and big white-gold wings.
  (id) => (
    <>
      <defs>
        {tallStops(`${id}w1`, 12, 52, ['#ffffff', '#ffeeb8', '#f0b93a'])}
        {tallStops(`${id}w2`, 12, 52, ['#f7cf63', '#d99a1c', '#9a5c00'])}
        {tallStops(`${id}v1`, 18, 50, ['#ffffff', '#fff3cd'])}
        {tallStops(`${id}v2`, 18, 50, ['#ffe08a', '#d9991d'])}
        {boxStops(`${id}g`, ['#fff6cf', '#ffd45a', '#b87400'])}
        {boxStops(`${id}b`, ['#3f2a08', '#120a00'])}
        {roundStops(`${id}e`, 28, 28, 16, [[0, '#fffdf0'], [0.25, '#ffe88f'], [0.6, '#e7a312'], [1, '#5e3500']])}
        {roundStops(`${id}gl`, 32, 30, 31, [[0, '#ffd968', 0.55], [0.6, '#ffc02e', 0.18], [1, '#ffb000', 0]])}
        {roundStops(`${id}st`, 32, 3.6, 8, [[0, '#fffbe0', 0.9], [0.35, '#ffe58a', 0.5], [0.65, '#ffd040', 0.14], [1, '#ffd040', 0]])}
        <clipPath id={`${id}c`}>
          <circle cx="32" cy="33" r="9.2" />
        </clipPath>
      </defs>
      <circle cx="32" cy="30" r="31" className="rk-pulse" fill={`url(#${id}gl)`} />
      <g id={`${id}W`}>
        {wingLayer('b', ASC_FEATHERS_BACK, `url(#${id}w1)`, `url(#${id}w2)`, ASC_LINE, '#8a5200', 0.55)}
        {wingLayer('f', ASC_FEATHERS_FRONT, `url(#${id}v1)`, `url(#${id}v2)`, ASC_LINE, '#a86a08', 0.5)}
      </g>
      <use href={`#${id}W`} transform="matrix(-1 0 0 1 64 0)" />
      <path d="M20.2 10 H43.8 L41.8 14 V44.6 L32 51.6 L22.2 44.6 V14 Z" fill={`url(#${id}g)`} stroke={ASC_LINE} strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M23.6 12 H40.4 V43.8 L32 49.8 L23.6 43.8 Z" fill={`url(#${id}b)`} stroke={ASC_LINE} strokeWidth="0.5" />
      <path d="M25.3 14 H38.7 V43 L32 47.8 L25.3 43 Z" fill="none" stroke="#e0a42a" strokeWidth="0.45" />
      <path d="M26 14.4 H38 L32 24 Z" fill="#ffd45a" opacity="0.22" />
      <path d="M28.6 39 H35.4 V54.6 L32 63 L28.6 54.6 Z" fill={ASC_LINE} />
      <path d="M29.3 39 H32 V61 L29.3 54.4 Z" fill="#fffdf2" />
      <path d="M34.7 39 H32 V61 L34.7 54.4 Z" fill="#e3a62b" />
      <path d="M32 44 V58" stroke="#7a4b00" strokeWidth="0.35" />
      <path d="M25.2 44.4 L32 48.4 L38.8 44.4 L38.2 47.2 L32 51 L25.8 47.2 Z" fill={`url(#${id}g)`} stroke={ASC_LINE} strokeWidth="0.55" strokeLinejoin="round" />
      <circle cx="32" cy="33" r="10.9" fill={`url(#${id}g)`} stroke={ASC_LINE} strokeWidth="0.7" />
      <circle cx="32" cy="33" r="9.2" fill={`url(#${id}e)`} stroke={ASC_LINE} strokeWidth="0.6" />
      <g clipPath={`url(#${id}c)`}>
        <g fill="none" stroke="#fff3c0" strokeWidth="0.28" opacity="0.55">
          <path d="M22 33 H42 M23 28.4 Q32 30.4 41 28.4 M23 37.6 Q32 39.6 41 37.6 M32 23 V43" />
          <ellipse cx="32" cy="33" rx="5" ry="9.2" />
        </g>
        <g fill="#7d4700" stroke="#ffe9a0" strokeWidth="0.28" strokeLinejoin="round">
          <path d="M24 30 L25.2 27.4 L27.6 25.8 L30 26.2 L31.4 28 L30.2 29.4 L30.6 31 L29.2 32.2 L30.6 33.6 L31 36 L29.4 39.2 L28 39.6 L26.8 36.4 L25.4 34.4 L24.6 32.4 Z" />
          <path d="M34 26 L36.2 25.2 L39 26.8 L41 30 L40.6 32 L38.6 31.4 L37.2 32.6 L35.6 31.6 L35.8 29.4 L34.2 28.2 Z" />
          <path d="M35 35.4 L37.4 34.4 L40 35.6 L39.6 38 L37.2 40.2 L35.4 38.6 Z" />
        </g>
        <path d="M32 23.8 A9.2 9.2 0 0 1 32 42.2 A12.5 12.5 0 0 0 32 23.8 Z" transform="translate(4.4 1)" fill="#3a1f00" opacity="0.38" />
      </g>
      <path d="M24.7 30.4 A7.8 7.8 0 0 1 30.2 25.6" fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity="0.9" />
      <path d="M28.8 20.9 H35.2 L34 23.6 H30 Z" fill={`url(#${id}g)`} stroke={ASC_LINE} strokeWidth="0.55" strokeLinejoin="round" />
      <path d="M32 12.4 C33 15 36.4 16.6 35.6 19.4 C35.3 20.4 34.8 20.9 34.2 21.2 H29.8 C28.4 20.4 27.9 18.6 29 16.9 C29.4 17.8 29.9 18.1 30.4 18.2 C29.9 16 30.8 14 32 12.4 Z" fill="#ffbe2e" stroke={ASC_LINE} strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M32.2 15.8 C32.8 17.4 34.2 18.2 33.6 20 L32.9 21 H31.1 C30.2 20.2 30.5 19 31.2 18.3 C31.3 17.4 31.7 16.6 32.2 15.8 Z" fill="#fffef0" />
      <path d="M18.6 7.8 H45.4 L46.6 9.8 L45.4 11.8 H18.6 L17.4 9.8 Z" fill={`url(#${id}g)`} stroke={ASC_LINE} strokeWidth="0.65" strokeLinejoin="round" />
      <path d="M19.6 8.8 H44.4" stroke="#fff" strokeWidth="0.5" opacity="0.85" />
      <path d="M32 8.3 L33.7 9.8 L32 11.3 L30.3 9.8 Z" fill="#fff" stroke={ASC_LINE} strokeWidth="0.3" />
      <circle cx="32" cy="3.6" r="8" className="rk-pulse" fill={`url(#${id}st)`} />
      {facetStar(32, 3.6, 4.9, 2, 5, '#fffbe2', '#f0b02a', ASC_LINE, 0.55)}
    </>
  ),
  // 10 · Kami! (1.19, drawn sharper in 1.47): a sword through a thick golden medal with pink petals swirling round a
  // bright star, sitting in a gold holder, red wings with white feathers inside, a crest of flames and a red glow.
  (id) => (
    <>
      <defs>
        {tallStops(`${id}w1`, 14, 54, ['#ff9d5c', '#f23a35', '#c00f22'])}
        {tallStops(`${id}w2`, 14, 54, ['#d23a2a', '#98091a', '#5e0010'])}
        {boxStops(`${id}g`, ['#fff7c9', '#ffc93c', '#a86200'])}
        {boxStops(`${id}c`, ['#ff7a3a', '#e01526', '#7a0010'])}
        {boxStops(`${id}ci`, ['#ffe08a', '#ff8a2a', '#e0201f'])}
        {roundStops(`${id}gl`, 32, 33, 33, [[0, '#ff3d3d', 0.75], [0.55, '#ff2430', 0.28], [1, '#ff2030', 0]])}
        {roundStops(`${id}k`, 32, 35.5, 9.6, [[0, '#ff5d92'], [0.55, '#8c0838'], [1, '#2c0010']])}
        {roundStops(`${id}pb`, 32, 35.5, 9.4, [[0, '#fff'], [0.35, '#ff86ae'], [0.8, '#ea2468'], [1, '#a80a42']])}
        {roundStops(`${id}pf`, 32, 35.5, 6.6, [[0, '#fff'], [0.5, '#ffd3e1'], [1, '#ff6f9c']])}
        {roundStops(`${id}co`, 32, 35.5, 6, [[0, '#fff', 1], [0.4, '#fff2b0', 0.8], [1, '#ffd75e', 0]])}
      </defs>
      <circle cx="32" cy="32" r="33" className="rk-pulse" fill={`url(#${id}gl)`} />
      <path className="rk-rays" d={KAMI_RAYS} fill="#ffd75e" opacity="0.5" />
      <path d={KAMI_CREST} fill={`url(#${id}c)`} stroke={KAMI_LINE} strokeWidth="0.8" strokeLinejoin="round" />
      <path d={KAMI_CREST_IN} fill={`url(#${id}ci)`} />
      <path d="M15.4 13 C17.6 15.6 20.6 16.6 24.4 16.4 M48.6 13 C46.4 15.6 43.4 16.6 39.6 16.4 M25.4 9 C26.4 12 28.6 13.6 31 14 M38.6 9 C37.6 12 35.4 13.6 33 14" fill="none" stroke="#fff3bd" strokeWidth="0.55" strokeLinecap="round" opacity="0.85" />
      <g id={`${id}W`}>
        {wingLayer('b', KAMI_FEATHERS_BACK, `url(#${id}w1)`, `url(#${id}w2)`, KAMI_LINE, '#ffd0a0', 0.6)}
        {wingLayer('f', KAMI_FEATHERS_FRONT, '#ffffff', '#ffc9b5', KAMI_LINE, '#d9574a', 0.5)}
      </g>
      <use href={`#${id}W`} transform="matrix(-1 0 0 1 64 0)" />
      <path d="M28.4 18.5 H35.6 V51.5 L32 64 L28.4 51.5 Z" fill={KAMI_LINE} />
      <path d="M29.1 18.5 H32 V62 L29.1 51.3 Z" fill="#fff8dc" />
      <path d="M34.9 18.5 H32 V62 L34.9 51.3 Z" fill="#ff8f2a" />
      <path d="M32 50 V59" stroke="#a83a00" strokeWidth="0.35" />
      <rect x="30.3" y="7.6" width="3.4" height="8.6" rx="0.6" fill="#8c0012" stroke={KAMI_LINE} strokeWidth="0.5" />
      <path d="M30.4 9.6 L33.6 11 M30.4 11.6 L33.6 13 M30.4 13.6 L33.6 15" stroke="#ffd75e" strokeWidth="0.65" />
      <path d="M18.2 15.4 C23 13.6 27.6 15.4 32 15.4 C36.4 15.4 41 13.6 45.8 15.4 L44.4 19.6 C40.6 18.2 36 19.4 32 20.4 C28 19.4 23.4 18.2 19.6 19.6 Z" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M20 16 C24 14.9 28 16.3 32 16.3 C36 16.3 40 14.9 44 16" fill="none" stroke="#fff" strokeWidth="0.5" opacity="0.9" />
      <circle cx="19.4" cy="17.5" r="1.9" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.5" />
      <circle cx="19.4" cy="17.5" r="1" fill="#ff2438" />
      <circle cx="19.1" cy="17.1" r="0.3" fill="#fff" />
      <circle cx="44.6" cy="17.5" r="1.9" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.5" />
      <circle cx="44.6" cy="17.5" r="1" fill="#ff2438" />
      <circle cx="44.3" cy="17.1" r="0.3" fill="#fff" />
      <path d="M32 2.6 L34.9 5.8 L32 9 L29.1 5.8 Z" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.6" strokeLinejoin="round" />
      <path d="M32 4.2 L33.4 5.8 L32 7.4 L30.6 5.8 Z" fill="#ff2438" />
      <circle cx="32" cy="35.5" r="12.6" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.8" />
      <circle cx="32" cy="35.5" r="11.2" fill="none" stroke="#8a4e00" strokeWidth="0.5" />
      <path d="M20.7 33 A11.8 11.8 0 0 1 29 24.2" fill="none" stroke="#fff" strokeWidth="0.7" strokeLinecap="round" opacity="0.9" />
      <path d={KAMI_TICKS} stroke="#7a4300" strokeWidth="0.5" />
      <circle cx="32" cy="35.5" r="9.9" fill={`url(#${id}k)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.7" />
      <path d={KAMI_PETALS_BACK} fill={`url(#${id}pb)`} stroke="#5a0024" strokeWidth="0.35" strokeLinejoin="round" />
      <path d={KAMI_PETALS_FRONT} fill={`url(#${id}pf)`} stroke="#b01050" strokeWidth="0.3" strokeLinejoin="round" />
      <path d="M29.8 19.8 L32 20.4 L34.2 19.8 L33.3 28 L32 31 L30.7 28 Z" fill="#c40a20" stroke={KAMI_LINE} strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M29.9 20 L32 20.5 V30.2 L30.8 28 Z" fill="#ff7a7a" />
      <circle cx="32" cy="35.5" r="6" className="rk-pulse" fill={`url(#${id}co)`} />
      {facetStar(32, 35.5, 6.2, 1.3, 4, '#ffffff', '#ffe27a', '#c97a00', 0.25)}
      <path d="M20.4 40.2 C23 48.4 41 48.4 43.6 40.2 L44.8 44 C41.6 53 22.4 53 19.2 44 Z" fill={`url(#${id}g)`} stroke={KAMI_GOLD_LINE} strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M21.4 43.6 C25 49.8 39 49.8 42.6 43.6" fill="none" stroke="#8a4e00" strokeWidth="0.5" />
      <path d="M32 46.2 L34 48.3 L32 50.4 L30 48.3 Z" fill="#ff2438" stroke={KAMI_GOLD_LINE} strokeWidth="0.45" strokeLinejoin="round" />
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
      {rankStyle() === 'rl' ? rlArt(r.level, id) : ART[r.level - 1](id, c)}
    </svg>
  );
}
