import type { WebSocket } from 'ws';
import type { Arena } from '../shared/arena';
import type { Look } from '../shared/cosmetics';
import type { GameDef } from '../shared/games/types';
import type { V3 } from '../shared/math';
import { type Body, type MoveInput, type PhysParams, makeBody } from '../shared/physics';
import type { GameEvent } from '../shared/protocol';
import type { Rng } from '../shared/rng';

export class SPlayer {
  ws: WebSocket | null = null;
  level = 1;
  body: Body = makeBody();
  /** Flags reported by the client (humans) or computed (bots). */
  flags = 0;
  ping = 0;
  /** Participant of the current round. */
  inRound = false;
  /** Not eliminated (meaningful for participants). */
  alive = true;
  /** Spectator ghost (eliminated or joined mid-round). */
  ghost = false;
  team = -1;
  /** In-round score (HUD + default ffa ranking). */
  score = 0;
  elimAt = 0;
  finishedAt = 0;
  invulnUntil = 0;
  lastHitBy: { id: string; at: number } | null = null;
  emote = '';
  emoteUntil = 0;
  punchAt = 0;
  /** Per-round scratch space for game logic. Reset every round. */
  data: Record<string, any> = {};
  /** Per-round stats (sent with rewards → achievements). */
  stats: Record<string, number> = {};
  /** Bot input (humans: unused). */
  input: MoveInput = { mx: 0, mz: 0, jump: false, dash: false };
  brain: Record<string, any> = {};
  cd: Record<string, number> = {};
  lastMsgAt = Date.now();
  chatTimes: number[] = [];

  constructor(
    public id: string,
    public name: string,
    public look: Look,
    public bot: boolean,
  ) {}

  get pos(): V3 {
    return this.body.pos;
  }
  /** Alive participant that can interact with the game. */
  get active(): boolean {
    return this.inRound && this.alive && !this.ghost;
  }
}

export interface BotIntent {
  /** Walk to this point. */
  to?: V3;
  /** Or walk in this XZ direction. */
  dir?: { x: number; z: number };
  /** 0..1 walking speed. */
  speed?: number;
  jump?: boolean;
  dash?: boolean;
  punch?: boolean;
  /** Special action (same as a human pressing R). */
  special?: boolean;
  /** Face/aim at this point for punch/special. */
  face?: V3;
  /** Ignore edge avoidance (deliberate drops). */
  reckless?: boolean;
  /** Play an emote. */
  emote?: string;
}

export interface ProjectileOpts {
  kind: string;
  owner: string;
  pos: V3;
  vel: V3;
  gravity?: number;
  radius?: number;
  life?: number;
  color?: string;
  /** Collide with players (default true). */
  hitPlayers?: boolean;
  /** Collide with world colliders (default true). */
  hitWorld?: boolean;
  /** Bounce off the world instead of dying (restitution 0..1). */
  bounce?: number;
  onHit?: (target: SPlayer, pr: Projectile) => void;
  onWorld?: (pr: Projectile) => void;
  onExpire?: (pr: Projectile) => void;
  data?: Record<string, any>;
}

export interface Projectile extends Required<Pick<ProjectileOpts, 'kind' | 'owner' | 'pos' | 'vel' | 'gravity' | 'radius' | 'life' | 'hitPlayers' | 'hitWorld'>> {
  id: number;
  color?: string;
  bounce?: number;
  dead: boolean;
  opts: ProjectileOpts;
  data: Record<string, any>;
}

/** API every server-side mini-game receives. */
export interface ServerGameCtx {
  readonly def: GameDef;
  readonly arena: Arena;
  readonly rng: Rng;
  readonly mutators: string[];
  readonly finale: boolean;
  /** Arena time in seconds since play started. */
  t(): number;
  /** Server wall clock (ms). */
  now(): number;
  /** All round participants (alive or not). */
  players(): SPlayer[];
  /** Alive, non-ghost participants. */
  alive(): SPlayer[];
  get(id: string): SPlayer | undefined;
  eliminate(p: SPlayer, opts?: { by?: string; reason?: string; silent?: boolean }): void;
  /** Respawn at a spawn point (or pos) with short invulnerability. */
  respawn(p: SPlayer, pos?: V3, invulnSec?: number): void;
  teleport(p: SPlayer, pos: V3): void;
  knock(p: SPlayer, impulse: V3, stun?: number, by?: string): void;
  freeze(p: SPlayer, on: boolean): void;
  addScore(p: SPlayer, n: number): void;
  setScore(p: SPlayer, n: number): void;
  setTeam(p: SPlayer, team: number): void;
  stat(p: SPlayer, key: string, n?: number): void;
  /** Game-specific event → ClientGame.event (k is forced to 'g'). */
  event(e: Record<string, any>, to?: SPlayer): void;
  /** Raw core event (knock, sfx, fx…) — prefer the helpers. */
  raw(e: GameEvent, to?: SPlayer): void;
  sfx(id: string, pos?: V3, to?: SPlayer): void;
  fx(kind: string, pos: V3, opts?: { c?: string; n?: number; s?: number }): void;
  /** Host voice line category (see shared/voiceLines.ts). */
  say(cat: string): void;
  toast(text: string, to?: SPlayer): void;
  big(text: string, opts?: { color?: string; to?: SPlayer; ms?: number }): void;
  feed(text: string): void;
  spawnProjectile(o: ProjectileOpts): Projectile;
  projectiles(): Projectile[];
  /** End the round now. */
  end(): void;
  rankByScore(): string[][];
  rankByElim(): string[][];
  physFor(p: SPlayer): PhysParams;
  /** Default bot brain (wander + push). */
  defaultBot(p: SPlayer, dt: number): BotIntent;
  /** Room-level escape hatch. */
  readonly room: unknown;
}

export interface ServerGame {
  /** Called when play starts (t = 0). */
  start?(): void;
  /** Every server tick (30 Hz) while playing. */
  update?(dt: number, t: number): void;
  /** Return true to consume the action (default punch is skipped). a: 'punch' | 'special' | custom. */
  onAction?(p: SPlayer, a: string, dir: V3, x?: any): boolean | void;
  /** Player fell below killY or touched a kill surface. Default: elim → eliminate, else respawn. */
  onFall?(p: SPlayer): void;
  /** After a default punch hits someone. */
  onHit?(attacker: SPlayer, victim: SPlayer): void;
  /** Two active players overlap (checked every tick). */
  onTouch?(a: SPlayer, b: SPlayer): void;
  onEmote?(p: SPlayer, emote: string): void;
  /** Compact state merged into every snapshot (standard keys: off, warn, sc, tm, lv, it). */
  state?(): Record<string, any>;
  /** Ranking groups, best first (ties share a group). */
  results?(): string[][];
  /** Early end condition. */
  isOver?(): boolean;
  /** Custom bot brain. Return undefined to use the default. */
  bot?(b: SPlayer, dt: number): BotIntent | void;
  /** Round finished (cleanup). */
  end?(): void;
}

export type ServerGameFactory = (ctx: ServerGameCtx) => ServerGame;
