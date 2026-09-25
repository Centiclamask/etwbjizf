// «Лифт в Космос» — double-helix tower of platforms around a space-elevator cable; plasma rises from below.

import { ArenaBuilder, type Motion } from '../arena';
import { physFor } from '../mutators';
import type { Collider } from '../physics';
import { Rng } from '../rng';
import type { GameDef } from './types';

export const TOWER = {
  /** Summit height (top of the golden disc). */
  top: 120,
  colR: 2.6,
  /** Spiral radius of platform centres. */
  R: 7.6,
  summitR: 5.9,
  /** Carousel ring radius (outside the spiral). */
  orbitR: 11.4,
  plasmaR: 42,
  plasmaHalf: 45,
};

/** Plasma surface height at arena time t: slow start, then accelerating (covers the summit at ~118 s). */
export function towerPlasmaY(t: number): number {
  const u = Math.max(0, t);
  return -6 + 0.3 * u + 0.0065 * u * u;
}

export type TowerKind = 'floor' | 'step' | 'mover' | 'orbit' | 'pad' | 'land' | 'elev' | 'vanish' | 'ice' | 'cannon' | 'rest' | 'summit';

export interface TowerNode {
  /** Collider id. */
  id: number;
  k: TowerKind;
  route: number;
  /** Top centre at t = 0. */
  x: number;
  y: number;
  z: number;
  r: number;
}
export interface TowerMarker {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  big?: 1;
}
export interface TowerData {
  nodes: TowerNode[];
  /** Node indices per route, bottom to top. Carousel platforms are listed in both routes. */
  routes: number[][];
  /** Crumbling platforms (collider ids). */
  vanish: number[];
  /** Low rotating bars on rest platforms (bots jump them). */
  bars: number[];
  markers: TowerMarker[];
  sections: { k: string; y0: number; y1: number }[];
  plasmaId: number;
  summitId: number;
  floorId: number;
  columnId: number;
  top: number;
}

export const TOWER_SECTION_NAMES: Record<string, string> = {
  steps: 'Ступеньки',
  movers: 'Качели',
  orbit: 'Карусель',
  pads: 'Батуты',
  elev: 'Лифт',
  vanish: 'Исчезайки',
  ice: 'Лёд',
  cannon: 'Пушка',
};

const ROUTE_EDGE = [0xff2bd6, 0x19f0ff];
const ROUTE_BASE = [0x2e1a5c, 0x1a2c5c];

interface Spec {
  k: TowerKind;
  th: number;
  rad: number;
  /** Top height. */
  y: number;
  r: number;
  box?: boolean;
  color?: number;
  style?: string;
  move?: 'radial' | 'bob' | 'elev';
  amp?: number;
  w?: number;
  ph?: number;
  pad?: number;
  /** Cannon: index of the landing spec + flight time. */
  to?: number;
  T?: number;
  ice?: boolean;
  bar?: boolean;
}

const polar = (th: number, rad: number) => ({ x: Math.sin(th) * rad, z: Math.cos(th) * rad });

/** Angle step so that two platform centres (radii r1, r2 from the axis) are `dc` apart horizontally. */
function angleFor(r1: number, r2: number, dc: number): number {
  const c = (r1 * r1 + r2 * r2 - dc * dc) / (2 * r1 * r2);
  return Math.acos(Math.max(-1, Math.min(1, c)));
}

