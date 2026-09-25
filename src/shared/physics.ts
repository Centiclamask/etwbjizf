// Character physics shared by the client (local player) and the server (bots).
// Players are spheres; the world is OBB boxes, vertical cylinders and spheres, some of them kinematic.

import { type Q4, type V3, clamp, qInvRotate, qRotate, qident, v3 } from './math';

export type Shape = 'box' | 'cyl' | 'sphere';

export interface Collider {
  id: number;
  shape: Shape;
  pos: V3;
  rot: Q4;
  /** box: half extents; cyl: x = radius, y = half height; sphere: x = radius */
  half: V3;
  enabled: boolean;
  kinematic: boolean;
  /** May be toggled at runtime (enabled flag) — the client keeps it as a separate mesh. */
  toggle?: boolean;
  vel: V3;
  /** Angular velocity around world +Y through pos (rad/s). */
  angY: number;
  bounce?: number;
  pad?: number;
  launch?: V3;
  conveyor?: V3;
  ice?: boolean;
  kill?: boolean;
  trigger?: boolean;
  tag?: string;
  data?: any;
  color?: number;
  /** Visual style hint for the client arena builder. */
  style?: string;
  /** Client must not auto-build a mesh (the game draws it itself). */
  hidden?: boolean;
  bound: number;
}

export function colliderBound(c: Collider): number {
  if (c.shape === 'box') return Math.hypot(c.half.x, c.half.y, c.half.z);
  if (c.shape === 'cyl') return Math.hypot(c.half.x, c.half.y);
  return c.half.x;
}

export function makeCollider(p: Partial<Collider> & { shape: Shape; id: number }): Collider {
  const c: Collider = {
    enabled: true,
    kinematic: false,
    pos: v3(),
    rot: qident(),
    half: v3(0.5, 0.5, 0.5),
    vel: v3(),
    angY: 0,
    bound: 1,
    ...p,
  };
  c.bound = colliderBound(c);
  return c;
}

export interface Contact {
  nx: number;
  ny: number;
  nz: number;
  depth: number;
  px: number;
  py: number;
  pz: number;
}

const _l = v3();
const _n = v3();
const _cp = v3();

export function sphereVsCollider(c: Collider, p: V3, r: number, out: Contact): boolean {
  const dx0 = p.x - c.pos.x, dy0 = p.y - c.pos.y, dz0 = p.z - c.pos.z;
  const reach = c.bound + r;
  if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > reach * reach) return false;
  if (c.shape === 'box') {
    _l.x = dx0; _l.y = dy0; _l.z = dz0;
    qInvRotate(c.rot, _l, _l);
    const hx = c.half.x, hy = c.half.y, hz = c.half.z;
    const cx = clamp(_l.x, -hx, hx), cy = clamp(_l.y, -hy, hy), cz = clamp(_l.z, -hz, hz);
    const dx = _l.x - cx, dy = _l.y - cy, dz = _l.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > 1e-10) {
      if (d2 >= r * r) return false;
      const d = Math.sqrt(d2);
      _n.x = dx / d; _n.y = dy / d; _n.z = dz / d;
      out.depth = r - d;
    } else {
      const px = hx - Math.abs(_l.x), py = hy - Math.abs(_l.y), pz = hz - Math.abs(_l.z);
      _n.x = 0; _n.y = 0; _n.z = 0;
      if (py <= px && py <= pz) {
        _n.y = _l.y >= 0 ? 1 : -1;
        out.depth = py + r;
      } else if (px <= pz) {
        _n.x = _l.x >= 0 ? 1 : -1;
        out.depth = px + r;
      } else {
        _n.z = _l.z >= 0 ? 1 : -1;
        out.depth = pz + r;
      }
    }
    qRotate(c.rot, _n, _n);
    _cp.x = cx; _cp.y = cy; _cp.z = cz;
    qRotate(c.rot, _cp, _cp);
    out.nx = _n.x; out.ny = _n.y; out.nz = _n.z;
    out.px = c.pos.x + _cp.x; out.py = c.pos.y + _cp.y; out.pz = c.pos.z + _cp.z;
    return true;
  }
  if (c.shape === 'cyl') {
    const R = c.half.x, H = c.half.y;
    const dr = Math.hypot(dx0, dz0);
    const ux = dr > 1e-8 ? dx0 / dr : 1, uz = dr > 1e-8 ? dz0 / dr : 0;
    const cr = Math.min(dr, R);
    const cy = clamp(dy0, -H, H);
    const cx = ux * cr, cz = uz * cr;
    const dx = dx0 - cx, dy = dy0 - cy, dz = dz0 - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > 1e-10) {
      if (d2 >= r * r) return false;
      const d = Math.sqrt(d2);
      out.nx = dx / d; out.ny = dy / d; out.nz = dz / d;
      out.depth = r - d;
    } else {
      const pr = R - dr, py = H - Math.abs(dy0);
      if (py < pr) {
        out.nx = 0; out.ny = dy0 >= 0 ? 1 : -1; out.nz = 0;
        out.depth = py + r;
      } else {
        out.nx = ux; out.ny = 0; out.nz = uz;
        out.depth = pr + r;
      }
    }
    out.px = c.pos.x + cx; out.py = c.pos.y + cy; out.pz = c.pos.z + cz;
    return true;
  }
  // sphere
  const R = c.half.x;
  const d = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0);
  if (d >= R + r) return false;
  if (d > 1e-8) {
    out.nx = dx0 / d; out.ny = dy0 / d; out.nz = dz0 / d;
  } else {
    out.nx = 0; out.ny = 1; out.nz = 0;
  }
  out.depth = R + r - d;
  out.px = c.pos.x + out.nx * R; out.py = c.pos.y + out.ny * R; out.pz = c.pos.z + out.nz * R;
  return true;
}

