import type * as THREE from 'three';
import type { Arena } from '../../shared/arena';
import type { GameDef } from '../../shared/games/types';
import type { C2S, GameEvent, ShowState } from '../../shared/protocol';
import type { ArenaView } from '../engine/arenaView';
import type { Assets } from '../engine/assets';
import type { AudioEngine } from '../engine/audio';
import type { Labels } from '../engine/labels';
import type { Fx } from '../engine/particles';
import type { LocalPlayer } from '../world/local';
import type { PlayerView } from '../world/players';

export interface HudApi {
  big(text: string, color?: string, ms?: number): void;
  toast(text: string): void;
  feed(text: string): void;
}

/** Everything a client-side mini-game module may use. */
export interface ClientGameCtx {
  scene: THREE.Scene;
  /** Add your objects here — removed and disposed automatically when the round ends. */
  root: THREE.Group;
  camera: THREE.PerspectiveCamera;
  arena: Arena;
  def: GameDef;
  /** Auto-built meshes for colliders (meshFor(id)), handles standard state keys off/warn. */
  view: ArenaView;
  show(): ShowState;
  meId: string;
  players: Map<string, PlayerView>;
  me(): PlayerView | undefined;
  local: LocalPlayer;
  /** Arena time in seconds, synced with the server (negative during intro/countdown). */
  t(): number;
  /** Latest game state from the last snapshot (g). */
  state(): Record<string, any>;
  audio: AudioEngine;
  fx: Fx;
  assets: Assets;
  labels: Labels;
  hud: HudApi;
  mutators: string[];
  /** Send a game action to the server ('special', or custom names handled in ServerGame.onAction). */
  send(a: string, dir?: { x: number; y: number; z: number }, x?: unknown): void;
  sendRaw(msg: C2S): void;
  /** Open a UI panel by name ('wardrobe', 'settings', 'jukebox', …). */
  openPanel(name: string): void;
}

export interface ClientGame {
  init?(): void;
  /** Every snapshot: g = server ServerGame.state() (+ standard keys). */
  state?(g: Record<string, any>): void;
  /** Game-specific events (sent with ctx.event on the server; k === 'g'). */
  event?(e: GameEvent): void;
  /** Every frame. t = arena time. */
  update?(dt: number, t: number): void;
  /** Extra HUD lines (e.g. «Звёзд: 5», «Бомба у: Катя»). */
  hudLines?(): string[] | undefined;
  /** Emoji icon over a player's head (e.g. 💣 for the bomb holder). Overrides state.it. */
  playerIcon?(id: string): string | undefined;
  dispose?(): void;
}

export type ClientGameFactory = (ctx: ClientGameCtx) => ClientGame;