export const tower: GameDef = {
  id: 'tower',
  name: 'Лифт в Космос',
  icon: '🗼',
  mode: 'race',
  duration: 120,
  minPlayers: 1,
  music: 'race',
  ready: true,
  desc: 'Карабкайся вверх, пока снизу поднимается плазма',
  rules: ['Прыгай по платформам вверх по спирали', 'Касание плазмы — выбыл', 'Кто выше (или первым на вершине) — тот и победил'],
  controls: ['Пробел — прыжок', 'Shift — рывок', 'ЛКМ — столкнуть соперника'],
  createArena(o) {
    const rng = new Rng((o.seed ^ 0x70e7) >>> 0);
    const A = new ArenaBuilder('tower');
    A.sky = rng.pick(['deep_blue', 'nebula_teal', 'nebula_purple']);
    const P = physFor(o.mutators);
    const g = P.gravity;
    // Keep jumps comfortable under gravity mutators: rises scale with the real jump apex.
    const apex = (P.jumpVel * P.jumpVel) / (2 * g);
    const maxRise = Math.min(1.35, apex * 0.68);
    const padK = Math.sqrt(g / 28);
    const T = TOWER;
    const D: TowerData = { nodes: [], routes: [[], []], vanish: [], bars: [], markers: [], sections: [], plasmaId: 0, summitId: 0, floorId: 0, columnId: 0, top: T.top };

    // ------------------------------------------------------------ base, cable, summit, plasma
    D.floorId = A.floorCyl(0, 0, 0, 12.5, 1, { style: 'arena', color: 0x2a1f5c, tag: 'floor' }).id;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      A.box(Math.sin(a) * 12.6, 0.2, Math.cos(a) * 12.6, 2.4, 0.2, 0.25, { yaw: a, style: 'rim', color: 0xff8a00 });
    }
    D.columnId = A.cyl(0, (T.top - 60) / 2, 0, T.colR, (T.top + 60) / 2, { hidden: true, tag: 'column', color: 0x1e1b3a }).id;
    D.summitId = A.floorCyl(0, T.top, 0, T.summitR, 0.6, { style: 'gold', color: 0xffd23f, tag: 'summit' }).id;
    A.cyl(0, T.top + 2, 0, T.summitR - 0.2, 2, { trigger: true, tag: 'top', style: 'invisible' });
    const plasma = A.cyl(0, towerPlasmaY(0) - T.plasmaHalf, 0, T.plasmaR, T.plasmaHalf, { kill: true, hidden: true, style: 'kill', color: 0xff3d8a, tag: 'plasma' });
    A.move(plasma, (t) => ({ y: towerPlasmaY(t) - T.plasmaHalf }));
    D.plasmaId = plasma.id;

    // ------------------------------------------------------------ route layout (route 1 = route 0 rotated by π)
    const specs: Spec[] = [];
    const orbits: { y: number; w: number; ph: number }[] = [];
    let th = 0;
    let y = 0;
    let prev = { rad: T.R, r: 3.2 };
    let dyn = 1;
    const DYN_BUDGET = 74;
    const push = (s: Spec) => {
      specs.push(s);
      prev = { rad: s.rad, r: s.r };
      th = s.th;
      y = s.y;
    };
    /** Next platform along the spiral: gap edge-to-edge, rise, own radius, radial jitter. */
    const next = (k: TowerKind, gap: number, rise: number, r: number, extra: Partial<Spec> = {}, rad = T.R + rng.range(-0.5, 0.5)) => {
      const dth = angleFor(prev.rad, rad, prev.r + gap + r);
      push({ k, th: th + dth, rad, y: y + rise, r, ...extra });
    };
    const diff = () => Math.min(1, y / T.top);
    const stepRise = () => Math.min(maxRise, rng.range(0.8, 1.1) + 0.25 * diff());
    const stepGap = () => rng.range(0.8, 1.3) + 0.7 * diff();

    const sections: Record<string, () => void> = {
      steps() {
        const n = rng.int(4, 6);
        for (let i = 0; i < n; i++) next('step', stepGap(), stepRise(), rng.range(1.15, 1.45) - 0.2 * diff(), { box: rng.chance(0.3) });
      },
      movers() {
        const n = rng.int(3, 4);
        for (let i = 0; i < n; i++) {
          const radial = rng.chance(0.6);
          next('mover', rng.range(0.9, 1.2), Math.min(maxRise, rng.range(0.8, 1.05)), 1.4, {
            move: radial ? 'radial' : 'bob',
            amp: radial ? rng.range(1.1, 1.6) : rng.range(0.45, 0.7),
            w: (Math.PI * 2) / rng.range(3.4, 4.8),
            ph: rng.range(0, Math.PI * 2),
            color: radial ? 0x19f0ff : 0x3bff8a,
          });
        }
        dyn += n * 2;
      },
      orbit() {
        // Entry ledge on the outside of the spiral, carousel ring further out, exit ledge ahead.
        next('step', stepGap(), stepRise(), 1.25, {}, 8.3);
        const yo = y + Math.min(maxRise, 1.0);
        const w = rng.range(0.34, 0.44) * rng.sign();
        orbits.push({ y: yo, w, ph: rng.range(0, Math.PI * 2) });
        const dir = 1;
        push({ k: 'orbit', th: th + dir * 0.0001, rad: T.orbitR, y: yo, r: 1.45 });
        th = th + 1.35;
        y = yo;
        prev = { rad: 8.3, r: 1.25 };
        push({ k: 'step', th, rad: 8.3, y: yo + Math.min(maxRise, 1.0), r: 1.3 });
        dyn += 4;
      },
      pads() {
        const n = rng.int(2, 3);
        for (let i = 0; i < n; i++) {
          next('pad', stepGap(), Math.min(maxRise, rng.range(0.3, 0.6)), 1.25, { pad: 17 * padK });
          // Landing ledge right next to the pad (never above it) — the bounce apex is ~5 m.
          next('land', 0.35, rng.range(3.5, 4.0), 1.35);
        }
      },
      elev() {
        next('elev', 0.9, 0.15, 1.4, { box: true, move: 'elev', amp: rng.range(6, 7.5), w: (Math.PI * 2) / rng.range(6, 7.5), ph: rng.range(0, Math.PI * 2), color: 0xffd23f });
        const e = specs[specs.length - 1];
        // Exit ledge beside the top of the elevator shaft.
        y = e.y + (e.amp || 6) - 0.25;
        next('step', 0.7, 0, 1.35);
        y = specs[specs.length - 1].y;
        dyn += 2;
      },
      vanish() {
        const n = rng.int(4, 5);
        for (let i = 0; i < n; i++) next('vanish', stepGap(), stepRise(), 1.3, { color: 0xffb36b });
        dyn += n * 2;
      },
      ice() {
        const n = rng.int(3, 4);
        for (let i = 0; i < n; i++) next('ice', stepGap() * 0.9, Math.min(maxRise, rng.range(0.6, 0.9)), 1.55, { ice: true, style: 'ice', color: 0xbff2ff });
      },
      cannon() {
        next('cannon', stepGap(), Math.min(maxRise, 0.5), 1.15, { color: 0xff8a00 });
        const ci = specs.length - 1;
        next('rest', 0, rng.range(9.5, 11), 2.3, {}, T.R);
        // Landing is ~0.9 rad further along the spiral (instead of right next to the pad).
        const land = specs[specs.length - 1];
        land.th = specs[ci].th + 0.95;
        th = land.th;
        specs[ci].to = specs.length - 1;
        specs[ci].T = 1.15 * Math.sqrt(28 / g);
      },
    };
    const WEIGHTS: Record<string, number> = { steps: 1.2, movers: 1, orbit: 0.8, pads: 1.1, elev: 0.9, vanish: 0.9, ice: 0.6, cannon: 0.8 };
    const COST: Record<string, number> = { steps: 0, movers: 8, orbit: 4, pads: 0, elev: 2, vanish: 10, ice: 0, cannon: 0 };

    // First step off the floor, then sections separated by rest platforms.
    push({ k: 'step', th: 0, rad: T.R, y: 1.0, r: 1.5 });
    const chosen: string[] = [];
    let restN = 0;
    while (y < T.top - 9) {
      const last = chosen[chosen.length - 1];
      const cands = Object.keys(sections).filter((k) => {
        if (k === last) return false;
        if (dyn + COST[k] > DYN_BUDGET) return false;
        if (chosen.length < 1 && k !== 'steps' && k !== 'pads') return false;
        if (k === 'cannon' && y > T.top - 22) return false;
        if (chosen.filter((c) => c === k).length >= 3) return false;
        return true;
      });
      const k = rng.weighted(cands.length ? cands : ['steps'], (c) => WEIGHTS[c]);
      chosen.push(k);
      const y0 = y;
      const sIdx = specs.length;
      sections[k]();
      D.sections.push({ k, y0, y1: y });
      // Section sign on the first platform of the section.
      const fs = specs[sIdx];
      if (fs) {
        const p = polar(fs.th, fs.rad + fs.r + 0.9);
        D.markers.push({ x: p.x, y: fs.y + 2.2, z: p.z, text: TOWER_SECTION_NAMES[k], color: '#19f0ff' });
      }
      if (k !== 'cannon') {
        restN++;
        const bar = y > 18 && dyn + 2 <= DYN_BUDGET && rng.chance(0.35);
        next('rest', stepGap(), stepRise(), 2.2, { bar });
        if (bar) dyn += 2;
      }
      const rs = specs[specs.length - 1];
      const mp = polar(rs.th, rs.rad + rs.r + 0.6);
      D.markers.push({ x: mp.x, y: rs.y + 3.2, z: mp.z, text: `${Math.round(rs.y)} м`, color: '#ffd23f', big: 1 });
    }
    // Final approach: steps up to just below the summit, last one hugging the golden disc.
    const need = T.top - 1.1 - y;
    const n = Math.max(1, Math.ceil(need / maxRise));
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      const r = 1.25;
      next('step', stepGap(), need / n, r, {}, last ? T.summitR + 0.65 + r : T.R);
    }

    // ------------------------------------------------------------ instantiate both routes
    const orbitIdx: number[] = [];
    for (let route = 0; route < 2; route++) {
      const off = route * Math.PI;
      const ids: number[] = [];
      specs.forEach((s, si) => {
        if (s.k === 'orbit') {
          ids.push(-1 - orbits.findIndex((ob) => Math.abs(ob.y - s.y) < 1e-6));
          return;
        }
        const p = polar(s.th + off, s.rad);
        const edge = ROUTE_EDGE[route];
        const base: Record<string, unknown> = { style: s.style || 'platform', color: s.color ?? ROUTE_BASE[route], data: { edge }, tag: s.k };
        if (s.ice) base.ice = true;
        let c: Collider;
        if (s.k === 'pad') c = A.floorCyl(p.x, s.y, p.z, s.r, 0.3, { pad: s.pad, style: 'pad', color: 0xb6ff3b, tag: 'pad' });
        else if (s.k === 'cannon') c = A.floorCyl(p.x, s.y, p.z, s.r, 0.3, { style: 'cannon', color: 0xff8a00, tag: 'cannon' });
        else if (s.k === 'vanish') c = A.floorCyl(p.x, s.y, p.z, s.r, 0.3, { ...base, toggle: true });
        else if (s.box) c = A.floorBox(p.x, s.y, p.z, s.r * 0.9, s.r * 0.9, 0.35, { ...base, yaw: s.th + off });
        else if (s.k === 'rest') c = A.floorCyl(p.x, s.y, p.z, s.r, 0.45, { ...base, color: route ? 0x24306e : 0x3b2470 });
        else c = A.floorCyl(p.x, s.y, p.z, s.r, 0.35, base);
        if (s.move) {
          const ph = (s.ph || 0) + route * Math.PI;
          const w = s.w || 1, amp = s.amp || 1;
          const bx = c.pos.x, by = c.pos.y, bz = c.pos.z;
          const ux = Math.sin(s.th + off), uz = Math.cos(s.th + off);
          let fn: Motion;
          if (s.move === 'radial') fn = (t) => ({ x: bx + ux * amp * Math.sin(w * t + ph), z: bz + uz * amp * Math.sin(w * t + ph) });
          else if (s.move === 'bob') fn = (t) => ({ y: by + amp * Math.sin(w * t + ph) });
          else fn = (t) => ({ y: by + (amp / 2) * (1 - Math.cos(w * t + ph)) });
          A.move(c, fn);
        }
        if (s.k === 'vanish') D.vanish.push(c.id);
        if (s.bar) {
          const bar = A.box(p.x, s.y + 0.55, p.z, s.r - 0.15, 0.2, 0.2, { style: 'hazard', color: 0xff4d3d, bounce: 7, tag: 'bar' });
          const w = rng.range(1.4, 2) * rng.sign();
          const ph = rng.range(0, Math.PI);
          A.move(bar, (t) => ({ yaw: ph + w * t }));
          D.bars.push(bar.id);
        }
        D.nodes.push({ id: c.id, k: s.k, route, x: c.pos.x, y: s.y, z: c.pos.z, r: s.r });
        ids.push(D.nodes.length - 1);
        void si;
      });
      D.routes[route] = ids;
    }
    // Carousel rings: four platforms each, shared by both routes (entries are 180° apart).
    orbits.forEach((ob, oi) => {
      const ring: number[] = [];
      for (let i = 0; i < 4; i++) {
        const a0 = ob.ph + (i * Math.PI) / 2;
        const p = polar(a0, T.orbitR);
        const c = A.floorCyl(p.x, ob.y, p.z, 1.45, 0.35, { style: 'platform', color: 0x8a5bff, data: { edge: 0xffd23f }, tag: 'orbit' });
        A.move(c, (t) => polar(a0 + ob.w * t, T.orbitR));
        D.nodes.push({ id: c.id, k: 'orbit', route: -1, x: p.x, y: ob.y, z: p.z, r: 1.45 });
        ring.push(D.nodes.length - 1);
      }
      orbitIdx[oi] = ring[0];
    });
    // Replace the carousel placeholders (-1 - ringIndex) by the first node of that ring (bots pick any of the four).
    for (const ids of D.routes) for (let i = 0; i < ids.length; i++) if (ids[i] < 0) ids[i] = orbitIdx[-1 - ids[i]];

    // Cannons: launch velocity towards their landing platform (per route).
    for (let route = 0; route < 2; route++) {
      const ids = D.routes[route];
      specs.forEach((s, si) => {
        if (s.k !== 'cannon' || s.to === undefined) return;
        const from = D.nodes[ids[si]], to = D.nodes[ids[s.to]];
        const c = A.cols.find((x) => x.id === from.id)!;
        const Tf = s.T || 1.15;
        const dx = to.x - from.x, dz = to.z - from.z, dy = to.y + 0.1 - from.y;
        c.launch = { x: dx / Tf, y: dy / Tf + (g * Tf) / 2, z: dz / Tf };
      });
    }

    // Decor: jumbotrons around the base and mid-height, spawn ring on the floor.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      A.deco('screen', Math.sin(a) * 30, 12 + (i % 2) * 40, Math.cos(a) * 30, a + Math.PI, 1.3, { slot: i });
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const r = i % 2 ? 5.2 : 9.6;
      A.spawn(Math.sin(a) * r, 1.2, Math.cos(a) * r);
    }

    A.data = D;
    A.killY = -30;
    A.center = { x: 0, y: 0, z: 0 };
    A.radius = 16;
    A.camIntro = { from: { x: 30, y: T.top + 26, z: 30 }, to: { x: 13, y: 8, z: 17 }, look: { x: 0, y: 14, z: 0 } };
    void restN;
    return A.build();
  },
};
