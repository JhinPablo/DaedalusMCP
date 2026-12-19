// Deterministic generator for public/backgrounds/ascii-hand.svg
// A hand in profile with the index finger extended, traced only with
// single ASCII glyphs over a near-black field. Self-contained SVG
// (no scripts, no external refs): used as an <image> inside another SVG.
// Canvas 1920x1200 (16:10) to match the existing workshop scene.
// Reproduce: npx tsx scripts/generate-ascii-hand.ts
import { mkdir, writeFile } from "node:fs/promises";

const SEED = 20261218;
const W = 1920;
const H = 1200;
const OUT = "public/backgrounds/ascii-hand.svg";
const DY = 70; // shift hand down so it sits in the lower-middle of the 16:10 canvas

// --- deterministic PRNG (mulberry32) ---
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
const rand = (lo: number, hi: number) => lo + rng() * (hi - lo);
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rng() * arr.length)];

// --- hand outline (clockwise, wrist cut by the left canvas edge) ---
// Palm at left, index extended right (slightly ascending), curled-finger
// bumps under the index base, thumb lobe hanging below the palm.
const HAND: ReadonlyArray<readonly [number, number]> = [
  [0, 505], [170, 488], [310, 492], // forearm top / back of hand
  [355, 476], [387, 501], [413, 475], [447, 499], [474, 484], // knuckle bumps
  [508, 530], [575, 548], // dip, index top base
  [920, 532], [1310, 517], [1565, 507], // index top edge (ascending)
  [1640, 519], [1679, 549], [1683, 580], [1658, 613], [1582, 631], // fingertip
  [1240, 647], [900, 661], [682, 669], // index bottom edge
  [636, 679], [619, 715], [592, 743], [548, 749], [513, 731], [499, 699], // middle curl
  [480, 723], [463, 761], [428, 779], [393, 763], [379, 729], // ring curl
  [353, 753], [319, 757], [293, 739], [285, 707], // pinky curl
  [265, 762], [240, 806], [212, 836], [172, 840], [145, 814], [146, 764], // thumb lobe (short, wide)
  [111, 738], [0, 725], // wrist underside back to the left edge
].map(([x, y]) => [x, y + DY] as const);

const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1e-9;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
function distToHand(x: number, y: number) {
  let d = Infinity;
  for (let i = 0; i < HAND.length; i++) {
    const a = HAND[i], b = HAND[(i + 1) % HAND.length];
    d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1]));
  }
  return d;
}
function insideHand(x: number, y: number) {
  let inside = false;
  for (let i = 0, j = HAND.length - 1; i < HAND.length; j = i++) {
    const [xi, yi] = HAND[i], [xj, yj] = HAND[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// --- glyph / colour pools ---
const GLYPHS = [
  ..."....:::***+++###///", ..."\\\\|||", ..."[ ]{{}}()@@%%iil1".replace(" ", ""),
  ..."abcdefgjknoprstuvxyz",
];
const BLUE = "#5b7fa6", ORANGE = "#c96f3f", BONE = "#ffffff";
const pickColor = () => {
  const r = rng();
  return r < 0.52 ? BLUE : r < 0.72 ? ORANGE : BONE;
};
const sizeFor = (d: number) =>
  d < 12 ? pick([13, 15, 15, 17, 18]) : d < 42 ? pick([11, 13, 13, 15]) : d < 105 ? pick([10, 11, 13]) : pick([9, 10, 11]);
const opacityFor = (d: number) =>
  d < 12 ? pick([0.7, 0.8, 0.85, 0.9]) : d < 42 ? pick([0.5, 0.65, 0.75, 0.85]) : d < 105 ? pick([0.35, 0.5, 0.65]) : pick([0.25, 0.35, 0.45]);

type Glyph = { x: number; y: number; ch: string; fill: string; size: number; opacity: number };
const glyphs: Glyph[] = [];
const add = (x: number, y: number, d: number) => {
  if (x < 4 || x > W - 4 || y < 10 || y > H - 4) return;
  glyphs.push({ x: Math.round(x), y: Math.round(y), ch: pick(GLYPHS), fill: pickColor(), size: sizeFor(d), opacity: opacityFor(d) });
};

// --- 1) dense rows along the contour, offset inward (density decays inside) ---
const ROWS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.97], [8, 0.9], [16, 0.7], [26, 0.5], [38, 0.32], [52, 0.18],
];
for (let i = 0; i < HAND.length; i++) {
  const [ax, ay] = HAND[i], [bx, by] = HAND[(i + 1) % HAND.length];
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1) continue;
  const ux = dx / len, uy = dy / len;
  // inward normal: the one whose midpoint lands inside the hand
  let nx = -uy, ny = ux;
  const mx = ax + dx / 2, my = ay + dy / 2;
  if (!insideHand(mx + nx * 6, my + ny * 6)) { nx = -nx; ny = -ny; }
  let s = rand(0, 4);
  while (s < len) {
    const jx = ax + ux * s + rand(-3, 3), jy = ay + uy * s + rand(-3, 3);
    for (const [off, p] of ROWS) {
      if (rng() < p) add(jx + nx * off + rand(-2, 2), jy + ny * off + rand(-2, 2), off);
    }
    s += rand(6, 9.5);
  }
}

