// Placeholder used until a mini-game is implemented. Replace the game's file entirely when implementing it.

import { ArenaBuilder } from '../arena';
import type { GameDef, GameMode } from './types';

export function stubGame(o: { id: string; name: string; icon: string; mode: GameMode; duration: number; music: string; desc: string; rules: string[] }): GameDef {
  return {
    ...o,
    minPlayers: 1,
    ready: false,
    createArena() {
      const A = new ArenaBuilder(o.id);
      A.floorCyl(0, 0, 0, 14, 1, { style: 'arena', color: 0x2a1f5c });
      A.spawnCircle(16, 8, 1.2);
      A.killY = -15;
      A.radius = 14;
      return A.build();
    },
  };
}