/** Velocity of a collider's surface at world point (px,py,pz). */
export function surfaceVel(c: Collider, px: number, pz: number, out: V3): V3 {
  out.x = c.vel.x + c.angY * (pz - c.pos.z);
  out.y = c.vel.y;
  out.z = c.vel.z - c.angY * (px - c.pos.x);
  return out;
}

/** Is point inside a collider volume (used for trigger zones). */
export function pointInCollider(c: Collider, p: V3, pad = 0): boolean {
  const dx = p.x - c.pos.x, dy = p.y - c.pos.y, dz = p.z - c.pos.z;
  if (c.shape === 'box') {
    _l.x = dx; _l.y = dy; _l.z = dz;
    qInvRotate(c.rot, _l, _l);
    return Math.abs(_l.x) <= c.half.x + pad && Math.abs(_l.y) <= c.half.y + pad && Math.abs(_l.z) <= c.half.z + pad;
  }
  if (c.shape === 'cyl') return Math.hypot(dx, dz) <= c.half.x + pad && Math.abs(dy) <= c.half.y + pad;
  return Math.hypot(dx, dy, dz) <= c.half.x + pad;
}

/**
 * Highest walkable surface under (x,z) at or below yTop. Returns -Infinity if none.
 * Used for bot edge detection and blob shadows.
 */
export function groundAt(cols: readonly Collider[], x: number, z: number, yTop: number, skipKill = true): number {
  let best = -Infinity;
  for (const c of cols) {
    if (!c.enabled || c.trigger || (skipKill && c.kill)) continue;
    const dx = x - c.pos.x, dz = z - c.pos.z;
    if (dx * dx + dz * dz > c.bound * c.bound) continue;
    let top = -Infinity;
    if (c.shape === 'cyl') {
      if (dx * dx + dz * dz <= c.half.x * c.half.x) top = c.pos.y + c.half.y;
    } else if (c.shape === 'sphere') {
      const d2 = dx * dx + dz * dz;
      if (d2 <= c.half.x * c.half.x) top = c.pos.y + Math.sqrt(c.half.x * c.half.x - d2);
    } else {
      top = rayDownBox(c, x, yTop + 0.01, z);
    }
    if (top <= yTop + 0.05 && top > best) best = top;
  }
  return best;
}

function rayDownBox(c: Collider, x: number, y: number, z: number): number {
  // Ray p(s) = (x, y - s, z) in local space; slab test.
  _l.x = x - c.pos.x; _l.y = y - c.pos.y; _l.z = z - c.pos.z;
  const o = qInvRotate(c.rot, _l, v3());
  const d = qInvRotate(c.rot, { x: 0, y: -1, z: 0 }, v3());
  let tmin = 0, tmax = 1e6;
  const axes: [number, number, number][] = [
    [o.x, d.x, c.half.x],
    [o.y, d.y, c.half.y],
    [o.z, d.z, c.half.z],
  ];
  for (const [oo, dd, h] of axes) {
    if (Math.abs(dd) < 1e-9) {
      if (oo < -h || oo > h) return -Infinity;
    } else {
      let t1 = (-h - oo) / dd, t2 = (h - oo) / dd;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -Infinity;
    }
  }
  return y - tmin;
}

