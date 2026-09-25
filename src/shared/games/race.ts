// «Неоновый Забег» — procedural obstacle course along −Z, built from a seeded catalogue of segments.

import { ArenaBuilder, type Motion } from '../arena';
import type { V3 } from '../math';
import { physFor } from '../mutators';
import type { Collider } from '../physics';
import { Rng } from '../rng';
import type { GameDef } from './types';

/** Half width of the track. */
export const RACE_W = 6;

/** Bot waypoint. k: special handling (see server/games/race.ts). */
export interface RaceWp {
  x: number;
  y: number;
  z: number;
  k?: 'hop' | 'pad' | 'hammer' | 'vanish';
  /** Target collider (hop / hammer head / pad). */
  id?: number;
  /** Candidate colliders (vanish row). */
  ids?: number[];
  /** Alternative x for the second route (bridges, gaps). */
  alt?: number;
  /** Narrow footing: bots must not add their lateral lane offset. */
  n?: 1;
}
export interface RaceCp {
  /** Respawn point (floor level). */
  x: number;
  y: number;
  z: number;
  /** Crossing this z (going −Z) activates the checkpoint. */
  zl: number;
}
export interface RaceVanish {
  id: number;
  per: number;
  on: number;
  warn: number;
  ph: number;
}
export interface RaceSeg {
  type: string;
  name: string;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}
export interface RaceData {
  checkpoints: RaceCp[];
  path: RaceWp[];
  vanish: RaceVanish[];
  segs: RaceSeg[];
  /** Low rotating bars and gear arms: bots jump over them. */
  bars: number[];
  /** Pendulum parameters so bots can predict hammer heads exactly. */
  hammers: RaceHammer[];
  conveyors: { id: number; v: number }[];
  startZ: number;
  finishZ: number;
  finishY: number;
  finish: V3;
  minY: number;
  maxY: number;
  gate: number;
}
export interface RaceHammer {
  id: number;
  px: number;
  py: number;
  z: number;
  R: number;
  amp: number;
  w: number;
  ph: number;
}

export function hammerPose(h: RaceHammer, t: number): { x: number; y: number } {
  const th = h.amp * Math.sin(h.w * t + h.ph);
  return { x: h.px + h.R * Math.sin(th), y: h.py - h.R * Math.cos(th) };
}

export const RACE_SEG_NAMES: Record<string, string> = {
  sweep: 'Метла',
  hammer: 'Маятники',
  movers: 'Летающие плиты',
  pads: 'Батуты над бездной',
  conveyor: 'Встречный конвейер',
  discs: 'Карусели',
  bumpers: 'Пинбол',
  bridge: 'Узкие мосты',
  vanish: 'Исчезающие блоки',
  gears: 'Шестерёнки',
  slide: 'Ледяная горка',
};

/** Rough dynamic (kinematic/toggle) collider cost per segment, to stay under the client mesh budget. */
const DYN_COST: Record<string, number> = { sweep: 4, hammer: 6, movers: 4, pads: 0, conveyor: 0, discs: 8, bumpers: 3, bridge: 1, vanish: 18, gears: 12, slide: 0 };
const DYN_BUDGET = 74;

const FLOOR_COLORS = [0x1e1b3a, 0x221a48, 0x1a2046];

interface Seg {
  A: ArenaBuilder;
  rng: Rng;
  z: number;
  y: number;
  path: RaceWp[];
  D: RaceData;
  padK: number;
  /** sqrt(28 / gravity): flight-time scale under gravity mutators. */
  gk: number;
  n: number;
}

function floor(S: Seg, zA: number, zB: number, o: Record<string, unknown> = {}): Collider {
  return S.A.floorBox(0, S.y, (zA + zB) / 2, RACE_W, (zA - zB) / 2, 0.6, { style: 'platform', color: FLOOR_COLORS[S.n % 3], ...o });
}

function wp(S: Seg, x: number, z: number, extra: Partial<RaceWp> = {}): void {
  S.path.push({ x, y: S.y, z, ...extra });
}

// ------------------------------------------------------------------ segments

