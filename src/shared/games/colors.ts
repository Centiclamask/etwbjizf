// «Цветовой Хаос» — 8×8 colour grid; Quasar names a colour and every other tile drops for 2 s.

import { ArenaBuilder } from '../arena';
import type { GameDef } from './types';

export interface ColorDef {
  id: string;
  name: string;
  hex: string;
  c: number;
}

/** Global colour table; `colors_<id>` voice lines exist for every entry. */
export const COLOR_DEFS: ColorDef[] = [
  { id: 'red', name: 'КРАСНЫЙ', hex: '#FF3B3B', c: 0xff3b3b },
  { id: 'orange', name: 'ОРАНЖЕВЫЙ', hex: '#FF8A00', c: 0xff8a00 },
  { id: 'yellow', name: 'ЖЁЛТЫЙ', hex: '#FFE23F', c: 0xffe23f },
  { id: 'green', name: 'ЗЕЛЁНЫЙ', hex: '#3BFF5B', c: 0x3bff5b },
  { id: 'cyan', name: 'ГОЛУБОЙ', hex: '#19F0FF', c: 0x19f0ff },
  { id: 'blue', name: 'СИНИЙ', hex: '#3B5BFF', c: 0x3b5bff },
  { id: 'purple', name: 'ФИОЛЕТОВЫЙ', hex: '#A04BFF', c: 0xa04bff },
  { id: 'pink', name: 'РОЗОВЫЙ', hex: '#FF4FD8', c: 0xff4fd8 },
];

/** Six-colour palettes without look-alike neighbours (indices into COLOR_DEFS). */
export const COLOR_PALETTES: number[][] = [
  [0, 2, 3, 4, 5, 7],
  [0, 1, 2, 3, 5, 6],
  [1, 2, 3, 4, 6, 7],
  [0, 2, 3, 4, 6, 7],
  [0, 1, 3, 4, 5, 7],
];

export const COLORS_GRID = { n: 8, tile: 3, half: 1.42 };

/** Stage codes in state.st */
export const COLOR_STAGE = { show: 0, search: 1, drop: 2, back: 3 } as const;

export const colors: GameDef = {
  id: 'colors',
  name: 'Цветовой Хаос',
  icon: '🌈',
  mode: 'elim',
  duration: 120,
  minPlayers: 1,
  music: 'tension',
  ready: true,
  finaleOk: true,
  desc: 'Беги на плитку названного цвета',
  rules: ['Квазар называет цвет — беги на плитку этого цвета', 'Остальные плитки проваливаются на 2 секунды', 'Времени всё меньше, нужных плиток всё меньше'],
  controls: ['ЛКМ — столкнуть соседа с плитки', 'Shift — рывок к плитке'],
  createArena() {
    const A = new ArenaBuilder('colors');
    A.sky = 'deep_blue';
    const { n, tile, half } = COLORS_GRID;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * tile, z = (j - (n - 1) / 2) * tile;
        // Hidden: the client draws the 64 tiles as one InstancedMesh (colours, flips, drops).
        A.floorBox(x, 0, z, half, half, 0.5, { toggle: true, hidden: true, style: 'platform', color: 0x2a1f5c, tag: 'tile', data: { i, j } });
      }
    A.deco('host', 0, 1.6, -(n * tile) / 2 - 5, 0, 1.4);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      A.deco('screen', Math.sin(a) * 34, 7, Math.cos(a) * 34, a + Math.PI, 1.2, { slot: k });
    }
    A.deco('stands', 0, -3, 0, 0, 1, { radius: 30 });
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) A.spawn((i - 1.5) * 6, 1.2, (j - 1.5) * 6);
    A.killY = -10;
    A.radius = (n * tile) / 2;
    A.center = { x: 0, y: 0, z: 0 };
    A.camIntro = { from: { x: 0, y: 34, z: 26 }, to: { x: 0, y: 17, z: 22 }, look: { x: 0, y: 0, z: 0 } };
    return A.build();
  },
};
