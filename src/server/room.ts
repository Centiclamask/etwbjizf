// A room = one lobby of friends. Owns the show director (phases), the active arena/game, bots and networking.

import type { WebSocket } from 'ws';
import type { Arena } from '../shared/arena';
import { BOT_NAMES, EMOTES, MAX_NAME, MAX_PLAYERS, PHASE_MS, PLACE_POINTS, SNAP_HZ, SOUNDBOARD } from '../shared/constants';
import { randomLook, sanitizeLook } from '../shared/cosmetics';
import { GAMES, PLAYABLE } from '../shared/games';
import type { GameDef } from '../shared/games/types';
import { type V3, arr3, clamp, fromArr, v3, vcopy } from '../shared/math';
import { MUTATOR_BY_ID, mutatorFlags, mutatorForce, physFor, rollMutators } from '../shared/mutators';
import { type Contact, type PhysParams, PUNCH_FORCE, PUNCH_RANGE, PUNCH_STUN, PUNCH_UP, applyKnock, sphereVsCollider, stepBody } from '../shared/physics';
import { F, type C2S, type GameEvent, type PlayerInfo, type RoomSettings, type S2C, type ShowState } from '../shared/protocol';
import { Rng } from '../shared/rng';
import { pickVoice } from '../shared/voiceLines';
import { defaultBrain, driveBot } from './bots';
import { SERVER_GAMES } from './games';
import { type BotIntent, type Projectile, type ProjectileOpts, type ServerGame, type ServerGameCtx, SPlayer } from './types';

const CLIENT_FLAG_MASK = F.GROUNDED | F.DASH | F.STUN | F.MOVING | F.PUNCH | F.AIRJUMP;
const BRANDS = ['gravikola', 'quarkoffee', 'blackhole_burger', 'moon_cheese', 'nebula_taxi', 'meteor_insurance', 'plyuh_shampoo', 'astro_socks', 'quark_bank', 'robonanny', 'comet_gum', 'singularity_vac', 'supernova_noodles', 'orbit_fitness', 'teleport_express', 'neuro_slippers'];
const CHAOS = ['gravity_glitch', 'speed_boost', 'confetti_storm', 'applause', 'sponsor'];