function segSweep(S: Seg): void {
  const { A, rng } = S;
  const variant = rng.int(0, 2); // 0 single, 1 double, 2 low+high
  const len = variant === 1 ? 22 : 15;
  const z0 = S.z, z1 = z0 - len, y = S.y;
  floor(S, z0, z1);
  const pivots = variant === 1 ? [z0 - 5.6, z1 + 5.6] : [(z0 + z1) / 2];
  const w = rng.range(1.5, 2.2) * rng.sign();
  const ph0 = rng.range(0, Math.PI);
  pivots.forEach((pz, i) => {
    A.cyl(0, y + 1.15, pz, 0.45, 1.15, { style: 'neon', color: 0xff4d3d });
    const bar = A.box(0, y + 0.55, pz, 5.7, 0.22, 0.22, { style: 'hazard', color: 0xff4d3d, bounce: 7, tag: 'bar' });
    // Same direction, 90° apart: two bars never intersect.
    const ph = ph0 + (i * Math.PI) / 2;
    A.move(bar, (t) => ({ yaw: ph + w * t }));
    S.D.bars.push(bar.id);
    if (variant === 2) {
      const hi = A.box(0, y + 1.8, pz, 5.2, 0.2, 0.2, { style: 'hazard', color: 0xff8a00, bounce: 6, tag: 'bar_hi' });
      A.move(hi, (t) => ({ yaw: -ph - w * 0.62 * t }));
    }
    const side = (i % 2 ? -1 : 1) * 3;
    wp(S, side, pz + 2.6, { alt: -side });
    wp(S, side, pz - 2.6, { alt: -side });
  });
  wp(S, 0, z1 + 1);
  S.z = z1;
}

function segHammer(S: Seg): void {
  const { A, rng } = S;
  const n = rng.int(2, 3);
  const gap = 6.5;
  const len = n * gap + 3;
  const z0 = S.z, z1 = z0 - len, y = S.y;
  floor(S, z0, z1);
  const R = 6.2, py = y + 7.4, amp = 1.15;
  // Offset pivots so no lane along the edge stays safe.
  const xs = rng.shuffle(n === 2 ? [-2.6, 2.6] : [-3.2, 3.2, 0]);
  for (let i = 0; i < n; i++) {
    const hz = z0 - 3.5 - i * gap;
    const px = xs[i];
    const w = (Math.PI * 2) / rng.range(2.3, 3.0);
    const ph = rng.range(0, Math.PI * 2);
    A.box(-7.4, y + 4, hz, 0.35, 4.4, 0.35, { style: 'platform', color: 0x2a1f5c });
    A.box(7.4, y + 4, hz, 0.35, 4.4, 0.35, { style: 'platform', color: 0x2a1f5c });
    A.box(0, py + 0.55, hz, 7.8, 0.3, 0.4, { style: 'neon', color: 0xff2bd6 });
    const pose = (r: number): Motion => (t) => {
      const th = amp * Math.sin(w * t + ph);
      return { x: px + r * Math.sin(th), y: py - r * Math.cos(th), roll: th };
    };
    const arm = A.box(px, py - R / 2, hz, 0.12, R / 2, 0.12, { trigger: true, style: 'neon', color: 0xffd23f });
    A.move(arm, pose(R / 2));
    const head = A.box(px, py - R, hz, 1.0, 0.75, 1.15, { style: 'hazard', color: 0xff4d3d, bounce: 11, tag: 'hammer' });
    A.move(head, pose(R));
    S.D.hammers.push({ id: head.id, px, py, z: hz, R, amp, w, ph });
    wp(S, 0, hz + 2.5, { k: 'hammer', id: head.id });
    wp(S, 0, hz - 2.3);
  }
  wp(S, 0, z1 + 1);
  S.z = z1;
}

function segMovers(S: Seg): void {
  const { A, rng } = S;
  const variant = rng.int(0, 2); // 0 lateral, 1 back-and-forth, 2 elevators
  const n = variant === 1 ? 3 : 4;
  const y = S.y;
  let z = S.z;
  const hs = 2.2;
  const w = rng.range(0.9, 1.3);
  for (let i = 0; i < n; i++) {
    const gap = variant === 1 ? 2.4 : 1.5;
    const cz = z - gap - hs;
    const c = A.floorBox(0, y, cz, hs, hs, 0.4, { style: 'platform', color: i % 2 ? 0x19f0ff : 0x3bff8a, tag: 'mover' });
    const ph = i * 2.1 + rng.range(0, 0.8);
    if (variant === 0) A.move(c, (t) => ({ x: 3.6 * Math.sin(w * t + ph) }));
    else if (variant === 1) A.move(c, (t) => ({ z: cz + 1.2 * Math.sin(w * 1.2 * t + i * Math.PI) }));
    else A.move(c, (t) => ({ y: y - 0.4 + 1.5 * Math.sin(w * t + ph) }));
    wp(S, 0, cz, { k: 'hop', id: c.id });
    z = cz - hs;
  }
  S.z = z - 1.5;
}

