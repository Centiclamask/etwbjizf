// «Проваливайся!» — three tiers of hex tiles that crumble 0.5 s after being stepped on.

import { ArenaBuilder, hexGrid } from '../arena';
import type { GameDef } from './types';

export const HEX = {
  /** Hex circumradius (m): 2.25 m flat-to-flat. */
  size: 1.3,
  tiers: [0, -8, -16],
  /** Collision cylinder radius: slightly overlapping neighbours so there are no cracks to slip through. */
  colR: 1.26,
  thick: 0.4,
  /** Seconds between stepping on a tile and it dropping. */
  warn: 0.5,
};
export const HEX_TIER_COLORS = [0xff2bd6, 0x19f0ff, 0xb6ff3b];
export const HEX_TIER_NAMES = ['Маджента', 'Циан', 'Лайм'];

export interface HexTile {
  i: number;
  id: number;
  tier: number;
  q: number;
  r: number;
  x: number;
  z: number;
}
export interface HexData {
  tiles: HexTile[];
  perTier: number;
  rings: number;
  /** Field radius (m). */
  R: number;
}

export const HEX_NEIGHBORS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

/** World XZ → nearest axial hex (pointy-top layout of arena.hexGrid). */
export function hexAt(x: number, z: number, size = HEX.size): { q: number; r: number } {
  const qf = ((Math.sqrt(3) / 3) * x - z / 3) / size;
  const rf = ((2 / 3) * z) / size;
  const sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

/** Each tile buys ~0.5 s of standing time, so bigger lobbies get bigger fields (127 → 169 → 217 tiles per tier). */
export function hexRings(players: number): number {
  return players <= 3 ? 6 : players <= 8 ? 7 : 8;
}

export const hexKey = (tier: number, q: number, r: number): number => tier * 10000 + (q + 50) * 100 + (r + 50);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Compact bitset for snapshots (273 tiles → 46 chars). */
export function encodeBits(bits: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bits.length; i += 6) {
    let v = 0;
    for (let k = 0; k < 6; k++) if (bits[i + k]) v |= 1 << k;
    out += B64[v];
  }
  return out;
}
export function decodeBits(s: string, n: number, out: Uint8Array = new Uint8Array(n)): Uint8Array {
  for (let i = 0; i < n; i++) {
    const v = B64.indexOf(s[(i / 6) | 0] || 'A');
    out[i] = (v >> i % 6) & 1;
  }
  return out;
}

export const hexfall: GameDef = {
  id: 'hexfall',
  name: 'Проваливайся!',
  icon: '⬡',
  mode: 'elim',
  duration: 120,
  minPlayers: 1,
  music: 'tension',
  ready: true,
  finaleOk: true,
  desc: 'Плитки падают под ногами — не стой на месте',
  rules: ['Плитка исчезает через полсекунды после шага', 'Внизу ещё два яруса — падай на них', 'Последний не упавший побеждает'],
  controls: ['Пробел — прыжок (в воздухе плитки не трескаются)', 'ЛКМ — толкнуть'],
  createArena(o) {
    const A = new ArenaBuilder('hexfall');
    A.sky = 'nebula_teal';
    const rings = hexRings(o.players);
    const cells = hexGrid(rings, HEX.size);
    const tiles: HexTile[] = [];
    HEX.tiers.forEach((y, tier) => {
      for (const c of cells) {
        // Hidden: the client draws all tiles with instanced meshes.
        const col = A.floorCyl(c.x, y, c.z, HEX.colR, HEX.thick, { hidden: true, style: 'hex', tag: 'hex', color: HEX_TIER_COLORS[tier] });
        tiles.push({ i: tiles.length, id: col.id, tier, q: c.q, r: c.r, x: c.x, z: c.z });
      }
    });
    const R = rings * HEX.size * Math.sqrt(3) + HEX.size;
    A.data = { tiles, perTier: cells.length, rings, R } satisfies HexData;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      A.deco('screen', Math.sin(a) * (R + 14), 2, Math.cos(a) * (R + 14), a + Math.PI, 1.1, { slot: i });
    }
    A.deco('stands', 0, -4, 0, 0, 1, { radius: R + 18 });
    A.spawnCircle(10, R * 0.58, 1.3, 0, 0, 0.3);
    A.spawnCircle(6, R * 0.28, 1.3, 0, 0, 0.1);
    A.killY = HEX.tiers[2] - 8;
    A.radius = R;
    A.center = { x: 0, y: 0, z: 0 };
    A.camIntro = { from: { x: 0, y: R * 2, z: R * 2 }, to: { x: 0, y: 13, z: R + 6 }, look: { x: 0, y: -6, z: 0 } };
    return A.build();
  },
};