let idSeq = 0;
const newId = (prefix: string) => `${prefix}${(++idSeq).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export interface RoomOpts {
  headless?: boolean;
  clock?: () => number;
  seed?: number;
}

export class Room {
  players = new Map<string, SPlayer>();
  hostId = '';
  settings: RoomSettings = { rounds: 5, autostart: true, mutatorChance: 0.45, fillBots: 0, pool: [...PLAYABLE], chaos: true };
  show: ShowState;
  def!: GameDef;
  arena!: Arena;
  game!: ServerGame;
  ctx!: ServerGameCtx;
  rng: Rng;
  projectiles: Projectile[] = [];
  errors: string[] = [];
  /** Debug: forced game queue and mutators (URL params / sim). */
  forceGames: string[] = [];
  forceMutators: string[] | null = null;
  readonly now: () => number;
  private projSeq = 1;
  private bcast: GameEvent[] = [];
  private direct = new Map<string, GameEvent[]>();
  private lastTick: number;
  private snapAcc = 0;
  private elimOrder: string[] = [];
  private recent: string[] = [];
  private chaosAt = 0;
  private chaos: { id: string; until: number } | null = null;
  private said10 = false;
  private overAt = 0;
  private nextIdle = 0;
  private lastSay = 0;
  private rosterAt = 0;
  private flags = new Set<string>();
  private physCache = new Map<string, PhysParams>();
  private scheduled: { at: number; fn: () => void }[] = [];
  private botSeq = 0;
  emptySince = 0;

  constructor(
    public code: string,
    public opts: RoomOpts = {},
  ) {
    this.now = opts.clock || Date.now;
    this.rng = new Rng(opts.seed ?? (Date.now() ^ (Math.random() * 1e9)));
    this.lastTick = this.now();
    this.show = {
      phase: 'hub',
      endsAt: 0,
      round: 0,
      rounds: this.settings.rounds,
      finale: false,
      game: 'hub',
      seed: 0,
      mutators: [],
      roundStart: this.now(),
      participants: [],
      voteOptions: [],
      votes: {},
      scores: {},
      episode: 0,
      arenaN: 1,
    };
    this.loadArena('hub', 0, []);
  }

  // ------------------------------------------------------------------ networking

  send(p: SPlayer, msg: S2C): void {
    if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }
  broadcast(msg: S2C): void {
    if (this.opts.headless) return;
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(s);
  }
  emit(e: GameEvent, to?: SPlayer): void {
    if (to) {
      if (to.bot) return;
      let q = this.direct.get(to.id);
      if (!q) this.direct.set(to.id, (q = []));
      q.push(e);
    } else this.bcast.push(e);
  }
  private flush(): void {
    if (this.bcast.length) {
      this.broadcast({ t: 'evs', e: this.bcast });
      this.bcast = [];
    }
    for (const [id, evs] of this.direct) {
      const p = this.players.get(id);
      if (p && evs.length) this.send(p, { t: 'evs', e: evs });
    }
    this.direct.clear();
  }
  broadcastShow(): void {
    this.show.rounds = this.settings.rounds;
    this.broadcast({ t: 'show', s: this.show });
  }
  roster(): PlayerInfo[] {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, look: p.look, bot: p.bot, host: p.id === this.hostId, level: p.level, ping: p.ping }));
  }
  broadcastRoster(): void {
    this.broadcast({ t: 'roster', players: this.roster() });
  }
  humans(): SPlayer[] {
    return [...this.players.values()].filter((p) => !p.bot);
  }
  systemChat(m: string): void {
    this.broadcast({ t: 'chat', from: '', name: 'Квазар', m, sys: true });
  }

  // ------------------------------------------------------------------ players

  join(ws: WebSocket | null, name: string, look: unknown, level = 1): SPlayer {
    const clean = (name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME) || `Плюх-${Math.floor(Math.random() * 900 + 100)}`;
    const p = new SPlayer(newId('p'), clean, sanitizeLook(look), false);
    p.ws = ws;
    p.level = clamp(Math.floor(level) || 1, 1, 999);
    if (this.players.size >= MAX_PLAYERS) {
      const bot = [...this.players.values()].find((b) => b.bot);
      if (bot) this.removePlayer(bot.id);
    }
    this.players.set(p.id, p);
    const host = this.players.get(this.hostId);
    if (!host || host.bot) this.hostId = p.id;
    this.placeNewcomer(p);
    this.emptySince = 0;
    this.send(p, { t: 'welcome', id: p.id, room: this.code, now: this.now(), settings: this.settings });
    this.send(p, { t: 'show', s: this.show });
    this.broadcastRoster();
    this.systemChat(`${p.name} на станции!`);
    if (this.humans().length > 1) this.say('player_join');
    else this.say('welcome');
    return p;
  }

  addBot(): SPlayer | null {
    if (this.players.size >= MAX_PLAYERS) return null;
    const used = new Set([...this.players.values()].map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || `Бот-${++this.botSeq}`;
    const p = new SPlayer(newId('b'), name, randomLook(this.rng), true);
    p.level = this.rng.int(1, 25);
    this.players.set(p.id, p);
    this.placeNewcomer(p);
    this.broadcastRoster();
    return p;
  }

  removeBot(): void {
    const bots = [...this.players.values()].filter((p) => p.bot);
    const b = bots[bots.length - 1];
    if (b) this.removePlayer(b.id);
  }

  fillBots(target: number): void {
    target = clamp(target, 0, MAX_PLAYERS);
    while (this.players.size < target && this.addBot());
    let bots = [...this.players.values()].filter((p) => p.bot);
    while (this.players.size > target && bots.length) {
      this.removePlayer(bots.pop()!.id);
      bots = [...this.players.values()].filter((p) => p.bot);
    }
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.active && this.show.phase === 'play' && this.def.mode !== 'free') {
      p.alive = false;
      p.elimAt = this.now();
      this.elimOrder.push(p.id);
    }
    this.players.delete(id);
    delete this.show.scores[id];
    delete this.show.votes[id];
    if (this.hostId === id) this.hostId = this.humans()[0]?.id || '';
    if (!p.bot) this.systemChat(`${p.name} покинул станцию`);
    if (!this.humans().length) this.emptySince = this.now();
    this.broadcastRoster();
  }

  private placeNewcomer(p: SPlayer): void {
    const ph = this.show.phase;
    p.data = {};
    p.stats = {};
    p.score = 0;
    if (ph === 'hub' || ph === 'vote') {
      p.inRound = true;
      p.alive = true;
      p.ghost = false;
      this.respawn(p, undefined, 0.5);
    } else {
      p.inRound = false;
      p.alive = false;
      p.ghost = true;
      this.teleport(p, v3(this.arena.center.x, this.arena.center.y + 10, this.arena.center.z + 6));
    }
    this.show.scores[p.id] ??= 0;
  }

  // ------------------------------------------------------------------ messages

  onMessage(p: SPlayer, m: C2S): void {
    p.lastMsgAt = this.now();
    switch (m.t) {
      case 'st': {
        if (!Array.isArray(m.p) || !Array.isArray(m.v)) return;
        const pos = fromArr(m.p), vel = fromArr(m.v);
        if (!Number.isFinite(pos.x + pos.y + pos.z + vel.x + vel.y + vel.z)) return;
        if (!p.body.frozen) {
          p.body.pos = pos;
          p.body.vel = vel;
        }
        p.body.yaw = Number(m.y) || 0;
        p.flags = (Number(m.f) | 0) & CLIENT_FLAG_MASK;
        p.body.grounded = !!(p.flags & F.GROUNDED);
        break;
      }
      case 'act':
        this.handleAction(p, String(m.a), fromArr(m.d), m.x);
        break;
      case 'chat': {
        const text = String(m.m || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 140);
        const t = this.now();
        p.chatTimes = p.chatTimes.filter((x) => t - x < 5000);
        if (!text || p.chatTimes.length >= 5) return;
        p.chatTimes.push(t);
        this.broadcast({ t: 'chat', from: p.id, name: p.name, m: text });
        break;
      }
      case 'emote':
        this.doEmote(p, String(m.e));
        break;
      case 'sound': {
        const s = String(m.s);
        if (!SOUNDBOARD.includes(s) || !this.cooldown(p, 'sound', 2500)) return;
        this.emit({ k: 'sound', id: p.id, s });
        break;
      }
      case 'vote':
        if (this.show.phase === 'vote' && this.show.voteOptions.includes(m.g)) {
          this.show.votes[p.id] = m.g;
          this.broadcastShow();
        }
        break;
      case 'look':
        p.look = sanitizeLook(m.look);
        if (m.level) p.level = clamp(Math.floor(m.level) || 1, 1, 999);
        this.broadcastRoster();
        break;
      case 'host':
        if (p.id === this.hostId) this.hostCommand(m.c, m.x);
        break;
      case 'ping':
        this.send(p, { t: 'pong', c: m.c, now: this.now() });
        break;
      case 'rtc': {
        const to = this.players.get(String(m.to));
        if (to && !to.bot) this.send(to, { t: 'rtc', from: p.id, x: m.x });
        break;
      }
    }
  }

  private cooldown(p: SPlayer, key: string, ms: number): boolean {
    const t = this.now();
    if ((p.cd[key] || 0) > t) return false;
    p.cd[key] = t + ms;
    return true;
  }

  doEmote(p: SPlayer, e: string): void {
    if (!EMOTES.includes(e) || !this.cooldown(p, 'emote', 700)) return;
    p.emote = e;
    p.emoteUntil = this.now() + 2600;
    p.stats.emotes = (p.stats.emotes || 0) + 1;
    this.emit({ k: 'emote', id: p.id, e });
    if (this.show.phase === 'play') this.safe(() => this.game.onEmote?.(p, e));
  }

  hostCommand(c: string, x: any): void {
    const ph = this.show.phase;
    switch (c) {
      case 'start':
        if (x && Array.isArray(x.games)) this.forceGames = x.games.filter((g: string) => GAMES[g] && PLAYABLE.includes(g));
        if (x && Array.isArray(x.mutators)) this.forceMutators = x.mutators.filter((m: string) => MUTATOR_BY_ID[m]);
        if (x && Number.isFinite(x.bots)) this.fillBots(this.humans().length + Number(x.bots));
        if (ph === 'hub') this.startEpisode();
        break;
      case 'skip':
        if (ph === 'vote') this.finishVote();
        else if (ph === 'intro' || ph === 'countdown') this.enterPlay();
        else if (ph === 'play') this.enterResults();
        else if (ph === 'results') this.afterResults();
        else if (ph === 'podium') this.enterHub();
        break;
      case 'stop':
        this.enterHub(false);
        break;
      case 'settings': {
        const s = this.settings;
        if (x && typeof x === 'object') {
          if ([3, 5, 7, 10].includes(x.rounds)) s.rounds = x.rounds;
          if (typeof x.autostart === 'boolean') s.autostart = x.autostart;
          if (Number.isFinite(x.mutatorChance)) s.mutatorChance = clamp(x.mutatorChance, 0, 1);
          if (Number.isFinite(x.fillBots)) s.fillBots = clamp(Math.floor(x.fillBots), 0, MAX_PLAYERS);
          if (Array.isArray(x.pool)) {
            const pool = x.pool.filter((g: string) => PLAYABLE.includes(g));
            if (pool.length) s.pool = pool;
          }
          if (typeof x.chaos === 'boolean') s.chaos = x.chaos;
        }
        this.broadcast({ t: 'settings', settings: s });
        this.broadcastShow();
        break;
      }
      case 'addbot':
        if (this.addBot() && this.rng.chance(0.5)) this.say('bot_join');
        break;
      case 'rmbot':
        this.removeBot();
        break;
      case 'kick': {
        const t = this.players.get(String(x));
        if (t && t.id !== this.hostId) {
          if (t.ws) t.ws.close(4000, 'kicked');
          this.removePlayer(t.id);
        }
        break;
      }
    }
  }

  // ------------------------------------------------------------------ actions & physics helpers

  physFor(p: SPlayer): PhysParams {
    let P = this.physCache.get(this.def.id + (this.chaos?.id || ''));
    if (!P) {
      P = physFor(this.show.mutators, this.def.phys);
      if (this.chaos?.id === 'gravity_glitch') P.gravity *= 0.45;
      if (this.chaos?.id === 'speed_boost') P.speed *= 1.3;
      this.physCache.set(this.def.id + (this.chaos?.id || ''), P);
    }
    return p.data.phys ? { ...P, ...p.data.phys } : P;
  }

  private liveActions(): boolean {
    const ph = this.show.phase;
    return ph === 'play' || ph === 'hub' || ph === 'vote' || ph === 'results';
  }

  handleAction(p: SPlayer, a: string, dir: V3, x?: any): void {
    if (a === 'fell') {
      if (p.active) this.handleFall(p);
      return;
    }
    if (a === 'tomato') {
      if (p.ghost) this.throwTomato(p, dir);
      return;
    }
    if (!p.active || !this.liveActions() || p.body.frozen) return;
    const l = Math.hypot(dir.x, dir.z);
    const d = l > 1e-4 ? v3(dir.x / l, 0, dir.z / l) : v3(Math.sin(p.body.yaw), 0, Math.cos(p.body.yaw));
    let consumed = false;
    this.safe(() => {
      consumed = !!this.game.onAction?.(p, a, d, x);
    });
    if (!consumed && a === 'punch') this.doPunch(p, d);
  }

  doPunch(p: SPlayer, d: V3): void {
    const P = this.physFor(p);
    if (!this.cooldown(p, 'punch', P.punchCd * 1000)) return;
    p.punchAt = this.now();
    this.emit({ k: 'punch', id: p.id });
    const reach = PUNCH_RANGE * Math.max(1, P.scale);
    for (const q of this.players.values()) {
      if (q === p || !q.active) continue;
      const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, dy = q.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + q.body.radius * 0.5 || Math.abs(dy) > 1.7 * P.scale) continue;
      const dot = dist > 1e-3 ? (dx * d.x + dz * d.z) / dist : 1;
      if (dot < 0.55 && dist > 0.9) continue;
      const nx = dist > 1e-3 ? dx / dist : d.x, nz = dist > 1e-3 ? dz / dist : d.z;
      const f = PUNCH_FORCE * P.knockDealt * (q.data.knockMul ?? 1);
      this.knock(q, v3(nx * f, PUNCH_UP * Math.sqrt(P.knockDealt), nz * f), PUNCH_STUN, p.id);
      this.emit({ k: 'sfx', s: 'hit', p: arr3(q.pos) });
      this.emit({ k: 'fx', f: 'hit', p: arr3(q.pos), c: p.look.color });
      p.stats.hits = (p.stats.hits || 0) + 1;
      this.safe(() => this.game.onHit?.(p, q));
    }
  }

  knock(p: SPlayer, imp: V3, stun = PUNCH_STUN, by?: string): void {
    if (p.invulnUntil > this.now() || !p.active) return;
    // Simultaneous hits from several attackers must not stack into a rocket launch.
    const t = this.now();
    const recent = t - (p.data._knockAt || 0) < 300;
    p.data._knockAt = t;
    if (recent) imp = v3(imp.x * 0.3, imp.y * 0.2, imp.z * 0.3);
    if (by) p.lastHitBy = { id: by, at: this.now() };
    if (p.bot) applyKnock(p.body, imp, stun, this.physFor(p));
    this.emit({ k: 'knock', id: p.id, v: arr3(imp), s: stun });
  }

  respawn(p: SPlayer, pos?: V3, invuln = 1.5): void {
    const sp = pos ? vcopy(pos) : this.pickSpawn(p);
    p.body.pos = vcopy(sp);
    p.body.vel = v3();
    p.body.stun = 0;
    p.invulnUntil = this.now() + invuln * 1000;
    this.emit({ k: 'tp', id: p.id, p: arr3(sp), r: 1 });
  }

  teleport(p: SPlayer, pos: V3): void {
    p.body.pos = vcopy(pos);
    p.body.vel = v3();
    this.emit({ k: 'tp', id: p.id, p: arr3(pos) });
  }

  private pickSpawn(p: SPlayer): V3 {
    const sp = this.arena.spawns;
    let best = sp[0], bestScore = -1;
    for (let i = 0; i < Math.min(sp.length, 12); i++) {
      const s = sp[this.rng.int(0, sp.length - 1)];
      let near = 1e9;
      for (const q of this.players.values()) if (q !== p && q.active) near = Math.min(near, Math.hypot(q.pos.x - s.x, q.pos.z - s.z));
      if (near > bestScore) {
        bestScore = near;
        best = s;
      }
    }
    return vcopy(best);
  }

  freeze(p: SPlayer, on: boolean): void {
    p.body.frozen = on;
    p.data.frozen = on;
    this.emit({ k: 'freeze', id: p.id, on });
  }

  eliminate(p: SPlayer, o: { by?: string; reason?: string; silent?: boolean } = {}): void {
    if (!p.alive || !p.inRound) return;
    p.alive = false;
    p.ghost = true;
    p.body.frozen = false;
    p.elimAt = this.now();
    this.elimOrder.push(p.id);
    const by = o.by ? this.players.get(o.by) : undefined;
    this.emit({ k: 'elim', id: p.id, by: o.by, r: o.reason });
    if (!o.silent) {
      this.emit({ k: 'sfx', s: 'elim', p: arr3(p.pos) });
      this.feed(by ? `${by.name} ➜ ${p.name}` : `${p.name} выбыл${o.reason ? ` (${o.reason})` : ''}`);
      if (this.elimOrder.length === 1) this.say('first_elim', 2);
      else if (this.rng.chance(0.35)) this.say(this.rng.chance(0.7) ? 'elim' : 'taunt', 1);
    }
    this.teleport(p, v3(this.arena.center.x, Math.max(this.arena.center.y, p.pos.y, 0) + 9, this.arena.center.z + 5));
  }

  handleFall(p: SPlayer): void {
    const t = this.now();
    if ((p.data._fallGuard || 0) > t) return;
    p.data._fallGuard = t + 600;
    p.stats.falls = (p.stats.falls || 0) + 1;
    if (p.lastHitBy && t - p.lastHitBy.at < 5000) {
      const a = this.players.get(p.lastHitBy.id);
      if (a && a !== p) {
        a.stats.pushoffs = (a.stats.pushoffs || 0) + 1;
        if (this.show.phase === 'play' && this.def.mode !== 'elim') this.feed(`${a.name} столкнул ${p.name}`);
      }
    }
    this.emit({ k: 'sfx', s: 'fall', p: arr3(p.pos) });
    if (this.show.phase !== 'play') {
      this.respawn(p, undefined, 0.8);
      return;
    }
    if (this.game.onFall) this.safe(() => this.game.onFall!(p));
    else if (this.def.mode === 'elim') this.eliminate(p, { by: p.lastHitBy && t - p.lastHitBy.at < 5000 ? p.lastHitBy.id : undefined });
    else this.respawn(p);
    p.lastHitBy = null;
  }

  private throwTomato(p: SPlayer, dir: V3): void {
    if (!this.cooldown(p, 'tomato', 3500)) return;
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const d = v3(dir.x / l, dir.y / l, dir.z / l);
    this.emit({ k: 'sfx', s: 'tomato', p: arr3(p.pos) });
    this.spawnProjectile({
      kind: 'tomato',
      owner: p.id,
      pos: v3(p.pos.x + d.x, p.pos.y + d.y, p.pos.z + d.z),
      vel: v3(d.x * 26, d.y * 26 + 3, d.z * 26),
      gravity: 12,
      radius: 0.4,
      life: 4,
      color: '#ff3b30',
      onHit: (q) => {
        this.knock(q, v3(d.x * 6, 3, d.z * 6), 0.25, p.id);
        this.emit({ k: 'tomato_hit', id: q.id, by: p.id });
        this.emit({ k: 'sfx', s: 'tomato_hit', p: arr3(q.pos) });
        p.stats.tomatoes = (p.stats.tomatoes || 0) + 1;
        if (this.rng.chance(0.15)) this.say('tomato', 0);
      },
      onWorld: (pr) => this.emit({ k: 'fx', f: 'splat', p: arr3(pr.pos), c: '#ff3b30' }),
    });
  }

  spawnProjectile(o: ProjectileOpts): Projectile {
    const pr: Projectile = {
      id: this.projSeq++,
      kind: o.kind,
      owner: o.owner,
      pos: vcopy(o.pos),
      vel: vcopy(o.vel),
      gravity: o.gravity ?? 0,
      radius: o.radius ?? 0.3,
      life: o.life ?? 3,
      hitPlayers: o.hitPlayers ?? true,
      hitWorld: o.hitWorld ?? true,
      color: o.color,
      bounce: o.bounce,
      dead: false,
      opts: o,
      data: o.data || {},
    };
    this.projectiles.push(pr);
    return pr;
  }

  private updateProjectiles(dt: number): void {
    const c: Contact = { nx: 0, ny: 0, nz: 0, depth: 0, px: 0, py: 0, pz: 0 };
    for (const pr of this.projectiles) {
      if (pr.dead) continue;
      pr.life -= dt;
      if (pr.life <= 0) {
        pr.dead = true;
        this.safe(() => pr.opts.onExpire?.(pr));
        continue;
      }
      pr.vel.y -= pr.gravity * dt;
      const sp = Math.hypot(pr.vel.x, pr.vel.y, pr.vel.z);
      const n = clamp(Math.ceil((sp * dt) / Math.max(0.1, pr.radius * 0.8)), 1, 10);
      const h = dt / n;
      for (let i = 0; i < n && !pr.dead; i++) {
        pr.pos.x += pr.vel.x * h;
        pr.pos.y += pr.vel.y * h;
        pr.pos.z += pr.vel.z * h;
        if (pr.hitWorld) {
          for (const col of this.arena.colliders) {
            if (!col.enabled || col.trigger) continue;
            if (!sphereVsCollider(col, pr.pos, pr.radius, c)) continue;
            if (pr.bounce) {
              pr.pos.x += c.nx * c.depth;
              pr.pos.y += c.ny * c.depth;
              pr.pos.z += c.nz * c.depth;
              const vn = pr.vel.x * c.nx + pr.vel.y * c.ny + pr.vel.z * c.nz;
              if (vn < 0) {
                pr.vel.x -= (1 + pr.bounce) * vn * c.nx;
                pr.vel.y -= (1 + pr.bounce) * vn * c.ny;
                pr.vel.z -= (1 + pr.bounce) * vn * c.nz;
              }
            } else {
              pr.dead = true;
              this.safe(() => pr.opts.onWorld?.(pr));
              break;
            }
          }
        }
        if (pr.hitPlayers && !pr.dead) {
          for (const q of this.players.values()) {
            if (!q.active || q.id === pr.owner) continue;
            const d = Math.hypot(q.pos.x - pr.pos.x, q.pos.y - pr.pos.y, q.pos.z - pr.pos.z);
            if (d < pr.radius + q.body.radius) {
              pr.dead = true;
              this.safe(() => pr.opts.onHit?.(q, pr));
              break;
            }
          }
        }
      }
      if (pr.pos.y < this.arena.killY - 30) pr.dead = true;
    }
    this.projectiles = this.projectiles.filter((p) => !p.dead);
  }

  say(cat: string, prio = 1): void {
    const t = this.now();
    if (prio < 2 && t - this.lastSay < 2200) return;
    const line = pickVoice(cat, () => this.rng.next());
    if (!line) return;
    this.lastSay = t;
    this.emit({ k: 'say', l: line.id });
  }
  feed(text: string): void {
    this.emit({ k: 'feed', m: text });
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      const msg = `[${this.def?.id}] ${(e as Error)?.stack || e}`;
      if (this.errors.length < 50) this.errors.push(msg);
      console.error(msg);
    }
  }

  private schedule(ms: number, fn: () => void): void {
    this.scheduled.push({ at: this.now() + ms, fn });
  }

  // ------------------------------------------------------------------ arena / round lifecycle

  arenaTime(): number {
    return (this.now() - this.show.roundStart) / 1000;
  }

  private loadArena(gameId: string, seed: number, mutators: string[]): void {
    const def = GAMES[gameId] || GAMES.hub;
    this.def = def;
    this.show.game = def.id;
    this.show.seed = seed;
    this.show.mutators = mutators;
    this.flags = mutatorFlags(mutators);
    this.physCache.clear();
    this.chaos = null;
    this.projectiles = [];
    this.elimOrder = [];
    this.show.arenaN = Math.max(1, this.players.size);
    this.arena = def.createArena({ seed, players: this.show.arenaN, mutators });
    this.ctx = this.makeCtx();
    const factory = SERVER_GAMES[def.id] || SERVER_GAMES.generic;
    this.game = {};
    this.safe(() => {
      this.game = factory(this.ctx);
    });
  }

  private resetRoundState(p: SPlayer, participant: boolean): void {
    p.inRound = participant;
    p.alive = participant;
    p.ghost = !participant;
    p.team = -1;
    p.score = 0;
    p.elimAt = 0;
    p.finishedAt = 0;
    p.data = {};
    p.stats = {};
    p.lastHitBy = null;
    p.body.stun = 0;
    p.body.frozen = false;
    p.invulnUntil = 0;
  }

  enterHub(afterEpisode = false): void {
    this.show.phase = 'hub';
    this.show.roundStart = this.now();
    this.show.voteOptions = [];
    this.show.votes = {};
    this.show.participants = [...this.players.keys()];
    this.loadArena('hub', 0, []);
    for (const p of this.players.values()) {
      this.resetRoundState(p, true);
      this.respawn(p, undefined, 0.5);
    }
    this.show.endsAt = afterEpisode && this.settings.autostart ? this.now() + PHASE_MS.hubAutostart : 0;
    this.nextIdle = this.now() + 20000;
    this.broadcastShow();
    this.emit({ k: 'music', m: 'hub' });
  }

  startEpisode(): void {
    if (this.settings.fillBots > 0) this.fillBots(Math.max(this.settings.fillBots, this.humans().length));
    this.show.episode++;
    this.show.round = 0;
    this.show.rounds = this.settings.rounds;
    this.show.scores = {};
    for (const id of this.players.keys()) this.show.scores[id] = 0;
    this.show.champion = this.show.champion;
    this.emit({ k: 'cutscene', c: 'episode_start' });
    this.say('episode_start', 2);
    this.enterVote();
  }

  private enterVote(): void {
    this.show.round++;
    this.show.finale = this.show.round >= this.settings.rounds;
    if (this.def.id !== 'hub') {
      this.show.roundStart = this.now();
      this.loadArena('hub', 0, []);
      for (const p of this.players.values()) {
        this.resetRoundState(p, true);
        this.respawn(p, undefined, 0.5);
      }
    }
    this.show.phase = 'vote';
    this.show.votes = {};
    const forced = this.forceGames.length ? this.forceGames.shift()! : '';
    this.show.voteOptions = forced ? [forced] : this.pickVoteOptions(3);
    this.show.endsAt = this.now() + (forced ? 2500 : PHASE_MS.vote);
    this.broadcastShow();
    if (this.show.finale) this.say('finale', 2);
    else if (this.show.round > 1 || this.rng.chance(0.5)) this.say('vote', 1);
    if (this.settings.chaos && this.rng.chance(0.3)) this.schedule(5500, () => this.say(`ad_${this.rng.pick(BRANDS)}`, 1));
  }

  private pickVoteOptions(n: number): string[] {
    const humans = this.players.size;
    let pool = this.settings.pool.filter((g) => GAMES[g]?.ready && (GAMES[g].minPlayers || 1) <= Math.max(humans, 1));
    if (this.show.finale) {
      const fin = pool.filter((g) => GAMES[g].finaleOk);
      if (fin.length >= 2) pool = fin;
    }
    if (!pool.length) pool = ['sumo'];
    const fresh = pool.filter((g) => !this.recent.includes(g));
    const src = this.rng.shuffle(fresh.length >= n ? fresh : [...pool]);
    const out: string[] = [];
    for (const g of src) if (out.length < n && !out.includes(g)) out.push(g);
    return out;
  }

  finishVote(): void {
    if (this.show.phase !== 'vote') return;
    const tally = new Map<string, number>();
    for (const g of Object.values(this.show.votes)) tally.set(g, (tally.get(g) || 0) + 1);
    let best: string[] = [];
    let max = -1;
    for (const g of this.show.voteOptions) {
      const c = tally.get(g) || 0;
      if (c > max) {
        max = c;
        best = [g];
      } else if (c === max) best.push(g);
    }
    const game = this.rng.pick(best.length ? best : this.show.voteOptions);
    const muts = this.forceMutators ?? rollMutators(this.rng, this.show.finale ? Math.max(0.6, this.settings.mutatorChance) : this.settings.mutatorChance);
    this.recent = [game, ...this.recent].slice(0, Math.min(4, Math.max(1, this.settings.pool.length - 3)));
    this.enterIntro(game, muts);
  }

  private enterIntro(gameId: string, mutators: string[]): void {
    const seed = this.rng.int(1, 2 ** 30);
    const now = this.now();
    this.show.phase = 'intro';
    this.show.roundStart = now + PHASE_MS.intro + PHASE_MS.countdown;
    this.show.endsAt = now + PHASE_MS.intro;
    this.show.voteOptions = [];
    this.loadArena(gameId, seed, mutators);
    const parts = [...this.players.values()];
    this.show.participants = parts.map((p) => p.id);
    const spawns = this.rng.shuffle([...this.arena.spawns]);
    parts.forEach((p, i) => {
      this.resetRoundState(p, true);
      p.body.frozen = true;
      const sp = spawns[i % spawns.length];
      this.teleport(p, v3(sp.x, sp.y, sp.z));
      this.show.scores[p.id] ??= 0;
    });
    if (this.def.mode === 'teams') {
      const teams = this.def.teams || 2;
      this.rng.shuffle(parts).forEach((p, i) => (p.team = i % teams));
    }
    this.said10 = false;
    this.overAt = 0;
    this.chaosAt = 0;
    this.broadcastShow();
    this.say(`game_${gameId}`, 2);
    this.schedule(3300, () => {
      if (mutators.length) mutators.forEach((m, i) => this.schedule(i * 2200, () => this.say(`mutator_${m}`, 2)));
      else if (this.rng.chance(0.3)) this.say('mutator_none', 1);
    });
  }

  private enterCountdown(): void {
    this.show.phase = 'countdown';
    this.show.endsAt = this.now() + PHASE_MS.countdown;
    this.broadcastShow();
  }

  enterPlay(): void {
    const now = this.now();
    this.show.phase = 'play';
    this.show.roundStart = now;
    this.show.endsAt = now + this.def.duration * 1000;
    for (const p of this.players.values()) if (p.inRound) p.body.frozen = false;
    this.safe(() => this.game.start?.());
    this.broadcastShow();
    this.say('go', 2);
  }

  enterResults(): void {
    if (this.show.phase !== 'play') return;
    let ranking: string[][] = [];
    this.safe(() => {
      ranking = this.game.results?.() || this.defaultRanking();
    });
    if (!ranking.length) ranking = this.defaultRanking();
    const participants = new Set(this.show.participants.filter((id) => this.players.has(id)));
    ranking = ranking.map((g) => g.filter((id) => participants.has(id))).filter((g) => g.length);
    const seen = new Set(ranking.flat());
    const rest = [...participants].filter((id) => !seen.has(id));
    if (rest.length) ranking.push(rest);
    const points: Record<string, number> = {};
    const mult = this.show.finale ? 2 : 1;
    if (this.def.mode === 'teams') {
      ranking.forEach((g, gi) => g.forEach((id) => (points[id] = (gi === 0 ? 9 : 3) * mult)));
    } else {
      let place = 0;
      for (const g of ranking) {
        const pts = (PLACE_POINTS[place] ?? 1) * mult;
        for (const id of g) points[id] = pts;
        place += g.length;
      }
    }
    for (const [id, pts] of Object.entries(points)) this.show.scores[id] = (this.show.scores[id] || 0) + pts;
    this.show.lastResults = { game: this.def.id, ranking, points };
    this.show.phase = 'results';
    this.show.endsAt = this.now() + PHASE_MS.results;
    this.safe(() => this.game.end?.());
    ranking.forEach((g, gi) => {
      for (const id of g) {
        const p = this.players.get(id);
        if (!p || p.bot) continue;
        const pts = points[id] || 0;
        const win = gi === 0;
        this.emit({ k: 'reward', game: this.def.id, place: gi + 1, pts, xp: 10 + 2 * pts, q: pts + (win ? 10 : 0), win, stats: p.stats, mutators: this.show.mutators, humans: this.humans().length }, p);
      }
    });
    for (const p of this.players.values()) p.body.frozen = false;
    this.broadcastShow();
    this.emit({ k: 'sfx', s: 'timeup' });
    this.say(ranking.length ? 'round_win' : 'timeup', 2);
  }

  private afterResults(): void {
    if (this.show.round >= this.settings.rounds) this.enterPodium();
    else this.enterVote();
  }

  private enterPodium(): void {
    const now = this.now();
    this.show.phase = 'podium';
    this.show.endsAt = now + PHASE_MS.podium;
    this.show.roundStart = now;
    this.loadArena('podium', 0, []);
    const order = [...this.players.values()].sort((a, b) => (this.show.scores[b.id] || 0) - (this.show.scores[a.id] || 0));
    this.show.podium = order.slice(0, 3).map((p) => p.id);
    this.show.champion = order[0]?.id;
    order.forEach((p, i) => {
      this.resetRoundState(p, true);
      const sp = this.arena.spawns[Math.min(i, this.arena.spawns.length - 1)];
      this.teleport(p, v3(sp.x, sp.y, sp.z));
      p.body.frozen = i < 3;
      if (!p.bot) this.emit({ k: 'reward', episode: true, place: i + 1, champion: i === 0, xp: 25, q: i === 0 ? 50 : i < 3 ? 20 : 5, stats: {}, humans: this.humans().length }, p);
    });
    this.broadcastShow();
    this.emit({ k: 'cutscene', c: 'champion' });
    this.say('podium', 2);
    this.schedule(3500, () => this.say('champion', 2));
  }

  private defaultRanking(): string[][] {
    const m = this.def.mode;
    if (m === 'elim') return this.rankByElim();
    if (m === 'teams') {
      const byTeam = new Map<number, { ids: string[]; score: number }>();
      for (const p of this.participants()) {
        const e = byTeam.get(p.team) || { ids: [], score: 0 };
        e.ids.push(p.id);
        e.score += p.score;
        byTeam.set(p.team, e);
      }
      return [...byTeam.values()].sort((a, b) => b.score - a.score).map((e) => e.ids);
    }
    return this.rankByScore();
  }

  participants(): SPlayer[] {
    return this.show.participants.map((id) => this.players.get(id)).filter((p): p is SPlayer => !!p && p.inRound);
  }

  rankByScore(): string[][] {
    const groups = new Map<number, string[]>();
    for (const p of this.participants()) {
      const g = groups.get(p.score) || [];
      g.push(p.id);
      groups.set(p.score, g);
    }
    return [...groups.entries()].sort((a, b) => b[0] - a[0]).map((e) => e[1]);
  }

  rankByElim(): string[][] {
    const alive = this.participants().filter((p) => p.alive).map((p) => p.id);
    const out: string[][] = alive.length ? [alive] : [];
    for (let i = this.elimOrder.length - 1; i >= 0; i--) if (this.players.has(this.elimOrder[i])) out.push([this.elimOrder[i]]);
    return out;
  }

  private defaultIsOver(): boolean {
    if (this.def.mode !== 'elim') return false;
    const parts = this.participants();
    const alive = parts.filter((p) => p.alive).length;
    return parts.length > 1 ? alive <= 1 : alive === 0;
  }

  // ------------------------------------------------------------------ tick

  tick(): void {
    const now = this.now();
    const dt = clamp((now - this.lastTick) / 1000, 0, 0.1);
    this.lastTick = now;
    if (this.scheduled.length) {
      const due = this.scheduled.filter((s) => s.at <= now);
      this.scheduled = this.scheduled.filter((s) => s.at > now);
      for (const s of due) this.safe(s.fn);
    }
    const t = this.arenaTime();
    this.arena.update(t);
    const ph = this.show.phase;
    const live = ph === 'play' || ph === 'hub' || ph === 'vote' || ph === 'podium';

    for (const p of this.players.values()) p.data._mobbed = 0;
    for (const p of this.players.values()) if (p.bot) this.safe(() => this.updateBot(p, dt, t));
    this.updateProjectiles(dt);
    if (live) {
      this.safe(() => this.game.update?.(dt, t));
      this.checkFalls();
      if (ph === 'play') {
        this.checkTouches();
        this.chaosTick(now);
      }
    } else if (ph === 'results') this.checkFalls();
    this.phaseTick(now);

    this.snapAcc += dt;
    if (this.snapAcc >= 1 / SNAP_HZ - 0.002) {
      this.snapAcc = 0;
      this.sendSnapshot(now);
    }
    if (now - this.rosterAt > 5000) {
      this.rosterAt = now;
      this.broadcastRoster();
    }
    this.flush();
  }

  private phaseTick(now: number): void {
    const s = this.show;
    if (s.phase === 'play') {
      const left = s.endsAt - now;
      if (!this.said10 && left < 10500 && this.def.duration > 20) {
        this.said10 = true;
        this.say('last10', 2);
        this.emit({ k: 'last10' });
      }
      let over = false;
      this.safe(() => {
        over = this.game.isOver ? !!this.game.isOver() : this.defaultIsOver();
      });
      if (over && !this.overAt) {
        this.overAt = now;
        s.endsAt = Math.min(s.endsAt, now + 1500);
        this.broadcastShow();
      }
    }
    if (s.phase === 'vote') {
      for (const p of this.players.values()) if (p.bot && !s.votes[p.id] && this.rng.chance(0.02)) {
        s.votes[p.id] = this.rng.pick(s.voteOptions);
        this.broadcastShow();
      }
      const humans = this.humans();
      if (humans.length && humans.every((h) => s.votes[h.id]) && s.endsAt - now > 2500) {
        s.endsAt = now + 2500;
        this.broadcastShow();
      }
    }
    if (s.phase === 'hub' && now > this.nextIdle && this.humans().length) {
      this.nextIdle = now + this.rng.range(45000, 75000);
      const r = this.rng.next();
      this.say(r < 0.45 ? 'hub_idle' : r < 0.8 ? 'joke' : `ad_${this.rng.pick(BRANDS)}`, 0);
    }
    if (!s.endsAt || now < s.endsAt) return;
    switch (s.phase) {
      case 'hub':
        this.startEpisode();
        break;
      case 'vote':
        this.finishVote();
        break;
      case 'intro':
        this.enterCountdown();
        break;
      case 'countdown':
        this.enterPlay();
        break;
      case 'play':
        this.enterResults();
        break;
      case 'results':
        this.afterResults();
        break;
      case 'podium':
        this.enterHub(true);
        break;
    }
  }

  private chaosTick(now: number): void {
    if (this.chaos && now > this.chaos.until) {
      this.chaos = null;
      this.physCache.clear();
    }
    if (!this.settings.chaos || this.def.duration < 45) return;
    if (!this.chaosAt) this.chaosAt = now + this.rng.range(25000, 40000);
    if (now < this.chaosAt) return;
    this.chaosAt = now + this.rng.range(28000, 42000);
    if (this.show.endsAt - now < 8000) return;
    const c = this.rng.pick(CHAOS);
    const until = now + 5000;
    if (c === 'gravity_glitch' || c === 'speed_boost') {
      this.chaos = { id: c, until };
      this.physCache.clear();
    }
    this.emit({ k: 'chaos', c, until });
    if (c === 'sponsor') this.say(`ad_${this.rng.pick(BRANDS)}`, 2);
    else this.say(`event_${c}`, 2);
  }

  private checkFalls(): void {
    for (const p of this.players.values()) {
      if (!p.active) continue;
      if (p.body.pos.y < this.arena.killY) this.handleFall(p);
    }
  }

  private checkTouches(): void {
    if (!this.game.onTouch) return;
    const act = [...this.players.values()].filter((p) => p.active);
    for (let i = 0; i < act.length; i++)
      for (let j = i + 1; j < act.length; j++) {
        const a = act[i], b = act[j];
        const rr = a.body.radius + b.body.radius + 0.2;
        const dx = a.pos.x - b.pos.x, dy = a.pos.y - b.pos.y, dz = a.pos.z - b.pos.z;
        if (dx * dx + dy * dy + dz * dz < rr * rr) this.safe(() => this.game.onTouch!(a, b));
      }
  }

  private updateBot(p: SPlayer, dt: number, t: number): void {
    const ph = this.show.phase;
    const b = p.body;
    if (p.ghost) {
      // hover around the arena, occasionally throw tomatoes
      const a = t * 0.2 + (p.id.charCodeAt(1) || 0);
      b.pos.x = this.arena.center.x + Math.sin(a) * this.arena.radius * 0.6;
      b.pos.z = this.arena.center.z + Math.cos(a) * this.arena.radius * 0.6;
      b.pos.y = this.arena.center.y + 9 + Math.sin(t) * 0.5;
      if (ph === 'play' && this.rng.chance(0.004)) {
        const targets = [...this.players.values()].filter((q) => q.active);
        if (targets.length) {
          const q = this.rng.pick(targets);
          const d = v3(q.pos.x - b.pos.x, q.pos.y - b.pos.y - 1, q.pos.z - b.pos.z);
          this.throwTomato(p, d);
        }
      }
      p.flags = F.BOT;
      return;
    }
    if (!p.inRound) return;
    const P = this.physFor(p);
    b.frozen = !!p.data.frozen || ph === 'intro' || ph === 'countdown' || (ph === 'podium' && b.frozen);
    let intent: BotIntent | void = undefined;
    if (ph === 'play' && this.game.bot) intent = this.game.bot(p, dt);
    if (!intent) intent = this.botDefault(p);
    if ((ph === 'results' || ph === 'podium') && this.rng.chance(0.01)) intent.emote = this.rng.pick(['dance', 'wave', 'clap', 'flip', 'laugh']);
    const { input, punch, special, face } = driveBot(p, intent, this.arena, P, this.rng);
    if (p.brain.skill && this.rng.chance(0.02 * (1 - p.brain.skill))) {
      input.mx *= -0.3;
      input.mz *= -0.3;
    }
    const others: { pos: V3; radius: number }[] = [];
    for (const q of this.players.values()) if (q !== p && q.active && Math.abs(q.pos.x - b.pos.x) < 3 && Math.abs(q.pos.z - b.pos.z) < 3) others.push(q.body);
    const force = this.flags.size ? mutatorForce(this.flags, t, b.pos, this.arena.center, this.show.seed, v3()) : undefined;
    const ev = stepBody(b, input, this.arena.colliders, P, dt, { force, others });
    if (face && (punch || special)) b.yaw = Math.atan2(face.x - b.pos.x, face.z - b.pos.z);
    const aim = face ? v3(face.x - b.pos.x, face.y - b.pos.y, face.z - b.pos.z) : v3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    if (punch) this.handleAction(p, 'punch', aim);
    if (special) this.handleAction(p, 'special', aim);
    if (intent.emote) this.doEmote(p, intent.emote);
    const moving = Math.hypot(b.vel.x, b.vel.z) > 0.6;
    p.flags =
      F.BOT |
      (b.grounded ? F.GROUNDED : 0) |
      (b.dashT > 0 ? F.DASH : 0) |
      (b.stun > 0 ? F.STUN : 0) |
      (moving ? F.MOVING : 0) |
      (this.now() - p.punchAt < 250 ? F.PUNCH : 0) |
      (ev.airJumped ? F.AIRJUMP : 0);
    if (ev.killed && p.active) this.handleFall(p);
  }

  private botDefault(p: SPlayer): BotIntent {
    const others = [...this.players.values()].filter((q) => q.active && q !== p);
    return defaultBrain(p, others, this.arena, this.rng, this.now());
  }

  private gameState(): Record<string, any> {
    let g: Record<string, any> = {};
    const ph = this.show.phase;
    if (ph !== 'intro' || this.def.mode === 'free') this.safe(() => (g = this.game.state?.() || {}));
    if (this.def.mode !== 'free' && !g.sc && this.def.mode !== 'elim') {
      const sc: Record<string, number> = {};
      for (const p of this.participants()) sc[p.id] = Math.round(p.score * 10) / 10;
      g.sc = sc;
    }
    if (this.def.mode === 'teams' && !g.tm) {
      const tm: Record<string, number> = {};
      for (const p of this.participants()) if (p.team >= 0) tm[p.id] = p.team;
      g.tm = tm;
    }
    if (!g.ph) {
      let ph: Record<string, Partial<PhysParams>> | undefined;
      for (const p of this.participants())
        if (p.data.phys) {
          ph ||= {};
          ph[p.id] = p.data.phys;
        }
      if (ph) g.ph = ph;
    }
    return g;
  }

  private sendSnapshot(now: number): void {
    if (this.opts.headless) {
      this.gameState();
      return;
    }
    const pl = [];
    for (const p of this.players.values()) {
      let f = p.bot ? p.flags : p.flags & CLIENT_FLAG_MASK;
      if (p.ghost) f |= F.GHOST;
      if (p.body.frozen) f |= F.FROZEN;
      if (p.bot) f |= F.BOT;
      if (p.invulnUntil > now) f |= F.INVULN;
      pl.push({ i: p.id, p: arr3(p.body.pos), y: Math.round(p.body.yaw * 100) / 100, f });
    }
    const pr = this.projectiles.map((x) => ({ i: x.id, k: x.kind, p: arr3(x.pos), r: x.radius, c: x.color }));
    this.broadcast({ t: 'snap', now, pl, g: this.gameState(), pr: pr.length ? pr : undefined });
  }

  // ------------------------------------------------------------------ ctx for games

  private makeCtx(): ServerGameCtx {
    const room = this;
    const ctx: ServerGameCtx = {
      get def() {
        return room.def;
      },
      get arena() {
        return room.arena;
      },
      rng: this.rng,
      get mutators() {
        return room.show.mutators;
      },
      get finale() {
        return room.show.finale;
      },
      room,
      t: () => room.arenaTime(),
      now: () => room.now(),
      players: () => room.participants(),
      alive: () => room.participants().filter((p) => p.alive && !p.ghost),
      get: (id) => room.players.get(id),
      eliminate: (p, o) => room.eliminate(p, o),
      respawn: (p, pos, inv) => room.respawn(p, pos, inv),
      teleport: (p, pos) => room.teleport(p, pos),
      knock: (p, imp, stun, by) => room.knock(p, imp, stun, by),
      freeze: (p, on) => room.freeze(p, on),
      addScore: (p, n) => (p.score += n),
      setScore: (p, n) => (p.score = n),
      setTeam: (p, team) => (p.team = team),
      stat: (p, key, n = 1) => (p.stats[key] = (p.stats[key] || 0) + n),
      event: (e, to) => room.emit({ ...e, k: 'g' }, to),
      raw: (e, to) => room.emit(e, to),
      sfx: (s, pos, to) => room.emit({ k: 'sfx', s, p: pos ? arr3(pos) : undefined }, to),
      fx: (f, pos, o) => room.emit({ k: 'fx', f, p: arr3(pos), ...(o || {}) }),
      say: (cat) => room.say(cat, 2),
      toast: (m, to) => room.emit({ k: 'toast', m }, to),
      big: (m, o) => room.emit({ k: 'big', m, c: o?.color, ms: o?.ms }, o?.to),
      feed: (m) => room.feed(m),
      spawnProjectile: (o) => room.spawnProjectile(o),
      projectiles: () => room.projectiles,
      end: () => {
        if (room.show.phase === 'play' && !room.overAt) {
          room.overAt = room.now();
          room.show.endsAt = Math.min(room.show.endsAt, room.now() + 1200);
          room.broadcastShow();
        }
      },
      rankByScore: () => room.rankByScore(),
      rankByElim: () => room.rankByElim(),
      physFor: (p) => room.physFor(p),
      defaultBot: (p) => room.botDefault(p),
    };
    return ctx;
  }
}

export const ROOM_BRANDS = BRANDS;