function segPads(S: Seg): void {
  const { A, rng } = S;
  const variant = S.y < 6 && rng.chance(0.45) ? 1 : 0; // 1 = climbing pad chain
  const z0 = S.z, y = S.y;
  const pz = z0 - 2.5;
  A.cyl(0, y - 7, pz, 0.7, 5.8, { style: 'platform', color: 0x2a1f5c });
  const p1 = A.floorCyl(0, y - 1, pz, 1.8, 0.3, { pad: 17 * S.padK, style: 'pad', color: 0xb6ff3b, tag: 'pad' });
  wp(S, 0, pz, { k: 'pad', id: p1.id });
  if (variant === 0) {
    S.z = pz - 5.2;
    return;
  }
  // Flight time shrinks under heavy gravity (apex is kept by padK), so does the hop distance.
  const pz2 = pz - Math.max(5.6, Math.min(7.5, 7.5 * S.gk));
  const x2 = rng.range(-1.5, 1.5);
  A.cyl(x2, y - 5, pz2, 0.7, 6.2, { style: 'platform', color: 0x2a1f5c });
  const p2 = A.floorCyl(x2, y + 1.5, pz2, 1.9, 0.3, { pad: 17 * S.padK, style: 'pad', color: 0xb6ff3b, tag: 'pad' });
  S.path.push({ x: x2, y: y + 1.5, z: pz2, k: 'pad', id: p2.id });
  S.y = y + 3;
  S.z = pz2 - 4.6;
}

function segConveyor(S: Seg): void {
  const { A, rng } = S;
  const len = rng.int(16, 20);
  const z0 = S.z, z1 = z0 - len, y = S.y;
  const lanes = 4, lw = (RACE_W * 2) / lanes;
  const speeds = rng.shuffle([2.2, 3.6, 5, 6.4]);
  const side = rng.chance(0.35);
  speeds.forEach((v, i) => {
    const x = -RACE_W + lw * (i + 0.5);
    // Drawn by the client module (scrolling chevrons).
    const c = A.floorBox(x, y, (z0 + z1) / 2, lw / 2, len / 2, 0.6, {
      conveyor: { x: side ? Math.sign(x) * 1.6 : 0, y: 0, z: v },
      hidden: true,
      tag: 'conveyor',
      color: 0x19f0ff,
    });
    S.D.conveyors.push({ id: c.id, v });
  });
  for (let k = 0; k < 3; k++) A.sphere(rng.range(-4.2, 4.2), y, z0 - 4.5 - k * ((len - 7) / 2), 0.8, { bounce: 12, style: 'bumper', color: k % 2 ? 0x19f0ff : 0xff2bd6 });
  // Side-pushing belts drift you off the outer lanes, so bots stick to the slower inner lane there.
  const pool = side ? [1, 2] : [0, 1, 2, 3];
  const slow = pool.reduce((a, b) => (speeds[b] < speeds[a] ? b : a), pool[0]);
  const xs = -RACE_W + lw * (slow + 0.5);
  wp(S, xs, z0 - 1);
  wp(S, xs, z1 + 1.5);
  S.z = z1;
}

function segDiscs(S: Seg): void {
  const { A, rng } = S;
  const n = rng.int(3, 4);
  const y = S.y;
  let z = S.z;
  let side: number = rng.sign();
  let prev: { x: number; z: number; r: number } | null = null;
  for (let i = 0; i < n; i++) {
    const r = rng.range(3, 3.7);
    const gap = rng.range(1.0, 1.7);
    const cx = side * rng.range(1.2, 2.4);
    side = -side;
    // Edge-to-edge gap measured along the line between centres (the discs zig-zag sideways).
    const cz: number = prev ? prev.z - Math.sqrt(Math.max(0, (prev.r + gap + r) ** 2 - (cx - prev.x) ** 2)) : z - gap - r;
    prev = { x: cx, z: cz, r };
    const w = rng.range(0.7, 1.25) * rng.sign();
    const d = A.floorCyl(cx, y, cz, r, 0.5, { style: 'platform', color: i % 2 ? 0x8a5bff : 0x3b8bff, tag: 'disc' });
    A.move(d, (t) => ({ yaw: w * t }));
    if (rng.chance(0.55)) {
      const br = r - 1.1;
      const ph = rng.range(0, Math.PI * 2);
      const b = A.sphere(cx, y + 0.25, cz, 0.7, { bounce: 11, style: 'bumper', color: 0xff2bd6 });
      A.move(b, (t) => ({ x: cx + br * Math.sin(w * t + ph), z: cz + br * Math.cos(w * t + ph) }));
    }
    wp(S, cx, cz, { k: 'hop', id: d.id });
    z = cz - r;
  }
  S.z = z - 1.3;
}