// ---------------------------------------------------------------------------------------------
// Character body

export interface PhysParams {
  gravity: number;
  speed: number;
  accel: number;
  airAccel: number;
  jumpVel: number;
  airJumps: number;
  dashSpeed: number;
  dashUp: number;
  dashTime: number;
  dashCd: number;
  maxFall: number;
  /** Radius multiplier (giant/tiny). */
  scale: number;
  /** Knockback received multiplier. */
  knockTaken: number;
  /** Knockback dealt multiplier. */
  knockDealt: number;
  /** Ground traction multiplier (ice mutator). */
  traction: number;
  bouncy: boolean;
  invert: boolean;
  punchCd: number;
}

export const DEFAULT_PHYS: PhysParams = {
  gravity: 28,
  speed: 8,
  accel: 70,
  airAccel: 25,
  jumpVel: 10.5,
  airJumps: 0,
  dashSpeed: 17,
  dashUp: 3,
  dashTime: 0.22,
  dashCd: 1.2,
  maxFall: 45,
  scale: 1,
  knockTaken: 1,
  knockDealt: 1,
  traction: 1,
  bouncy: false,
  invert: false,
  punchCd: 0.55,
};

export const PLAYER_RADIUS = 0.5;
export const PUNCH_RANGE = 1.9;
export const PUNCH_FORCE = 11;
export const PUNCH_UP = 5;
export const PUNCH_STUN = 0.35;

export interface Body {
  pos: V3;
  vel: V3;
  radius: number;
  yaw: number;
  grounded: boolean;
  groundId: number;
  groundVel: V3;
  groundIce: boolean;
  coyote: number;
  jumpBuf: number;
  airJumpsUsed: number;
  dashCd: number;
  dashT: number;
  stun: number;
  frozen: boolean;
}

export function makeBody(pos: V3 = v3()): Body {
  return {
    pos: { ...pos },
    vel: v3(),
    radius: PLAYER_RADIUS,
    yaw: 0,
    grounded: false,
    groundId: 0,
    groundVel: v3(),
    groundIce: false,
    coyote: 0,
    jumpBuf: 0,
    airJumpsUsed: 0,
    dashCd: 0,
    dashT: 0,
    stun: 0,
    frozen: false,
  };
}

export interface MoveInput {
  /** Desired world-space move direction on XZ, length ≤ 1. */
  mx: number;
  mz: number;
  jump: boolean;
  dash: boolean;
}

export const NO_INPUT: MoveInput = { mx: 0, mz: 0, jump: false, dash: false };

export interface StepEnv {
  /** Extra acceleration (wind, magnet…), m/s². */
  force?: V3;
  /** Other bodies to softly collide with (players). */
  others?: readonly { pos: V3; radius: number }[];
}

export interface StepEvents {
  jumped: boolean;
  airJumped: boolean;
  dashed: boolean;
  /** Impact speed of a landing this step (0 if none). */
  landed: number;
  bounced: boolean;
  padded: boolean;
  launched: boolean;
  killed: boolean;
  touched: number[];
}

const _c: Contact = { nx: 0, ny: 0, nz: 0, depth: 0, px: 0, py: 0, pz: 0 };
const _sv = v3();

