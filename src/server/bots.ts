import type { Arena } from '../shared/arena';
import { type V3, angleDiff, v3 } from '../shared/math';
import { type Collider, type MoveInput, type PhysParams, groundAt, sphereVsCollider } from '../shared/physics';
import type { Rng } from '../shared/rng';
import type { BotIntent, SPlayer } from './types';

const _contact = { nx: 0, ny: 0, nz: 0, depth: 0, px: 0, py: 0, pz: 0 };

/** Is there walkable ground (not a deadly drop) at (x,z) relative to height y? */
export function hasGround(arena: Arena, x: number, z: number, y: number, maxDrop = 3.5): boolean {
  const g = groundAt(arena.colliders, x, z, y + 1.2);
  return g > y - maxDrop && g > arena.killY + 1;
}

function wallAhead(cols: readonly Collider[], pos: V3, dx: number, dz: number, r: number): Collider | null {
  const probe = { x: pos.x + dx * (r + 0.35), y: pos.y + 0.1, z: pos.z + dz * (r + 0.35) };
  for (const c of cols) {
    if (!c.enabled || c.trigger || c.kill) continue;
    if (sphereVsCollider(c, probe, r * 0.8, _contact) && _contact.ny < 0.5) return c;
  }
  return null;
}

/**
 * Turn a high-level intent into a MoveInput with edge avoidance and simple jump heuristics.
 * Returns the input and whether a punch/special should be issued (with facing direction).
 */
export function driveBot(
  bot: SPlayer,
  intent: BotIntent,
  arena: Arena,
  P: PhysParams,
  rng: Rng,
): { input: MoveInput; punch: boolean; special: boolean; face: V3 | null } {
  const b = bot.body;
  const input: MoveInput = { mx: 0, mz: 0, jump: !!intent.jump, dash: !!intent.dash };
  let dx = 0, dz = 0;
  if (intent.dir) {
    dx = intent.dir.x;
    dz = intent.dir.z;
  } else if (intent.to) {
    dx = intent.to.x - b.pos.x;
    dz = intent.to.z - b.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) {
      dx = 0;
      dz = 0;
    }
  }
  const l = Math.hypot(dx, dz);
  const speed = intent.speed ?? 1;
  if (l > 1e-4) {
    dx /= l;
    dz /= l;
    let ok = true;
    if (!intent.reckless && b.grounded) {
      ok = false;
      const base = Math.atan2(dx, dz);
      const look = 0.9 + Math.hypot(b.vel.x, b.vel.z) * 0.12;
      for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.57, -1.57, 2.3, -2.3, Math.PI]) {
        const a = base + off;
        const cx = Math.sin(a), cz = Math.cos(a);
        if (hasGround(arena, b.pos.x + cx * look, b.pos.z + cz * look, b.pos.y)) {
          dx = cx;
          dz = cz;
          ok = true;
          break;
        }
        // Gap ahead but ground further along the desired line: jump it.
        if (off === 0) {
          for (const far of [2.6, 3.6, 4.6]) {
            const g = groundAt(arena.colliders, b.pos.x + cx * far, b.pos.z + cz * far, b.pos.y + 1.5);
            if (g > b.pos.y - 2.5 && g > arena.killY + 1) {
              input.jump = true;
              ok = true;
              break;
            }
          }
          if (ok) break;
        }
      }
    }
    if (ok) {
      input.mx = dx * speed;
      input.mz = dz * speed;
      if (b.grounded) {
        const wall = wallAhead(arena.colliders, b.pos, dx, dz, b.radius);
        if (wall && rng.chance(0.25)) input.jump = true;
      }
    } else {
      // Nowhere safe: back towards arena centre.
      const cx = arena.center.x - b.pos.x, cz = arena.center.z - b.pos.z;
      const cl = Math.hypot(cx, cz) || 1;
      input.mx = (cx / cl) * 0.6;
      input.mz = (cz / cl) * 0.6;
    }
  }
  // Recover when airborne and drifting off the map: steer back over ground.
  if (!b.grounded && !intent.reckless && b.vel.y < 0 && !hasGround(arena, b.pos.x, b.pos.z, b.pos.y, 30)) {
    const cx = arena.center.x - b.pos.x, cz = arena.center.z - b.pos.z;
    const cl = Math.hypot(cx, cz) || 1;
    input.mx = cx / cl;
    input.mz = cz / cl;
    if (b.dashCd <= 0 && rng.chance(0.3)) input.dash = true;
  }
  if (input.dash && !intent.reckless && b.grounded) {
    // Don't dash off an edge.
    const a = Math.hypot(input.mx, input.mz) > 0.05 ? Math.atan2(input.mx, input.mz) : b.yaw;
    if (!hasGround(arena, b.pos.x + Math.sin(a) * 3.2, b.pos.z + Math.cos(a) * 3.2, b.pos.y)) input.dash = false;
  }
  return { input, punch: !!intent.punch, special: !!intent.special, face: intent.face || null };
}