function segBumpers(S: Seg): void {
  const { A, rng } = S;
  const len = rng.int(16, 19);
  const z0 = S.z, z1 = z0 - len, y = S.y;
  floor(S, z0, z1);
  // Pinball table: rails keep most bumps on the table.
  for (const sx of [-1, 1]) A.box(sx * (RACE_W + 0.2), y + 0.45, (z0 + z1) / 2, 0.2, 0.45, len / 2 - 1.5, { style: 'rim', color: 0xff8a00 });
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    const rz = z0 - 3 - r * ((len - 6) / (rows - 1));
    const off = r % 2 ? 0 : 2;
    for (let x = -4 + off; x <= 4; x += 4) A.sphere(x, y, rz, 0.95, { bounce: 10, style: 'bumper', color: r % 2 ? 0x19f0ff : 0xff2bd6 });
  }
  const pushers = [z0 - 3 - (len - 6) * 0.25, z0 - 3 - (len - 6) * 0.75];
  pushers.forEach((pz, i) => {
    const w = rng.range(1.1, 1.6);
    const ph = rng.range(0, Math.PI * 2) + i * Math.PI;
    const c = A.box(0, y + 0.7, pz, 1.4, 0.7, 0.45, { bounce: 9, style: 'bumper', color: 0xff8a00, tag: 'pusher' });
    A.move(c, (t) => ({ x: 4.4 * Math.sin(w * t + ph) }));
  });
  wp(S, 0, z0 - 1);
  wp(S, 2, z0 - 3 - (len - 6) * 0.5, { alt: -2 });
  wp(S, 0, z1 + 1);
  S.z = z1;
}

function beam(A: ArenaBuilder, x0: number, z0: number, x1: number, z1: number, y: number, hw: number, color: number): Collider {
  const dx = x1 - x0, dz = z1 - z0;
  const L = Math.hypot(dx, dz);
  return A.box((x0 + x1) / 2, y - 0.3, (z0 + z1) / 2, hw, 0.3, L / 2 + 0.2, { yaw: Math.atan2(dx, dz), style: 'platform', color });
}

function segBridge(S: Seg): void {
  const { A, rng } = S;
  const len = rng.int(15, 19);
  const z0 = S.z, z1 = z0 - len, y = S.y;
  const two = rng.chance(0.6);
  const zs = [z0, z0 - len / 3, z0 - (2 * len) / 3, z1];
  const routes: number[][] = [];
  if (two) {
    routes.push([-3.5, -5, -2, -3.5], [3.5, 5, 2, 3.5]);
  } else {
    const a = rng.sign();
    routes.push([0, a * 3.5, -a * 3.5, 0]);
  }
  const hw = 0.75;
  routes.forEach((xs, ri) => {
    for (let i = 0; i < 3; i++) beam(A, xs[i], zs[i], xs[i + 1], zs[i + 1], y, hw, ri ? 0xff8a00 : 0xffd23f);
    for (let i = 1; i < 3; i++) A.floorBox(xs[i], y, zs[i], 1.1, 1.1, 0.6, { style: 'platform', color: 0x2a1f5c });
  });
  if (!two) {
    const zm = (zs[1] + zs[2]) / 2;
    const w = rng.range(1.2, 1.7);
    const b = A.sphere(0, y + 0.55, zm, 0.75, { bounce: 10, style: 'bumper', color: 0xff2bd6 });
    A.move(b, (t) => ({ x: 4.5 * Math.sin(w * t) }));
  }
  const r0 = routes[0], r1 = routes[1];
  for (let i = 1; i < 4; i++) wp(S, r0[i], zs[i] + (i === 3 ? -0.6 : 0), r1 ? { alt: r1[i], n: 1 } : { n: 1 });
  S.z = z1;
}