function resolve(b: Body, cols: readonly Collider[], ev: StepEvents, preVy: { v: number }): void {
  const r = b.radius;
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (!c.enabled || c.trigger) continue;
    if (!sphereVsCollider(c, b.pos, r, _c)) continue;
    if (c.kill) {
      ev.killed = true;
      continue;
    }
    if (ev.touched.length < 8 && !ev.touched.includes(c.id)) ev.touched.push(c.id);
    b.pos.x += _c.nx * _c.depth;
    b.pos.y += _c.ny * _c.depth;
    b.pos.z += _c.nz * _c.depth;
    surfaceVel(c, _c.px, _c.pz, _sv);
    const rvx = b.vel.x - _sv.x, rvy = b.vel.y - _sv.y, rvz = b.vel.z - _sv.z;
    const vn = rvx * _c.nx + rvy * _c.ny + rvz * _c.nz;
    if (vn < 0) {
      b.vel.x -= _c.nx * vn;
      b.vel.y -= _c.ny * vn;
      b.vel.z -= _c.nz * vn;
    }
    if (c.bounce) {
      const out = (b.vel.x - _sv.x) * _c.nx + (b.vel.y - _sv.y) * _c.ny + (b.vel.z - _sv.z) * _c.nz;
      const add = Math.max(0, c.bounce - out);
      b.vel.x += _c.nx * add;
      b.vel.y += _c.ny * add + (_c.ny < 0.5 ? add * 0.25 : 0);
      b.vel.z += _c.nz * add;
      b.stun = Math.max(b.stun, 0.15);
      ev.bounced = true;
    }
    if (_c.ny > 0.55) {
      if (c.launch) {
        b.vel.x = c.launch.x;
        b.vel.y = c.launch.y;
        b.vel.z = c.launch.z;
        b.grounded = false;
        ev.launched = true;
        continue;
      }
      if (c.pad) {
        if (b.vel.y < c.pad * 0.9) {
          b.vel.y = c.pad;
          ev.padded = true;
        }
        b.grounded = false;
        continue;
      }
      if (!b.grounded) {
        b.grounded = true;
        if (preVy.v < 0) ev.landed = Math.max(ev.landed, -preVy.v);
      }
      b.groundId = c.id;
      b.groundVel.x = _sv.x + (c.conveyor ? c.conveyor.x : 0);
      b.groundVel.y = _sv.y;
      b.groundVel.z = _sv.z + (c.conveyor ? c.conveyor.z : 0);
      b.groundIce = !!c.ice;
    }
  }
}

function pushOthers(b: Body, others: readonly { pos: V3; radius: number }[], ev: StepEvents, preVy: { v: number }): void {
  for (const o of others) {
    const dx = b.pos.x - o.pos.x, dy = b.pos.y - o.pos.y, dz = b.pos.z - o.pos.z;
    const rr = b.radius + o.radius;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-10) continue;
    const d = Math.sqrt(d2);
    const nx = dx / d, ny = dy / d, nz = dz / d;
    const depth = rr - d;
    if (ny > 0.6) {
      // standing on someone's head
      b.pos.y += ny * depth;
      if (b.vel.y < 0) {
        if (preVy.v < -2) ev.landed = Math.max(ev.landed, -preVy.v);
        b.vel.y = 0;
      }
      b.grounded = true;
      b.groundVel.x = 0; b.groundVel.y = 0; b.groundVel.z = 0;
      b.groundId = -1;
    } else {
      // soft horizontal separation: each side resolves half
      b.pos.x += nx * depth * 0.5;
      b.pos.z += nz * depth * 0.5;
      const vn = b.vel.x * nx + b.vel.z * nz;
      if (vn < 0) {
        b.vel.x -= nx * vn * 0.5;
        b.vel.z -= nz * vn * 0.5;
      }
    }
  }
}

export function newStepEvents(): StepEvents {
  return { jumped: false, airJumped: false, dashed: false, landed: 0, bounced: false, padded: false, launched: false, killed: false, touched: [] };
}

