// Deterministic arena description shared by server (simulation) and client (visuals).

import { type V3, angleDiff, qFromYPR, v3 } from './math';
import { type Collider, type Shape, makeCollider } from './physics';

export interface Pose {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
}
/** Absolute pose of a kinematic collider at arena time t (seconds since play start; negative before). */
export type Motion = (t: number) => Pose;

/** Non-colliding decoration hint for the client (screens, billboards, stands, lights…). */
export interface Decor {
  kind: string;
  pos: V3;
  yaw?: number;
  scale?: number;
  data?: Record<string, unknown>;
}

export interface Arena {
  id: string;
  colliders: Collider[];
  byId: Map<number, Collider>;
  byTag(tag: string): Collider[];
  spawns: V3[];
  killY: number;
  center: V3;
  radius: number;
  sky: string;
  decor: Decor[];
  camIntro?: { from: V3; to: V3; look: V3 };
  /** Update kinematic colliders for arena time t. */
  update(t: number): void;
  /** Free-form game data computed at build time (checkpoints, grid sizes…). */
  data: Record<string, any>;
}

export type ColOpts = Partial<Omit<Collider, 'id' | 'shape' | 'pos' | 'half' | 'rot' | 'bound'>> & {
  yaw?: number;
  pitch?: number;
  roll?: number;
};

const H = 1 / 60;

export class ArenaBuilder {
  cols: Collider[] = [];
  motions: { c: Collider; fn: Motion; base: Required<Pose> }[] = [];
  spawns: V3[] = [];
  decor: Decor[] = [];
  data: Record<string, any> = {};
  killY = -20;
  center: V3 = v3();
  radius = 20;
  sky = 'nebula_purple';
  camIntro?: { from: V3; to: V3; look: V3 };
  private nextId = 1;

  constructor(public readonly arenaId: string) {}

  add(shape: Shape, pos: V3, half: V3, o: ColOpts = {}): Collider {
    const { yaw = 0, pitch = 0, roll = 0, ...rest } = o;
    const c = makeCollider({ id: this.nextId++, shape, pos: { ...pos }, half: { ...half }, rot: qFromYPR(yaw, pitch, roll), ...rest });
    (c as Collider & { _ypr?: number[] })._ypr = [yaw, pitch, roll];
    this.cols.push(c);
    return c;
  }
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, o?: ColOpts): Collider {
    return this.add('box', { x, y, z }, { x: hx, y: hy, z: hz }, o);
  }
  cyl(x: number, y: number, z: number, r: number, hh: number, o?: ColOpts): Collider {
    return this.add('cyl', { x, y, z }, { x: r, y: hh, z: r }, o);
  }
  sphere(x: number, y: number, z: number, r: number, o?: ColOpts): Collider {
    return this.add('sphere', { x, y, z }, { x: r, y: r, z: r }, o);
  }
  /** Box slab whose top surface is at y = top. */
  floorBox(x: number, top: number, z: number, hx: number, hz: number, thick = 0.5, o?: ColOpts): Collider {
    return this.box(x, top - thick, z, hx, thick, hz, o);
  }
  /** Cylinder slab whose top surface is at y = top. */
  floorCyl(x: number, top: number, z: number, r: number, thick = 0.5, o?: ColOpts): Collider {
    return this.cyl(x, top - thick, z, r, thick, o);
  }
  /** Make a collider kinematic, driven by an absolute-pose motion function. */
  move(c: Collider, fn: Motion): Collider {
    const ypr = (c as Collider & { _ypr?: number[] })._ypr || [0, 0, 0];
    c.kinematic = true;
    this.motions.push({ c, fn, base: { x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: ypr[0], pitch: ypr[1], roll: ypr[2] } });
    return c;
  }
  spawn(x: number, y: number, z: number): this {
    this.spawns.push({ x, y, z });
    return this;
  }
  spawnCircle(n: number, r: number, y: number, cx = 0, cz = 0, phase = 0): this {
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * Math.PI * 2;
      this.spawns.push({ x: cx + Math.sin(a) * r, y, z: cz + Math.cos(a) * r });
    }
    return this;
  }
  deco(kind: string, x: number, y: number, z: number, yaw = 0, scale = 1, data?: Record<string, unknown>): this {
    this.decor.push({ kind, pos: { x, y, z }, yaw, scale, data });
    return this;
  }

  build(): Arena {
    const cols = this.cols;
    const motions = this.motions;
    const byId = new Map(cols.map((c) => [c.id, c]));
    const tagCache = new Map<string, Collider[]>();
    const arena: Arena = {
      id: this.arenaId,
      colliders: cols,
      byId,
      byTag(tag: string) {
        let l = tagCache.get(tag);
        if (!l) {
          l = cols.filter((c) => c.tag === tag);
          tagCache.set(tag, l);
        }
        return l;
      },
      spawns: this.spawns.length ? this.spawns : [v3(0, 2, 0)],
      killY: this.killY,
      center: this.center,
      radius: this.radius,
      sky: this.sky,
      decor: this.decor,
      camIntro: this.camIntro,
      data: this.data,
      update(t: number) {
        for (const m of motions) {
          const p1 = m.fn(t);
          const p0 = m.fn(t - H);
          const b = m.base;
          const c = m.c;
          const x1 = p1.x ?? b.x, y1 = p1.y ?? b.y, z1 = p1.z ?? b.z;
          c.vel.x = (x1 - (p0.x ?? b.x)) / H;
          c.vel.y = (y1 - (p0.y ?? b.y)) / H;
          c.vel.z = (z1 - (p0.z ?? b.z)) / H;
          c.pos.x = x1;
          c.pos.y = y1;
          c.pos.z = z1;
          const yaw1 = p1.yaw ?? b.yaw;
          c.angY = angleDiff(p0.yaw ?? b.yaw, yaw1) / H;
          c.rot = qFromYPR(yaw1, p1.pitch ?? b.pitch, p1.roll ?? b.roll);
        }
      },
    };
    arena.update(0);
    return arena;
  }
}

/** Hex grid helper: axial coordinates within radius → world XZ (pointy-top spacing). */
export function hexGrid(radius: number, size: number): { q: number; r: number; x: number; z: number }[] {
  const out: { q: number; r: number; x: number; z: number }[] = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) {
      const x = size * Math.sqrt(3) * (q + r / 2);
      const z = size * 1.5 * r;
      out.push({ q, r, x, z });
    }
  }
  return out;
}