function segVanish(S: Seg): void {
  const { A, rng } = S;
  const rows = rng.int(4, 6);
  const rise = S.y < 7 && rng.chance(0.65) ? 0.85 : 0;
  let z = S.z;
  const per = rng.range(3.6, 4.4);
  for (let r = 0; r < rows; r++) {
    S.y += rise;
    const cz = z - 1.3 - 1.3;
    const ids: number[] = [];
    for (let c = -1; c <= 1; c++) {
      const b = A.floorBox(c * 4, S.y, cz, 1.3, 1.3, 0.4, { toggle: true, style: 'platform', color: 0xffb36b, tag: 'vanish' });
      S.D.vanish.push({ id: b.id, per, on: per * 0.62, warn: 0.75, ph: (r * 0.85 + (c + 1) * 1.37) % per });
      ids.push(b.id);
    }
    wp(S, 0, cz, { k: 'vanish', ids });
    z = cz - 1.3;
  }
  S.z = z - 1.3;
}

function segGears(S: Seg): void {
  const { A, rng } = S;
  const rowsN = rng.int(1, 2);
  const len = rowsN === 1 ? 10 : 16;
  const z0 = S.z, z1 = z0 - len, y = S.y;
  floor(S, z0, z1);
  const w = rng.range(1.0, 1.5);
  for (let r = 0; r < rowsN; r++) {
    const zc = rowsN === 1 ? (z0 + z1) / 2 : z0 - 4.5 - r * 7;
    for (let k = -1; k <= 1; k++) {
      const cx = k * 4;
      // Neighbours counter-rotate 45° out of phase, so their arms mesh like gears.
      const s = k === 0 ? 1 : -1;
      const ph = (k + 1) * (Math.PI / 4) + r * 0.6;
      A.cyl(cx, y + 0.85, zc, 0.45, 0.85, { style: 'neon', color: 0xffd23f });
      for (let a = 0; a < 2; a++) {
        const arm = A.box(cx, y + 0.6, zc, 2.0, 0.6, 0.18, { style: 'hazard', color: 0xff8a00, bounce: 6, tag: 'gear' });
        A.move(arm, (t) => ({ yaw: ph + (a * Math.PI) / 2 + s * w * t }));
        S.D.bars.push(arm.id);
      }
    }
    wp(S, 2, zc + 2.6, { alt: -2 });
    wp(S, 2, zc - 2.6, { alt: -2 });
  }
  wp(S, 0, z1 + 1);
  S.z = z1;
}

function segSlide(S: Seg): void {
  const { A, rng } = S;
  const drop = Math.min(S.y, rng.range(3.5, 5));
  const len = rng.int(14, 17);
  const z0 = S.z, z1 = z0 - len, y0 = S.y, y1 = y0 - drop;
  const alpha = Math.atan2(drop, len);
  const hy = 0.4;
  const L = Math.hypot(len, drop);
  const zm = (z0 + z1) / 2, ym = (y0 + y1) / 2;
  // Box centre sits one half-thickness below the sloped top surface.
  A.box(0, ym - hy * Math.cos(alpha), zm + hy * Math.sin(alpha), RACE_W, hy, L / 2, { pitch: -alpha, ice: true, style: 'ice', color: 0xbff2ff });
  const yAt = (z: number) => y0 + ((z - z0) / (z1 - z0)) * (y1 - y0);
  for (let k = 0; k < 4; k++) {
    const z = z0 - 3 - k * ((len - 5) / 3);
    A.sphere(rng.range(-4, 4), yAt(z), z, 0.75, { bounce: 10, style: 'bumper', color: k % 2 ? 0x19f0ff : 0xff2bd6 });
  }
  for (const sx of [-1, 1]) {
    const zr0 = z0 - len * 0.2, zr1 = z0 - len * 0.8;
    const zr = (zr0 + zr1) / 2;
    A.box(sx * (RACE_W + 0.15), yAt(zr) + 0.3, zr, 0.15, 0.3, (zr0 - zr1) / 2 / Math.cos(alpha), { pitch: -alpha, style: 'rim', color: 0x19f0ff });
  }
  wp(S, 0, z0 - 1);
  S.y = y1;
  wp(S, 0, z1 + 0.5);
  S.z = z1;
}

