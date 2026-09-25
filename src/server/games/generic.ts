import type { ServerGameFactory } from '../types';

/** Fallback used by unimplemented games: push-party, +1 point per push-off, respawn on fall. */
export const genericGame: ServerGameFactory = (ctx) => ({
  onFall(p) {
    const by = p.lastHitBy;
    if (by && ctx.now() - by.at < 5000) {
      const a = ctx.get(by.id);
      if (a && a !== p) ctx.addScore(a, 1);
    }
    ctx.respawn(p);
  },
});
