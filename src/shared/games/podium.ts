import { ArenaBuilder } from '../arena';
import type { GameDef } from './types';

export const podium: GameDef = {
  id: 'podium',
  name: 'Церемония коронации',
  icon: '🏆',
  desc: 'Лучшие Плюхи эпизода',
  rules: ['Поздравляем победителей!'],
  mode: 'free',
  duration: 0,
  minPlayers: 1,
  music: 'podium',
  ready: true,
  createArena() {
    const A = new ArenaBuilder('podium');
    A.sky = 'nebula_sunset';
    A.killY = -20;
    A.radius = 14;
    A.floorCyl(0, 0, 0, 16, 1, { style: 'stage', color: 0x3b1f7a });
    A.floorBox(0, 3, 0, 1.6, 1.6, 1.5, { style: 'gold', color: 0xffd23f, tag: 'p1' });
    A.floorBox(-3.4, 2, 0.4, 1.6, 1.6, 1, { style: 'silver', color: 0xc0c0ff, tag: 'p2' });
    A.floorBox(3.4, 1.3, 0.6, 1.6, 1.6, 0.65, { style: 'bronze', color: 0xffb36b, tag: 'p3' });
    A.spawn(0, 3.6, 0).spawn(-3.4, 2.6, 0.4).spawn(3.4, 1.9, 0.6);
    for (let i = 0; i < 13; i++) {
      const a = -1.1 + (i / 12) * 2.2;
      A.spawn(Math.sin(a) * 8, 0.6, 3 + Math.cos(a) * 5);
    }
    A.deco('confetti_cannon', -7, 0, -3, 0.5).deco('confetti_cannon', 7, 0, -3, -0.5);
    A.deco('screen', 0, 9, -12, 0, 1.4, { slot: 0 });
    A.camIntro = { from: { x: 0, y: 5, z: 14 }, to: { x: 0, y: 3.5, z: 10 }, look: { x: 0, y: 2.6, z: 0 } };
    return A.build();
  },
};