/** Default brain: wander, chase and push the nearest opponent. */
export function defaultBrain(bot: SPlayer, others: SPlayer[], arena: Arena, rng: Rng, now: number): BotIntent {
  const br = bot.brain;
  br.skill ??= rng.range(0.55, 1);
  br.aggro ??= rng.range(0.3, 1);
  const b = bot.body;
  let target: SPlayer | null = null;
  let best = 1e9;
  // Sticky, varied target choice so bots don't all mob the same player.
  const locked = br.target && now < (br.targetUntil || 0) ? others.find((o) => o.id === br.target) : undefined;
  for (const o of others) {
    if (o === bot) continue;
    const d = Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) + Math.abs(o.pos.y - b.pos.y) * 2 + (o.bot ? 0 : 2.5) + (o.data._mobbed || 0) * 3;
    if (d < best) {
      best = d;
      target = o;
    }
  }
  if (locked) target = locked;
  else if (target) {
    br.target = target.id;
    br.targetUntil = now + rng.range(2500, 6000);
  }
  if (target) {
    target.data._mobbed = (target.data._mobbed || 0) + 1;
    best = Math.hypot(target.pos.x - b.pos.x, target.pos.z - b.pos.z) + Math.abs(target.pos.y - b.pos.y) * 2;
  }
  const edge = Math.hypot(b.pos.x - arena.center.x, b.pos.z - arena.center.z) > arena.radius * 0.8;
  if (edge) return { to: arena.center, speed: 1 };
  if (target && best < 14 * br.aggro + 3) {
    const tp = target.pos;
    // approach from the centre side so the push goes outward
    const ox = tp.x - arena.center.x, oz = tp.z - arena.center.z;
    const ol = Math.hypot(ox, oz) || 1;
    const to = best > 2.6 ? v3(tp.x - (ox / ol) * 1.2, tp.y, tp.z - (oz / ol) * 1.2) : tp;
    const dirToT = Math.atan2(tp.x - b.pos.x, tp.z - b.pos.z);
    const facing = Math.abs(angleDiff(b.yaw, dirToT)) < 0.7;
    return {
      to,
      speed: 1,
      punch: best < 1.9 && rng.chance(0.14 * br.skill + 0.03),
      dash: best > 2.5 && best < 5.5 && facing && rng.chance(0.03 * br.skill),
      face: tp,
      jump: rng.chance(0.004),
    };
  }
  if (!br.wander || now > br.wanderUntil || Math.hypot(br.wander.x - b.pos.x, br.wander.z - b.pos.z) < 1) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, arena.radius * 0.6);
    br.wander = v3(arena.center.x + Math.sin(a) * r, b.pos.y, arena.center.z + Math.cos(a) * r);
    br.wanderUntil = now + rng.range(2000, 5000);
  }
  return { to: br.wander, speed: 0.8, jump: rng.chance(0.006) };
}
