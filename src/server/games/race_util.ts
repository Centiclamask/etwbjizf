// Geometry helpers shared by the PLATFORM bots (race, tower): footprints of supports, edge waiting points.

import { type V3, qInvRotate, qRotate, v3 } from '../../shared/math';
import type { Body, Collider, PhysParams } from '../../shared/physics';

const _l = v3();

/** Top surface height of a support collider. */
export function topOf(c: Collider): number {
  return c.shape === 'sphere' ? c.pos.y + c.half.x : c.pos.y + c.half.y;
}

/** Horizontal distance from (x,z) to the footprint of c (optionally displaced to centre cx,cz). */
export function footDist(c: Collider, x: number, z: number, cx = c.pos.x, cz = c.pos.z): number {
  const dx = x - cx, dz = z - cz;
  if (c.shape === 'box') {
    _l.x = dx;
    _l.y = 0;
    _l.z = dz;
    qInvRotate(c.rot, _l, _l);
    const ex = Math.max(0, Math.abs(_l.x) - c.half.x);
    const ez = Math.max(0, Math.abs(_l.z) - c.half.z);
    return Math.hypot(ex, ez);
  }
  return Math.max(0, Math.hypot(dx, dz) - c.half.x);
}

/** Point on c's top face nearest to (x,z), pulled `inset` metres inside the edge. */
export function insetToward(c: Collider, x: number, z: number, inset: number): V3 {
  const dx = x - c.pos.x, dz = z - c.pos.z;
  if (c.shape === 'box') {
    _l.x = dx;
    _l.y = 0;
    _l.z = dz;
    qInvRotate(c.rot, _l, _l);
    const hx = Math.max(0, c.half.x - inset), hz = Math.max(0, c.half.z - inset);
    _l.x = Math.max(-hx, Math.min(hx, _l.x));
    _l.z = Math.max(-hz, Math.min(hz, _l.z));
    _l.y = 0;
    const w = qRotate(c.rot, _l, v3());
    return v3(c.pos.x + w.x, topOf(c), c.pos.z + w.z);
  }
  const d = Math.hypot(dx, dz);
  const r = Math.max(0, c.half.x - inset);
  if (d <= r || d < 1e-6) return v3(x, topOf(c), z);
  return v3(c.pos.x + (dx / d) * r, topOf(c), c.pos.z + (dz / d) * r);
}

/** Is (x,z) over the footprint of c (with margin)? */
export function overFoot(c: Collider, x: number, z: number, margin = 0): boolean {
  return footDist(c, x, z) <= margin;
}

/**
 * Air control toward a landing point: aim for the horizontal velocity that arrives exactly when the body
 * drops to the target height (brakes instead of overshooting small platforms).
 */
export function airSteer(b: Body, P: PhysParams, tx: number, ty: number, tz: number): { dir: { x: number; z: number }; speed: number } {
  const g = P.gravity;
  const vy = b.vel.y;
  const above = b.pos.y - b.radius - ty;
  const disc = vy * vy + 2 * g * above;
  const tl = Math.max(0.12, disc > 0 ? (vy + Math.sqrt(disc)) / g : 0.2);
  const vx = (tx - b.pos.x) / tl, vz = (tz - b.pos.z) / tl;
  const vl = Math.hypot(vx, vz);
  if (vl < 0.4) {
    // Hovering over the target: cancel drift with a tiny opposite input (full air accel applies).
    const cl = Math.hypot(b.vel.x, b.vel.z);
    if (cl < 0.3) return { dir: { x: 0, z: 0 }, speed: 0 };
    return { dir: { x: -b.vel.x / cl, z: -b.vel.z / cl }, speed: 0.06 };
  }
  return { dir: { x: vx / vl, z: vz / vl }, speed: Math.max(0.06, Math.min(1, vl / P.speed)) };
}
