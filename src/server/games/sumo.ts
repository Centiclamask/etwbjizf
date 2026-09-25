import { SUMO_SCHEDULE, SUMO_TIERS } from '../../shared/games/sumo';
import type { ServerGameFactory } from '../types';

/** Reference implementation: study this file before writing a new mini-game. */
export const sumo: ServerGameFactory = (ctx) => {
  const A = ctx.arena;
  const outer = A.byTag('outer');
  const mid = A.byTag('mid');
  const pad = A.byTag('pad');
  const warn = new Set<number>();
  let stage = 0;
  const setOn = (cols: typeof outer, on: boolean) => cols.forEach((c) => (c.enabled = on));

  const radiusNow = () => (stage >= 4 ? SUMO_TIERS.core : stage >= 2 ? SUMO_TIERS.mid : SUMO_TIERS.outer);

  return {
    start() {
      setOn(pad, false);
    },
    update(_dt, t) {
      const S = SUMO_SCHEDULE;
      if (stage === 0 && t >= S.outerWarn) {
        stage = 1;
        outer.forEach((c) => warn.add(c.id));
        ctx.big('Край осыпается!', { color: '#FF4D3D' });
        ctx.sfx('alarm');
      } else if (stage === 1 && t >= S.outerDrop) {
        stage = 2;
        warn.clear();
        setOn(outer, false);
        ctx.sfx('tile_fall');
        ctx.fx('shockwave', A.center, { s: SUMO_TIERS.outer });
      } else if (stage === 2 && t >= S.midWarn) {
        stage = 3;
        mid.forEach((c) => warn.add(c.id));
        ctx.big('Ещё одно кольцо!', { color: '#FF4D3D' });
        ctx.sfx('alarm');
      } else if (stage === 3 && t >= S.midDrop) {
        stage = 4;
        warn.clear();
        setOn(mid, false);
        ctx.sfx('tile_fall');
        ctx.fx('shockwave', A.center, { s: SUMO_TIERS.mid });
      }
      const on = t > 5 && t % 15 > 8 && t % 15 < 13;
      if (pad[0] && pad[0].enabled !== on) {
        pad[0].enabled = on;
        if (on) ctx.sfx('powerup', pad[0].pos);
      }
      // survival points so the scoreboard moves
      for (const p of ctx.alive()) ctx.addScore(p, _dt);
    },
    onHit(attacker) {
      ctx.stat(attacker, 'sumo_hits');
    },
    state() {
      return {
        off: A.colliders.filter((c) => c.toggle && !c.enabled).map((c) => c.id),
        warn: [...warn],
      };
    },
    bot(b, dt) {
      const R = radiusNow() - (stage % 2 === 1 ? 4.5 : 1.6);
      const d = Math.hypot(b.pos.x - A.center.x, b.pos.z - A.center.z);
      if (d > R) return { to: A.center, speed: 1, dash: d > R + 2 && ctx.rng.chance(0.05) };
      return ctx.defaultBot(b, dt);
    },
  };
};