// --- 2) scarce interior scatter (jittered grid, acceptance decays with depth) ---
for (let gy = 468 + DY; gy < 862 + DY; gy += 13) {
  for (let gx = 2; gx < 1692; gx += 13) {
    const x = gx + rand(-5, 5), y = gy + rand(-5, 5);
    if (!insideHand(x, y)) continue;
    const d = distToHand(x, y);
    const p = d < 52 ? 0.45 : d < 115 ? 0.28 : 0.14;
    if (rng() < p) add(x, y, d);
  }
}

// --- 3) far faint constellation outside the hand ---
let far = 0;
for (let tries = 0; tries < 600 && far < 80; tries++) {
  const x = rand(12, W - 12), y = rand(12, H - 12);
  if (insideHand(x, y)) continue;
  glyphs.push({
    x: Math.round(x), y: Math.round(y), ch: pick(GLYPHS),
    fill: rng() < 0.6 ? BLUE : BONE, size: pick([9, 10, 11]), opacity: pick([0.25, 0.35]),
  });
  far++;
}

// --- group by (fill, size, opacity) into few <text> elements ---
const esc = (c: string) => (c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === "&" ? "&amp;" : c);
const groups = new Map<string, { fill: string; size: number; opacity: number; tspans: string[] }>();
const byColor = new Map<string, number>();
for (const g of glyphs) {
  byColor.set(g.fill, (byColor.get(g.fill) ?? 0) + 1);
  const key = `${g.fill}|${g.size}|${g.opacity}`;
  let grp = groups.get(key);
  if (!grp) groups.set(key, (grp = { fill: g.fill, size: g.size, opacity: g.opacity, tspans: [] }));
  grp.tspans.push(`<tspan x="${g.x}" y="${g.y}">${esc(g.ch)}</tspan>`);
}
const texts = [...groups.values()]
  .map((g) => `<text fill="${g.fill}" font-size="${g.size}" opacity="${g.opacity}">${g.tspans.join("")}</text>`)
  .join("");

const svg = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="'IBM Plex Mono', ui-monospace, monospace">`,
  `<rect x="0" y="0" width="${W}" height="${H}" fill="#050505"/>`,
  texts,
  `</svg>`,
].join("\n");

await mkdir("public/backgrounds", { recursive: true });
await writeFile(OUT, svg, "utf8");
console.log(JSON.stringify({
  out: OUT, seed: SEED, glyphs: glyphs.length, farConstellation: far,
  byColor: Object.fromEntries(byColor), textGroups: groups.size,
  bytes: Buffer.byteLength(svg, "utf8"),
}, null, 2));
