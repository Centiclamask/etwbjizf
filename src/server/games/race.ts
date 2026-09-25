// «Неоновый Забег» — server logic: checkpoints, finish order, vanishing blocks, waypoint bots.

import { type RaceData, type RaceWp, hammerPose, raceProgress } from '../../shared/games/race';
import { type V3, qYaw, v3 } from '../../shared/math';
import type { Collider } from '../../shared/physics';
import type { BotIntent, ServerGameFactory, SPlayer } from '../types';
import { airSteer, footDist, insetToward, topOf } from './race_util';

const HOP_REACH = 2.45;

export const race: ServerGameFactory = (ctx) => {
  const A = ctx.arena;
  const D = A.data as RaceData;
  const path = D.path;
  const cps = D.checkpoints;
  const gate = A.byId.get(D.gate);
  const vanish = D.vanish.map((v) => ({ ...v, c: A.byId.get(v.id)!, st: 0 }));
  const vanishById = new Map(vanish.map((v) => [v.id, v]));
  const bars = D.bars.map((id) => A.byId.get(id)).filter((c): c is Collider => !!c);
  const hammers = new Map(D.hammers.map((h) => [h.id, h]));
  const bumpers = A.colliders.filter((c) => c.shape === 'sphere' && c.bounce);
  const off = new Set<number>();
  const warn = new Set<number>();
  const order: string[] = [];
  let deadline = 0;
  let lastSay = -99;
  let leader = '';

  const say = (cat: string, gap = 7) => {
    const t = ctx.t();
    if (t - lastSay < gap) return;
    lastSay = t;
    ctx.say(cat);
  };

  const wx = (b: SPlayer, w: RaceWp) => (b.brain.lane && w.alt !== undefined ? w.alt : w.x);

  /** Seconds until a vanishing block drops (0 if already off). */
  function vanishLeft(id: number, t: number): number {
    const v = vanishById.get(id);
    if (!v) return 99;
    const ph = (((t + v.ph) % v.per) + v.per) % v.per;
    const drop = v.on + v.warn;
    return ph < drop ? drop - ph : 0;
  }

  function firstAhead(z: number): number {
    for (let i = 0; i < path.length; i++) if (path[i].z < z + 0.5) return i;
    return path.length - 1;
  }

  function liveRank(): string[] {
    const rest = ctx
      .players()
      .filter((p) => !p.data.fin)
      .sort((a, b) => (b.data.best || 0) - (a.data.best || 0))
      .map((p) => p.id);
    return [...order.filter((id) => ctx.get(id)), ...rest];
  }

  function vanishTick(t: number): void {
    for (const v of vanish) {
      const ph = (((t + v.ph) % v.per) + v.per) % v.per;
      const st = ph < v.on ? 0 : ph < v.on + v.warn ? 1 : 2;
      if (st === v.st) continue;
      v.st = st;
      v.c.enabled = st !== 2;
      if (st === 1) warn.add(v.id);
      else warn.delete(v.id);
      if (st === 2) off.add(v.id);
      else off.delete(v.id);
    }
  }

  function finish(p: SPlayer): void {
    p.data.fin = true;
    p.finishedAt = ctx.now();
    order.push(p.id);
    const place = order.length;
    p.data.place = place;
    ctx.setScore(p, 100);
    ctx.stat(p, 'race_finish');
    ctx.fx('confetti', v3(p.pos.x, p.pos.y + 1, p.pos.z), { n: place === 1 ? 160 : 70 });
    ctx.event({ e: 'fin', id: p.id, n: place });
    if (place === 1) {
      ctx.big(`🏁 ${p.name} — первый!`, { color: '#FFD23F', ms: 2600 });
      ctx.sfx('fanfare');
      say('race_finish', 0);
    } else {
      ctx.feed(`🏁 ${p.name} финишировал ${place}-м`);
      ctx.sfx('cheer', p.pos);
      ctx.big(`ФИНИШ! Место: ${place}`, { color: '#FFD23F', to: p });
    }
    ctx.sfx('confetti', p.pos);
  }

  function checkpointAndFinish(p: SPlayer): void {
    const pos = p.pos;
    if (pos.y > D.minY - 3) p.data.best = Math.max(p.data.best || 0, raceProgress(D, pos.z));
    const cpi: number = p.data.cp || 0;
    const next = cps[cpi + 1];
    if (next && pos.z < next.zl && pos.y > next.y - 2.5 && Math.abs(pos.x) < 9) {
      p.data.cp = cpi + 1;
      ctx.sfx('capture', pos, p);
      ctx.toast(`✅ Чекпойнт ${cpi + 1}/${cps.length - 1}`, p);
      ctx.fx('ring', v3(next.x, next.y + 0.1, next.zl), { c: '#B6FF3B', s: 7 });
      ctx.event({ e: 'cp', id: p.id, n: cpi + 1 });
    }
    if (pos.z < D.finishZ && pos.y > D.finishY - 1.5 && Math.abs(pos.x) < 9.5) finish(p);
    else ctx.setScore(p, Math.floor((p.data.best || 0) * 99));
  }

  // ------------------------------------------------------------------ bots

  function barThreat(b: SPlayer): boolean {
    const feet = b.pos.y - b.body.radius;
    for (const c of bars) {
      const rel = c.pos.y - feet;
      if (rel < -0.3 || rel > 1.3) continue;
      const dx = b.pos.x - c.pos.x, dz = b.pos.z - c.pos.z;
      const r = Math.hypot(dx, dz);
      if (r > c.half.x + 0.6 || r < 0.3 || Math.abs(c.angY) < 0.05) continue;
      // Bar direction angle (convention of atan2(x, z)) is yaw + π/2; it sweeps at angY.
      const alpha = qYaw(c.rot) + Math.PI / 2;
      const phiB = Math.atan2(dx, dz);
      let gap = c.angY > 0 ? phiB - alpha : alpha - phiB;
      gap = ((gap % Math.PI) + Math.PI) % Math.PI;
      const tau = gap / Math.abs(c.angY);
      const width = (c.half.z + b.body.radius) / r / Math.abs(c.angY);
      if (tau < 0.34 + width || tau > Math.PI / Math.abs(c.angY) - width * 0.5) return true;
    }
    return false;
  }

  function hammerSafe(b: SPlayer, w: RaceWp, t: number): boolean {
    const h = hammers.get(w.id!);
    if (!h) return true;
    const x = b.pos.x;
    for (let tau = 0; tau <= 0.8; tau += 0.1) {
      const p = hammerPose(h, t + tau);
      if (p.y < w.y + 2.3 && Math.abs(p.x - x) < 2.2) return false;
    }
    return true;
  }

  /** Steer around a bumper sitting on the line to `to` (they bounce bots off the track). */
  function avoidBumpers(b: SPlayer, to: V3): V3 {
    const dx = to.x - b.pos.x, dz = to.z - b.pos.z;
    const L = Math.hypot(dx, dz);
    if (L < 0.5) return to;
    const ux = dx / L, uz = dz / L;
    let best: Collider | null = null, bestS = 1e9;
    for (const c of bumpers) {
      if (Math.abs(c.pos.y - b.pos.y) > 1.8) continue;
      const rx = c.pos.x - b.pos.x, rz = c.pos.z - b.pos.z;
      const along = rx * ux + rz * uz;
      if (along < 0 || along > Math.min(L, 3.5)) continue;
      const side = Math.abs(rx * uz - rz * ux);
      if (side < c.half.x + 0.75 && along < bestS) {
        bestS = along;
        best = c;
      }
    }
    if (!best) return to;
    // Pass on the side opposite to where the bumper sits relative to our line (normal n = (uz, -ux)).
    const cross = (best.pos.x - b.pos.x) * uz - (best.pos.z - b.pos.z) * ux;
    const s = (cross > 0 ? -1 : 1) * (best.half.x + 1.1);
    return v3(best.pos.x + uz * s, to.y, best.pos.z - ux * s);
  }

  function hopIntent(b: SPlayer, target: Collider, dt: number, urgent = false): BotIntent {
    const br = b.brain;
    const lead = 0.32;
    const tx = target.pos.x + target.vel.x * lead, tz = target.pos.z + target.vel.z * lead;
    const top = topOf(target) + target.vel.y * lead;
    const feet = b.pos.y - b.body.radius;
    const d = footDist(target, b.pos.x, b.pos.z, tx, tz);
    // Long waits make bots bolder (never stuck forever on a platform).
    const reach = HOP_REACH + 0.35 * br.skill + Math.min(1.3, (br.waitT || 0) * 0.35);
    if (b.body.grounded && d < reach && top - feet < 1.35 && top - feet > -5) {
      // Human-ish reaction time before committing to the jump.
      br.react ??= ctx.rng.range(0.05, 0.45) + (1 - br.skill) * 0.7;
      br.readyT = (br.readyT || 0) + dt;
      if (!urgent && br.readyT < br.react) return { to: insetToward(A.byId.get(b.body.groundId) || target, tx, tz, 0.6), speed: 0.5, reckless: true };
      br.react = undefined;
      br.readyT = 0;
      br.waitT = 0;
      br.hopTo = target.id;
      br.hopAt = ctx.t();
      return { to: v3(tx, top, tz), speed: 1, jump: d > 0.25, reckless: true };
    }
    br.waitT = (br.waitT || 0) + dt;
    br.readyT = 0;
    const sup = A.byId.get(b.body.groundId);
    if (!sup || !b.body.grounded) return { to: v3(tx, top, tz), speed: 0.8 };
    // Reckless on purpose: the default edge logic would auto-jump at the gap before we decide to.
    const slip = ctx.physFor(b).traction < 0.5;
    const wpnt = insetToward(sup, tx, tz, slip ? 1.1 : 0.6);
    return { to: wpnt, speed: slip ? 0.45 : 0.75, reckless: true };
  }

  function celebrate(b: SPlayer, t: number): BotIntent {
    const br = b.brain;
    if (!br.party || t > br.partyUntil) {
      br.party = v3(D.finish.x + ctx.rng.range(-6.5, 6.5), D.finishY, D.finish.z + ctx.rng.range(-8, 7));
      br.partyUntil = t + ctx.rng.range(2, 5);
    }
    const emote = ctx.rng.chance(0.012) ? ctx.rng.pick(['dance', 'flip', 'clap', 'wave', 'laugh', 'heart']) : undefined;
    return { to: br.party, speed: 0.5, emote, jump: ctx.rng.chance(0.01) };
  }

  function raceBot(b: SPlayer, dt: number): BotIntent {
    const br = b.brain;
    const t = ctx.t();
    if (br.skill === undefined) br.skill = ctx.rng.range(0.4, 1);
    br.aggro ??= ctx.rng.range(0.1, 1);
    br.lane ??= ctx.rng.chance(0.5) ? 1 : 0;
    br.lat ??= ctx.rng.range(-0.9, 0.9);
    if (b.data.fin) return celebrate(b, t);
    const body = b.body;
    if (br.wp === undefined || br.resync) {
      br.wp = firstAhead(b.pos.z);
      br.resync = false;
      br.bestZ = b.pos.z;
      br.stuckT = 0;
    }
    // advance waypoints
    for (let guard = 0; guard < 4 && br.wp < path.length - 1; guard++) {
      const w = path[br.wp];
      let done = false;
      if (w.k === 'hop') done = body.grounded && body.groundId === w.id;
      else if (w.k === 'vanish') done = body.grounded && !!w.ids?.includes(body.groundId);
      else if (w.k === 'pad') done = !body.grounded && body.vel.y > 4 && Math.abs(b.pos.z - w.z) < 4;
      else {
        const dx = b.pos.x - wx(b, w), dz = b.pos.z - w.z;
        done = Math.abs(b.pos.y - (w.y + body.radius)) < 2.4 && (Math.hypot(dx, dz) < 1.3 || dz < -0.8);
      }
      if (!done && body.grounded && b.pos.z < w.z - 3 && Math.abs(b.pos.y - w.y) < 2.5) done = true;
      if (!done) break;
      br.wp++;
      br.waitT = 0;
      br.go = false;
      br.hopTo = 0;
    }
    const w = path[br.wp];
    // stuck detection
    if (b.pos.z < br.bestZ - 1) {
      br.bestZ = b.pos.z;
      br.stuckT = 0;
    } else br.stuckT = (br.stuckT || 0) + dt;
    if ((br.waitT || 0) > 4.5) {
      // Probably knocked back past the platform we were aiming for: pick the waypoint ahead again.
      br.waitT = 0;
      br.wp = firstAhead(b.pos.z);
    }
    if (br.stuckT > 9) {
      br.stuckT = 0;
      br.bestZ = b.pos.z;
      br.wp = firstAhead(b.pos.z);
      br.lat = ctx.rng.range(-2.5, 2.5);
      return { dir: { x: ctx.rng.range(-1, 1), z: -1 }, jump: true, speed: 1 };
    }

    const speed = 0.7 + 0.22 * br.skill;
    // Now and then a bot gets distracted (waves at the camera, admires the view…).
    if ((br.pauseUntil || 0) > t) return { to: b.pos, speed: 0, emote: ctx.rng.chance(0.03) ? 'wave' : undefined };
    if (body.grounded && !w.k && ctx.rng.chance(dt * 0.05 * (1.2 - br.skill))) br.pauseUntil = t + ctx.rng.range(0.4, 1.3);
    const wpos = (): V3 => {
      if (w.k === 'hop' && w.id) {
        const c = A.byId.get(w.id)!;
        return v3(c.pos.x, topOf(c), c.pos.z);
      }
      return v3(wx(b, w) + (w.k || w.n ? 0 : br.lat), w.y, w.z);
    };

    // Airborne: ballistic steering at the landing target (never the default "recover to arena centre").
    if (!body.grounded) {
      const hc = br.hopTo ? A.byId.get(br.hopTo) : undefined;
      const tp = hc && hc.enabled && t - br.hopAt < 2 ? v3(hc.pos.x, topOf(hc), hc.pos.z) : wpos();
      const s = airSteer(body, ctx.physFor(b), tp.x, tp.y, tp.z);
      return { dir: s.dir, speed: s.speed, reckless: true };
    }

    let intent: BotIntent;
    if (w.k === 'hop') intent = hopIntent(b, A.byId.get(w.id!)!, dt);
    else if (w.k === 'vanish') {
      const P = ctx.physFor(b);
      const need = 0.5 + (2 * P.jumpVel) / P.gravity + 0.6 * (1 - br.skill);
      const usable = (c: Collider) => c.enabled && vanishLeft(c.id, t) > need;
      let cands = (w.ids || []).map((id) => A.byId.get(id)!).filter(usable);
      const sup = A.byId.get(body.groundId);
      if (!cands.length && sup && vanishLeft(sup.id, t) < need + 0.3) {
        const prev = path[br.wp - 1];
        if (prev?.k === 'vanish') cands = (prev.ids || []).map((id) => A.byId.get(id)!).filter((c) => c !== sup && usable(c));
      }
      if (!cands.length) {
        br.waitT = (br.waitT || 0) + dt;
        intent = sup ? { to: insetToward(sup, w.x, w.z, 1.1), speed: 0.5, reckless: true } : { to: wpos(), speed: 0.5 };
      } else {
        cands.sort((a, c) => footDist(a, b.pos.x, b.pos.z) - footDist(c, b.pos.x, b.pos.z));
        intent = hopIntent(b, cands[0], dt, !!sup && vanishById.has(sup.id) && vanishLeft(sup.id, t) < 1.6);
      }
    } else if (w.k === 'pad') {
      const c = A.byId.get(w.id!)!;
      br.hopTo = c.id;
      br.hopAt = t;
      intent = { to: v3(c.pos.x, topOf(c), c.pos.z), speed: 1, reckless: true };
    } else if (w.k === 'hammer') {
      const dz = b.pos.z - w.z;
      if (!br.go) {
        const ready = dz < 1.2;
        if (ready && (hammerSafe(b, w, t) || ctx.rng.chance(0.006 * (1 - br.skill)))) {
          br.go = ctx.rng.chance(0.35 + 0.5 * br.skill) || (br.waitT || 0) > 1.5;
        }
        br.waitT = ready ? (br.waitT || 0) + dt : 0;
      }
      if (br.go) {
        const nx = path[br.wp + 1];
        intent = { to: v3(nx ? nx.x : 0, w.y, nx ? nx.z : w.z - 5), speed: 1, dash: ctx.rng.chance(0.15) };
      } else intent = { to: v3(b.pos.x * 0.8, w.y, w.z + 0.3), speed: dz > 1.2 ? speed : 0.3 };
    } else {
      const slip = ctx.physFor(b).traction < 0.5;
      intent = { to: avoidBumpers(b, wpos()), speed: slip && w.n ? 0.45 : speed };
      const next = path[br.wp + 1];
      const dist = Math.hypot(b.pos.x - intent.to!.x, b.pos.z - intent.to!.z);
      if (dist > 7 && !next?.k && ctx.rng.chance(0.012 * br.skill)) intent.dash = true;
    }

    if (!intent.jump && barThreat(b) && ctx.rng.chance(0.2 + 0.55 * br.skill)) intent.jump = true;

    // Occasionally shove a nearby rival (party game!).
    if (ctx.rng.chance(0.008 * br.aggro)) {
      for (const q of ctx.alive()) {
        if (q === b || q.data.fin) continue;
        const d = Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z);
        if (d < 1.6 && Math.abs(q.pos.y - b.pos.y) < 1) {
          intent.punch = true;
          intent.face = q.pos;
          break;
        }
      }
    }
    return intent;
  }

  return {
    start() {
      if (gate) {
        gate.enabled = false;
        off.add(gate.id);
      }
      ctx.sfx('whistle');
    },
    update(_dt, t) {
      if (t < 0) return;
      vanishTick(t);
      for (const p of ctx.alive()) if (!p.data.fin) checkpointAndFinish(p);
      const parts = ctx.players();
      if (!deadline && order.length && order.length < parts.length && order.length >= Math.ceil(parts.length * 0.6)) {
        deadline = t + 15;
        ctx.big('⏱ Финиш закроется через 15 секунд!', { color: '#FF8A00' });
        ctx.sfx('alarm');
      }
      if (!order.length && t > 8) {
        const rk = liveRank();
        if (rk[0] && rk[0] !== leader) {
          if (leader && ctx.rng.chance(0.5)) say('lead_change', 12);
          leader = rk[0];
        }
      }
    },
    onFall(p) {
      if (p.data.fin) {
        ctx.respawn(p, v3(D.finish.x + ctx.rng.range(-4, 4), D.finishY + 1.2, D.finish.z), 1);
        return;
      }
      const cp = cps[p.data.cp || 0];
      p.data.falls = (p.data.falls || 0) + 1;
      const pos = cp === cps[0] ? v3(ctx.rng.range(-4.5, 4.5), 1.2, ctx.rng.range(0, 8)) : v3(cp.x + ctx.rng.range(-4, 4), cp.y + 1.2, cp.z + ctx.rng.range(-1.5, 1.5));
      ctx.respawn(p, pos, 1.2);
      p.brain.resync = true;
      if (p.data.falls === 3 && ctx.rng.chance(0.5)) say('taunt', 10);
    },
    onAction(p, a) {
      // Finishers get a confetti popper instead of a punch — no griefing from the finish line.
      if (a === 'punch' && p.data.fin) {
        ctx.fx('confetti', v3(p.pos.x, p.pos.y + 1.4, p.pos.z), { n: 40, c: p.look.color });
        ctx.sfx('sb_airhorn', p.pos);
        return true;
      }
    },
    state() {
      const cp: Record<string, number> = {};
      for (const p of ctx.players()) if (p.data.cp) cp[p.id] = p.data.cp;
      return { off: [...off], warn: [...warn], cp, fin: order, rk: liveRank(), dl: deadline ? Math.round(deadline * 10) / 10 : undefined };
    },
    results() {
      const out: string[][] = order.filter((id) => ctx.get(id)).map((id) => [id]);
      const rest = ctx
        .players()
        .filter((p) => !p.data.fin)
        .sort((a, b) => (b.data.best || 0) - (a.data.best || 0));
      let prev = -1;
      for (const p of rest) {
        const s = Math.round((p.data.best || 0) * 1000);
        if (s === prev) out[out.length - 1].push(p.id);
        else out.push([p.id]);
        prev = s;
      }
      return out;
    },
    isOver() {
      const parts = ctx.players();
      if (!parts.length) return false;
      if (order.length >= parts.length) return true;
      return deadline > 0 && ctx.t() >= deadline;
    },
    bot: raceBot,
  };
};
