import type { Look } from './cosmetics';

export type Vec3Arr = [number, number, number];

/** Player flag bits (snapshots and client state). */
export const F = {
  GROUNDED: 1,
  DASH: 2,
  STUN: 4,
  GHOST: 8,
  FROZEN: 16,
  BOT: 32,
  MOVING: 64,
  INVULN: 128,
  PUNCH: 256,
  AIRJUMP: 512,
  HIDDEN: 1024,
} as const;

export interface PlayerInfo {
  id: string;
  name: string;
  look: Look;
  bot: boolean;
  host: boolean;
  level: number;
  ping: number;
}

export interface PlayerSnap {
  i: string;
  p: Vec3Arr;
  y: number;
  f: number;
}

export interface ProjSnap {
  i: number;
  k: string;
  p: Vec3Arr;
  r: number;
  c?: string;
}

export type Phase = 'hub' | 'vote' | 'intro' | 'countdown' | 'play' | 'results' | 'podium';

export interface RoundResult {
  game: string;
  ranking: string[][];
  points: Record<string, number>;
}

export interface ShowState {
  phase: Phase;
  /** Server ms timestamp when the phase ends (0 = open-ended). */
  endsAt: number;
  round: number;
  rounds: number;
  finale: boolean;
  /** Current arena/game id ('hub', 'podium', or a mini-game). */
  game: string;
  seed: number;
  mutators: string[];
  /** Server ms timestamp of arena time t = 0. */
  roundStart: number;
  participants: string[];
  voteOptions: string[];
  votes: Record<string, string>;
  scores: Record<string, number>;
  lastResults?: RoundResult;
  podium?: string[];
  champion?: string;
  episode: number;
  /** Player count passed to createArena (clients must build the identical arena). */
  arenaN: number;
}

export interface RoomSettings {
  rounds: number;
  autostart: boolean;
  mutatorChance: number;
  fillBots: number;
  pool: string[];
  chaos: boolean;
}

export type GameEvent = { k: string; [key: string]: any };

export type HostCmd = 'start' | 'skip' | 'stop' | 'settings' | 'addbot' | 'rmbot' | 'kick';

export type C2S =
  | { t: 'hello'; v: number; name: string; look: Look; room?: string; level?: number }
  | { t: 'st'; p: Vec3Arr; v: Vec3Arr; y: number; f: number }
  | { t: 'act'; a: string; d?: Vec3Arr; x?: any }
  | { t: 'chat'; m: string }
  | { t: 'emote'; e: string }
  | { t: 'sound'; s: string }
  | { t: 'vote'; g: string }
  | { t: 'look'; look: Look; level?: number }
  | { t: 'host'; c: HostCmd; x?: any }
  | { t: 'ping'; c: number }
  | { t: 'rtc'; to: string; x: any };

export type S2C =
  | { t: 'welcome'; id: string; room: string; now: number; settings: RoomSettings }
  | { t: 'err'; m: string }
  | { t: 'roster'; players: PlayerInfo[] }
  | { t: 'snap'; now: number; pl: PlayerSnap[]; g?: any; pr?: ProjSnap[] }
  | { t: 'show'; s: ShowState }
  | { t: 'evs'; e: GameEvent[] }
  | { t: 'chat'; from: string; name: string; m: string; sys?: boolean }
  | { t: 'pong'; c: number; now: number }
  | { t: 'settings'; settings: RoomSettings }
  | { t: 'rtc'; from: string; x: any };
