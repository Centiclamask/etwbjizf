import type { Arena } from '../arena';
import type { PhysParams } from '../physics';

/**
 * ffa   — everyone for themselves, ranked by score;
 * elim  — elimination, ranked by survival order;
 * race  — ranked by finish order / progress;
 * teams — team game;
 * free  — no scoring (hub, podium).
 */
export type GameMode = 'ffa' | 'elim' | 'race' | 'teams' | 'free';

export interface ArenaOpts {
  seed: number;
  players: number;
  mutators: string[];
}

export interface GameDef {
  id: string;
  name: string;
  icon: string;
  /** One-line pitch shown on vote cards. */
  desc: string;
  /** 1–3 short rule lines for the intro card. */
  rules: string[];
  mode: GameMode;
  /** Round duration in seconds. */
  duration: number;
  minPlayers: number;
  teams?: number;
  /** Music track id from audio manifest. */
  music: string;
  /** Only ready games enter the vote pool. */
  ready: boolean;
  /** Can be picked as the double-points finale. */
  finaleOk?: boolean;
  weight?: number;
  /** Per-game physics overrides (before mutators). */
  phys?: Partial<PhysParams>;
  /** Controls shown in the HUD for game-specific actions, e.g. 'ЛКМ — выстрел'. */
  controls?: string[];
  createArena(o: ArenaOpts): Arena;
}
