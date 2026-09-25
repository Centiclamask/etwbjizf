import type { ServerGameFactory } from '../types';

export const podium: ServerGameFactory = (ctx) => {
  let next = 0;
  const colors = ['#FF2BD6', '#19F0FF', '#FFD23F', '#B6FF3B'];
  return {
    update(_dt, t) {
      if (t < next) return;
      next = t + 0.7;
      ctx.fx('confetti', { x: ctx.rng.range(-7, 7), y: 9, z: ctx.rng.range(-3, 3) }, { n: 70, c: ctx.rng.pick(colors) });
    },
  };
};