const SEGS: Record<string, (S: Seg) => void> = {
  sweep: segSweep,
  hammer: segHammer,
  movers: segMovers,
  pads: segPads,
  conveyor: segConveyor,
  discs: segDiscs,
  bumpers: segBumpers,
  bridge: segBridge,
  vanish: segVanish,
  gears: segGears,
  slide: segSlide,
};

const WEIGHTS: Record<string, number> = { sweep: 1.2, hammer: 1.1, movers: 1, pads: 1, conveyor: 0.9, discs: 1, bumpers: 1, bridge: 1, vanish: 0.9, gears: 1, slide: 2.6 };

function arch(A: ArenaBuilder, z: number, y: number, color: number, style = 'neon', hw = 6.4, h = 5.2): void {
  A.cyl(-hw, y + h / 2, z, 0.3, h / 2, { style, color });
  A.cyl(hw, y + h / 2, z, 0.3, h / 2, { style, color });
  A.box(0, y + h + 0.2, z, hw + 0.3, 0.3, 0.3, { style, color });
}

/** 0 at the start line, 1 at the finish line. */
export function raceProgress(D: RaceData, z: number): number {
  const p = (D.startZ - z) / (D.startZ - D.finishZ);
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

export const race: GameDef = {
  id: 'race',
  name: 'Неоновый Забег',
  icon: '🏁',
  mode: 'race',
  duration: 120,
  minPlayers: 1,
  music: 'race',
  ready: true,
  desc: 'Добеги до финиша через безумную полосу препятствий',
  rules: ['Беги к финишу, прыгай через пропасти', 'Упал — вернёшься на чекпойнт', 'Чем раньше финиш — тем больше очков'],
  controls: ['Пробел — прыжок', 'Shift — рывок', 'ЛКМ — толкнуть соперника'],
  createArena(o) {
    const rng = new Rng((o.seed ^ 0x7ace) >>> 0);
    const A = new ArenaBuilder('race');
    A.sky = rng.pick(['nebula_purple', 'nebula_sunset', 'deep_blue']);
    const P = physFor(o.mutators);
    const D: RaceData = {
      checkpoints: [],
      path: [],
      vanish: [],
      segs: [],
      bars: [],
      hammers: [],
      conveyors: [],
      startZ: 0,
      finishZ: 0,
      finishY: 0,
      finish: { x: 0, y: 0, z: 0 },
      minY: 0,
      maxY: 0,
      gate: 0,
    };
    // Pads scale with gravity mutators so their apex height stays the same.
    const S: Seg = { A, rng, z: -4, y: 0, path: D.path, D, padK: Math.sqrt(P.gravity / 28), gk: Math.sqrt(28 / P.gravity), n: 0 };

    // Start pen with rails and a glass gate that drops at GO.
    A.floorBox(0, 0, 3, RACE_W + 1, 7, 0.8, { style: 'stage', color: 0x2a1f5c });
    for (const sx of [-1, 1]) A.box(sx * (RACE_W + 1.15), 0.45, 3, 0.15, 0.45, 7, { style: 'rim', color: 0xff2bd6 });
    A.box(0, 0.45, 10.15, RACE_W + 1.3, 0.45, 0.15, { style: 'rim', color: 0xff2bd6 });
    D.gate = A.box(0, 1.6, -3.7, RACE_W + 1, 1.6, 0.12, { toggle: true, style: 'glass', color: 0x19f0ff, tag: 'gate' }).id;
    arch(A, -3.7, 0, 0xff2bd6, 'neon', RACE_W + 1.3, 5.6);
    A.deco('race_sign', 0, 6.6, -3.7, 0, 1, { text: 'СТАРТ', color: '#ff2bd6' });
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) A.spawn(-4.5 + c * 3, 1.2, 8 - r * 2.4);
    D.checkpoints.push({ x: 0, y: 0, z: 3, zl: 10 });
    D.startZ = -3.7;
    wp(S, 0, -3);

    // Choose segments.
    const N = rng.int(8, 11);
    const chosen: string[] = [];
    let dyn = 2;
    let y = 0;
    for (let i = 0; i < N; i++) {
      const prev = chosen[chosen.length - 1];
      const cands = Object.keys(SEGS).filter((k) => {
        if (k === prev) return false;
        if (dyn + DYN_COST[k] > DYN_BUDGET) return false;
        if (k === 'slide' && y < 3.4) return false;
        if (k === 'vanish' && y > 7) return false;
        if (chosen.filter((c) => c === k).length >= 2) return false;
        return true;
      });
      const k = rng.weighted(cands.length ? cands : ['conveyor'], (c) => WEIGHTS[c]);
      chosen.push(k);
      dyn += DYN_COST[k];
      if (k === 'vanish') y += 3.4;
      if (k === 'pads') y += 1.3;
      if (k === 'slide') y = Math.max(0, y - 4.2);
    }

    let sinceCp = 0;
    chosen.forEach((k, i) => {
      S.n = i;
      const z0 = S.z, y0 = S.y;
      SEGS[k](S);
      D.segs.push({ type: k, name: RACE_SEG_NAMES[k], z0, z1: S.z, y0, y1: S.y });
      D.minY = Math.min(D.minY, S.y, y0);
      D.maxY = Math.max(D.maxY, S.y, y0);
      A.deco('race_sign', 0, y0 + 4.2, z0 - 0.5, 0, 0.6, { text: RACE_SEG_NAMES[k], color: '#19f0ff', small: 1 });
      sinceCp++;
      const last = i === chosen.length - 1;
      const cp = !last && (sinceCp >= 3 || (sinceCp >= 2 && rng.chance(0.55)));
      // connector / checkpoint platform
      const len = cp ? 7 : 3.5;
      S.n = i + 1;
      floor(S, S.z, S.z - len, { color: cp ? 0x2b2060 : FLOOR_COLORS[(i + 1) % 3] });
      if (cp) {
        sinceCp = 0;
        const zl = S.z - 1.6;
        arch(A, zl, S.y, 0xb6ff3b);
        D.checkpoints.push({ x: 0, y: S.y, z: S.z - 4.6, zl });
        A.deco('race_cp', 0, S.y + 6.3, zl, 0, 1, { n: D.checkpoints.length - 1 });
      }
      wp(S, 0, S.z - len / 2);
      S.z -= len;
    });

    // Finish plaza.
    const fz = S.z, fy = S.y;
    A.floorBox(0, fy, fz - 11, 9, 11, 0.8, { style: 'stage', color: 0x3b1f7a, tag: 'finish_floor' });
    for (const sx of [-1, 1]) A.box(sx * 9.15, fy + 0.45, fz - 12, 0.15, 0.45, 10, { style: 'rim', color: 0xffd23f });
    A.box(0, fy + 0.45, fz - 22.15, 9.3, 0.45, 0.15, { style: 'rim', color: 0xffd23f });
    const lineZ = fz - 1.6;
    A.cyl(-7.6, fy + 3.4, lineZ, 0.45, 3.4, { style: 'gold', color: 0xffd23f });
    A.cyl(7.6, fy + 3.4, lineZ, 0.45, 3.4, { style: 'gold', color: 0xffd23f });
    A.box(0, fy + 7.1, lineZ, 8.1, 0.45, 0.45, { style: 'gold', color: 0xffd23f });
    A.box(0, fy + 2.5, lineZ, 7.2, 2.5, 1.0, { trigger: true, tag: 'finish', style: 'zone', color: 0xffd23f });
    A.deco('race_sign', 0, fy + 8.4, lineZ, 0, 1.3, { text: 'ФИНИШ', color: '#ffd23f', checker: 1 });
    A.deco('confetti_cannon', -8, fy, fz - 4, 0.4);
    A.deco('confetti_cannon', 8, fy, fz - 4, -0.4);
    A.floorCyl(0, fy + 0.35, fz - 15, 2.6, 0.35, { style: 'gold', color: 0xffd23f });
    A.floorCyl(0, fy + 0.7, fz - 15, 1.6, 0.35, { style: 'gold', color: 0xffe07a });
    wp(S, 0, fz - 6);
    D.finishZ = lineZ;
    D.finishY = fy;
    D.finish = { x: 0, y: fy, z: fz - 11 };
    D.minY = Math.min(D.minY, fy);
    D.maxY = Math.max(D.maxY, fy);

    A.data = D;
    A.killY = D.minY - 14;
    A.center = { x: 0, y: 0, z: (D.startZ + D.finishZ) / 2 };
    A.radius = Math.max(20, (D.startZ - D.finishZ) / 2 + 10);
    A.camIntro = {
      from: { x: 22, y: D.maxY + 26, z: D.finishZ - 12 },
      to: { x: 9, y: 9, z: 18 },
      look: { x: 0, y: 1, z: -18 },
    };
    return A.build();
  },
};
