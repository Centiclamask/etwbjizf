import { ArenaBuilder } from '../arena';
import type { GameDef } from './types';

/** Reference mini-game: tiered circular platform that shrinks; push everyone off. */
export const SUMO_TIERS = { core: 6, mid: 10, outer: 14 };
export const SUMO_SCHEDULE = { outerWarn: 22, outerDrop: 25, midWarn: 50, midDrop: 53 };

export const sumo: GameDef = {
  id: 'sumo',
  name: 'Орбитальное Сумо',
  icon: '🥋',
  desc: 'Столкни всех с круглой платформы, которая сжимается',
  rules: ['ЛКМ — толчок, Shift — рывок', 'Платформа уменьшается кольцами', 'Последний на арене побеждает'],
  mode: 'elim',
  duration: 90,
  minPlayers: 2,
  music: 'battle',
  ready: true,
  finaleOk: true,
  controls: ['ЛКМ — толчок', 'Shift — рывок-таран'],
  createArena() {
    const A = new ArenaBuilder('sumo');
    A.sky = 'nebula_sunset';
    A.killY = -12;
    A.radius = SUMO_TIERS.outer;
    A.floorCyl(0, 0.0, 0, SUMO_TIERS.outer, 1.2, { style: 'arena', color: 0x2a1f5c, tag: 'outer', toggle: true });
    A.floorCyl(0, 0.15, 0, SUMO_TIERS.mid, 1.2, { style: 'arena', color: 0x3b1f7a, tag: 'mid', toggle: true });
    A.floorCyl(0, 0.3, 0, SUMO_TIERS.core, 1.2, { style: 'arena', color: 0x4b2a9a, tag: 'core' });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      A.sphere(Math.sin(a) * 12, 0.15, Math.cos(a) * 12, 0.9, { bounce: 14, style: 'bumper', color: 0xff2bd6, tag: 'outer', toggle: true });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      A.sphere(Math.sin(a) * 8.2, 0.3, Math.cos(a) * 8.2, 0.75, { bounce: 12, style: 'bumper', color: 0x19f0ff, tag: 'mid', toggle: true });
    }
    A.floorCyl(0, 0.36, 0, 1.2, 0.1, { pad: 16, style: 'pad', color: 0xb6ff3b, tag: 'pad', toggle: true });
    A.spawnCircle(16, 10.5, 1.2);
    A.camIntro = { from: { x: 0, y: 20, z: 28 }, to: { x: 0, y: 11, z: 17 }, look: { x: 0, y: 0, z: 0 } };
    return A.build();
  },
};
