// «Проваливайся!» — server: tiles warned by footsteps drop after 0.5 s; late-game crumble; tile-hopping bots.

import { HEX, HEX_NEIGHBORS, HEX_TIER_NAMES, type HexData, encodeBits, hexAt, hexKey } from '../../shared/games/hexfall';
import { v3 } from '../../shared/math';
import type { BotIntent, ServerGameFactory, SPlayer } from '../types';
import { airSteer } from './race_util';

export const hexfall: ServerGameFactory = (ctx) => {
  const A = ctx.arena;
  const D = A.data as HexData;
  const tiles = D.tiles;
  const n = tiles.length;
  const cols = tiles.map((t) => A.byId.get(t.id)!);
  const byKey = new Map(tiles.map((t) => [hexKey(t.tier, t.q, t.r), t.i]));
  const nb: number[][] = tiles.map((t) => HEX_NEIGHBORS.map(([dq, dr]) => byKey.get(hexKey(t.tier, t.q + dq, t.r + dr))).filter((i): i is number => i !== undefined));
  const warnAt = new Float64Array(n);
  const gone = new Uint8Array(n);
  const warnList = new Set<number>();
  const intact = [D.perTier, D.perTier, D.perTier];
  const fallenSaid = [false, false, false];
  let decayAcc = 0;
  let decaySaid = false;

  const tierY = HEX.tiers;
  /** Tier whose surface the feet are resting on (or -1). */
  const tierAtFeet = (feet: number): number => {
    for (let k = 0; k < 3; k++) if (feet > tierY[k] - 0.35 && feet < tierY[k] + 0.4) return k;
    return -1;
  };
  /** Highest tier at or below the feet. */
  const tierBelow = (feet: number): number => {
    for (let k = 0; k < 3; k++) if (feet > tierY[k] - 0.35) return k;
    return -1;
  };
  const tierOf = (p: SPlayer) => {
    const k = tierBelow(p.pos.y - 0.5);
    return k < 0 ? 3 : k;
  };
  const ok = (i: number) => !gone[i] && !warnAt[i];

  function warnTile(i: number, t: number, by?: SPlayer): void {
    if (gone[i] || warnAt[i]) return;
    warnAt[i] = t;
    warnList.add(i);
    if (by) {
      by.data.tiles = (by.data.tiles || 0) + 1;
      ctx.stat(by, 'hex_tiles');
    }
  }

  function tileAt(tier: number, x: number, z: number): number {
    const h = hexAt(x, z);
    const i = byKey.get(hexKey(tier, h.q, h.r));
    return i === undefined ? -1 : i;
  }

  // ------------------------------------------------------------------ bots

  function crowd(x: number, z: number, self: SPlayer): number {
    let c = 0;
    for (const q of ctx.alive()) if (q !== self && Math.abs(q.pos.x - x) < 2.6 && Math.abs(q.pos.z - z) < 2.6) c++;
    return c;
  }

  /** Next tile to step or hop onto: an intact neighbour with room around it, else the nearest reachable one. */
  function pickTarget(b: SPlayer, tier: number, from: number): number {
    const br = b.brain;
    const score = (i: number, d: number) => {
      let free = 0;
      for (const j of nb[i]) if (ok(j)) free++;
      return free * 0.8 - d * 0.6 - crowd(tiles[i].x, tiles[i].z, b) * 1.5 + ctx.rng.next() * 2 * (1.25 - br.skill) - Math.hypot(tiles[i].x, tiles[i].z) * 0.03;
    };
    let best = -1, bestS = -1e9;
    if (from >= 0) {
      // BFS over tiles that still hold (warned ones only as the starting point).
      const seen = new Map<number, number>([[from, 0]]);
      const queue = [from];
      for (let qi = 0; qi < queue.length; qi++) {
        const i = queue[qi];
        const d = seen.get(i)!;
        if (d >= 3) continue;
        for (const j of nb[i]) {
          if (seen.has(j) || !ok(j)) continue;
          seen.set(j, d + 1);
          queue.push(j);
        }
      }
      for (const [i, d] of seen) {
        if (d === 0) continue;
        const s = score(i, d) + (d === 1 ? 1.5 : 0);
        if (s > bestS) {
          bestS = s;
          best = i;
        }
      }
      if (best >= 0) return best;
    }
    // Island: jump for the nearest intact tile on this tier.
    let nd = 1e9;
    for (let i = tier * D.perTier; i < (tier + 1) * D.perTier; i++) {
      if (!ok(i)) continue;
      const d = Math.hypot(tiles[i].x - b.pos.x, tiles[i].z - b.pos.z);
      if (d < nd) {
        nd = d;
        best = i;
      }
    }
    return nd < 5.5 ? best : -1;
  }

  function dropSpot(b: SPlayer, tier: number): { x: number; z: number } | null {
    // A hole above solid ground on the next tier, nearest first.
    let best: { x: number; z: number } | null = null, bd = 1e9;
    for (let i = tier * D.perTier; i < (tier + 1) * D.perTier; i++) {
      if (!gone[i]) continue;
      const t = tiles[i];
      const below = tileAt(tier + 1, t.x, t.z);
      if (below < 0 || !ok(below)) continue;
      const d = Math.hypot(t.x - b.pos.x, t.z - b.pos.z);
      if (d < bd) {
        bd = d;
        best = { x: t.x, z: t.z };
      }
    }
    if (best) return best;
    // Otherwise just walk off the outer edge.
    const a = Math.atan2(b.pos.x, b.pos.z);
    return { x: Math.sin(a) * 16, z: Math.cos(a) * 16 };
  }

  function hexBot(b: SPlayer, dt: number): BotIntent {
    const br = b.brain;
    if (br.skill === undefined) br.skill = ctx.rng.range(0.45, 1);
    const t = ctx.t();
    const body = b.body;
    const feet = b.pos.y - body.radius;
    if (!body.grounded) {
      // Falling or jumping: aim for a solid tile on the tier below.
      const k = tierBelow(feet);
      if (k < 0) return { dir: { x: -b.pos.x, z: -b.pos.z }, speed: 1, reckless: true };
      if (br.tgt >= 0 && tiles[br.tgt]?.tier === k && ok(br.tgt)) {
        br.air = br.tgt;
        br.airTier = k;
      } else if (!br.air || br.airTier !== k || !ok(br.air)) {
        let best = -1, bd = 1e9;
        for (let i = k * D.perTier; i < (k + 1) * D.perTier; i++) {
          if (!ok(i)) continue;
          const d = Math.hypot(tiles[i].x - b.pos.x, tiles[i].z - b.pos.z) + crowd(tiles[i].x, tiles[i].z, b) * 1.5;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
        br.air = best >= 0 ? best : 0;
        br.airTier = k;
      }
      const tl = tiles[br.air];
      if (!tl) return { speed: 0 };
      const s = airSteer(body, ctx.physFor(b), tl.x, tierY[k], tl.z);
      // Hoppers keep the jump buffered so they bounce off again on touch-down.
      return { dir: s.dir, speed: s.speed, reckless: true, jump: !!br.hopper && body.vel.y < 0 && feet - tierY[k] < 0.6 && !br.drop };
    }
    br.air = 0;
    const tier = tierAtFeet(feet);
    if (tier < 0) return ctx.defaultBot(b, dt);
    const cur = tileAt(tier, b.pos.x, b.pos.z);
    if (br.tier !== tier) {
      br.tier = tier;
      br.drop = false;
      br.tgt = -1;
    }
    // Tier nearly gone: deliberately drop to the next one.
    if (tier < 2 && !br.drop) {
      const lowNext = intact[tier + 1] < 4;
      if (!lowNext && (intact[tier] < 7 + br.skill * 5 || (br.stuckN || 0) > 2)) br.drop = true;
    }
    if (br.drop) {
      const s = dropSpot(b, tier);
      if (s) return { to: v3(s.x, b.pos.y, s.z), speed: 1, reckless: true };
    }
    // Good players hop tile to tile: tiles only crack on touch-down, so hopping wastes half as many.
    br.hopper ??= ctx.rng.chance(0.35 + 0.55 * br.skill);
    const tgt: number = br.tgt ?? -1;
    const reached = tgt >= 0 && Math.hypot(tiles[tgt].x - b.pos.x, tiles[tgt].z - b.pos.z) < 0.75;
    if (tgt < 0 || !ok(tgt) || reached || tiles[tgt].tier !== tier) {
      br.tgt = pickTarget(b, tier, cur >= 0 && !gone[cur] ? cur : -1);
      br.stuckN = br.tgt < 0 ? (br.stuckN || 0) + 1 : 0;
    }
    if (br.tgt < 0) return { to: v3(-b.pos.x * 0.2, b.pos.y, -b.pos.z * 0.2), speed: 0.8 };
    const tl = tiles[br.tgt];
    const d = Math.hypot(tl.x - b.pos.x, tl.z - b.pos.z);
    const intent: BotIntent = { to: v3(tl.x, tierY[tier], tl.z), speed: 0.66 + 0.2 * br.skill };
    if (br.hopper && d < 3.4 && d > 0.9) intent.jump = true;
    else if (d > 3.4) intent.jump = false;
    if (ctx.rng.chance(0.012)) {
      for (const q of ctx.alive()) {
        if (q === b) continue;
        if (Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z) < 1.7 && Math.abs(q.pos.y - b.pos.y) < 1) {
          intent.punch = true;
          intent.face = q.pos;
          break;
        }
      }
    }
    return intent;
  }

  return {
    update(dt, t) {
      if (t < 0) return;
      for (const p of ctx.alive()) {
        const r = 0.5 * ctx.physFor(p).scale;
        const feet = p.pos.y - r;
        const tier = tierAtFeet(feet);
        if (tier < 0) continue;
        // Airborne above the surface: no crack (jumping is a legit trick).
        if (!p.body.grounded && feet > tierY[tier] + 0.3) continue;
        // The tile under the centre cracks; only when it is gone do we crack the neighbour rim holding us up.
        const h = hexAt(p.pos.x, p.pos.z);
        const c = byKey.get(hexKey(tier, h.q, h.r));
        if (c === undefined) continue;
        if (!gone[c]) {
          warnTile(c, t, p);
          continue;
        }
        const reach = HEX.colR + r * 0.6;
        for (const j of nb[c]) if (!gone[j] && !warnAt[j] && Math.hypot(p.pos.x - tiles[j].x, p.pos.z - tiles[j].z) <= reach) warnTile(j, t, p);
      }
      // Late game: the arena starts crumbling by itself so the round always resolves.
      if (t > 60) {
        if (!decaySaid) {
          decaySaid = true;
          ctx.big('⚠ Арена разваливается!', { color: '#FF4D3D' });
          ctx.sfx('alarm');
        }
        decayAcc += dt;
        const gap = Math.max(0.08, 0.5 - (t - 60) * 0.008);
        while (decayAcc > gap) {
          decayAcc -= gap;
          const top = ctx.alive().reduce((m, p) => Math.min(m, tierOf(p)), 3);
          const k = Math.min(2, top);
          for (let tries = 0; tries < 6; tries++) {
            const i = k * D.perTier + ctx.rng.int(0, D.perTier - 1);
            if (ok(i)) {
              warnTile(i, t);
              break;
            }
          }
        }
      }
      for (const i of warnList) {
        if (t - warnAt[i] < HEX.warn) continue;
        warnList.delete(i);
        gone[i] = 1;
        cols[i].enabled = false;
        const k = tiles[i].tier;
        intact[k]--;
        if (!fallenSaid[k] && intact[k] <= 3) {
          fallenSaid[k] = true;
          if (k < 2) {
            ctx.big(`Ярус «${HEX_TIER_NAMES[k]}» рухнул!`, { color: '#FF8A00' });
            ctx.sfx('ooh');
          } else ctx.big('Последний ярус тает!', { color: '#FF4D3D' });
        }
      }
    },
    state() {
      return { hx: encodeBits(gone), hw: [...warnList] };
    },
    results() {
      const alive = ctx.players().filter((p) => p.alive);
      const groups = [0, 1, 2].map((k) => alive.filter((p) => tierOf(p) === k).map((p) => p.id)).filter((g) => g.length);
      const rest = alive.filter((p) => tierOf(p) > 2).map((p) => p.id);
      if (rest.length) groups.push(rest);
      const elim = ctx.rankByElim();
      if (alive.length) elim.shift();
      return [...groups, ...elim];
    },
    bot: hexBot,
  };
};