/** Advance a character body by dt. Deterministic given the same inputs. */
export function stepBody(
  b: Body,
  inp: MoveInput,
  cols: readonly Collider[],
  P: PhysParams,
  dt: number,
  env?: StepEnv,
): StepEvents {
  const ev = newStepEvents();
  dt = Math.min(dt, 0.1);
  b.radius = PLAYER_RADIUS * P.scale;
  b.coyote -= dt;
  b.jumpBuf -= dt;
  b.dashCd -= dt;
  b.dashT -= dt;
  b.stun = Math.max(0, b.stun - dt);
  if (inp.jump) b.jumpBuf = 0.12;

  const control = b.stun <= 0 && !b.frozen;
  let mx = control ? inp.mx : 0;
  let mz = control ? inp.mz : 0;
  if (P.invert) {
    mx = -mx;
    mz = -mz;
  }
  const ml = Math.hypot(mx, mz);
  if (ml > 1) {
    mx /= ml;
    mz /= ml;
  }

  if (b.frozen) {
    b.vel.x = 0;
    b.vel.z = 0;
  } else {
    const gvx = b.grounded ? b.groundVel.x : 0;
    const gvz = b.grounded ? b.groundVel.z : 0;
    let rvx = b.vel.x - gvx, rvz = b.vel.z - gvz;
    const tx = mx * P.speed, tz = mz * P.speed;
    let accel = b.grounded ? P.accel : P.airAccel;
    if (b.grounded) accel *= P.traction * (b.groundIce ? 0.12 : 1);
    if (b.dashT > 0) accel *= 0.1;
    if (!control) accel *= b.grounded ? 0.35 : 0.2;
    if (!b.grounded && ml < 0.05) accel *= 0.15;
    const ddx = tx - rvx, ddz = tz - rvz;
    const dl = Math.hypot(ddx, ddz);
    const maxD = accel * dt;
    if (dl <= maxD) {
      rvx = tx;
      rvz = tz;
    } else if (dl > 1e-9) {
      rvx += (ddx / dl) * maxD;
      rvz += (ddz / dl) * maxD;
    }
    b.vel.x = rvx + gvx;
    b.vel.z = rvz + gvz;
    if (ml > 0.05) b.yaw = Math.atan2(mx, mz);

    if (control && b.jumpBuf > 0) {
      if (b.grounded || b.coyote > 0) {
        b.vel.y = P.jumpVel + Math.max(0, b.grounded ? b.groundVel.y : 0);
        b.grounded = false;
        b.coyote = 0;
        b.jumpBuf = 0;
        ev.jumped = true;
      } else if (b.airJumpsUsed < P.airJumps) {
        b.vel.y = P.jumpVel * 0.92;
        b.airJumpsUsed++;
        b.jumpBuf = 0;
        ev.airJumped = true;
      }
    }
    if (control && inp.dash && b.dashCd <= 0) {
      let dx = mx, dz = mz;
      if (ml < 0.05) {
        dx = Math.sin(b.yaw);
        dz = Math.cos(b.yaw);
      }
      const l = Math.hypot(dx, dz) || 1;
      b.vel.x = (dx / l) * P.dashSpeed;
      b.vel.z = (dz / l) * P.dashSpeed;
      b.vel.y = b.grounded ? P.dashUp : Math.max(b.vel.y, P.dashUp * 0.6);
      b.grounded = false;
      b.dashT = P.dashTime;
      b.dashCd = P.dashCd;
      ev.dashed = true;
    }
  }

  b.vel.y -= P.gravity * dt;
  if (b.vel.y < -P.maxFall) b.vel.y = -P.maxFall;
  if (env?.force && !b.frozen) {
    b.vel.x += env.force.x * dt;
    b.vel.y += env.force.y * dt;
    b.vel.z += env.force.z * dt;
  }

  const wasGrounded = b.grounded;
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  const preVy = { v: b.vel.y };
  b.grounded = false;
  for (let i = 0; i < n; i++) {
    preVy.v = b.vel.y;
    b.pos.x += b.vel.x * h;
    b.pos.y += b.vel.y * h;
    b.pos.z += b.vel.z * h;
    resolve(b, cols, ev, preVy);
    if (env?.others) pushOthers(b, env.others, ev, preVy);
  }
  // Snap down onto ground when walking off small steps / onto descending platforms.
  if (!b.grounded && wasGrounded && !ev.jumped && !ev.dashed && !ev.padded && !ev.launched && b.vel.y <= 0.5) {
    const y0 = b.pos.y;
    b.pos.y -= 0.12;
    resolve(b, cols, ev, { v: 0 });
    if (!b.grounded) b.pos.y = y0;
  }
  if (b.grounded) {
    b.coyote = 0.1;
    b.airJumpsUsed = 0;
    if (P.bouncy && ev.landed > 5 && !ev.jumped) {
      b.vel.y = Math.min(16, ev.landed * 0.75);
      b.grounded = false;
      ev.padded = true;
    }
  }
  if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.vel.x + b.vel.y + b.vel.z)) {
    b.pos.x = 0; b.pos.y = 5; b.pos.z = 0;
    b.vel.x = 0; b.vel.y = 0; b.vel.z = 0;
  }
  return ev;
}

export function applyKnock(b: Body, imp: V3, stun: number, P: PhysParams): void {
  const k = P.knockTaken;
  b.vel.x += imp.x * k;
  b.vel.y = Math.max(b.vel.y, 0) + imp.y * k;
  b.vel.z += imp.z * k;
  b.grounded = false;
  b.stun = Math.max(b.stun, stun);
  b.dashT = 0;
}
