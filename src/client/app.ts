// Client orchestrator: boot, menu scene, connection, show phases, snapshots/events, mutator effects, main loop.

import * as THREE from 'three';
import type { Arena } from '../shared/arena';
import { EMOTE_ICONS, EMOTES, PROTOCOL_VERSION } from '../shared/constants';
import { GAMES } from '../shared/games';
import type { GameDef } from '../shared/games/types';
import { hash01 } from '../shared/math';
import { mutatorFlags, physFor } from '../shared/mutators';
import { F, type GameEvent, type PlayerInfo, type RoomSettings, type S2C, type ShowState, type Vec3Arr } from '../shared/protocol';
import { ArenaView } from './engine/arenaView';
import { assets } from './engine/assets';
import { AudioEngine } from './engine/audio';
import { Avatar } from './engine/avatar';
import { CameraRig } from './engine/camera';
import { Input } from './engine/input';
import { Labels, type TagData } from './engine/labels';
import { Fx } from './engine/particles';
import { Engine, type Quality, disposeObject } from './engine/renderer';
import { CLIENT_GAMES } from './games';
import type { ClientGame, ClientGameCtx } from './games/types';
import { ACHIEVEMENTS, checkAchievements } from './meta/achievements';
import { installMeta } from './meta/index';
import { applyReward, loadProfile, saveProfile } from './meta/profile';
import { Net } from './net';
import { h } from './ui/dom';
import { Hud } from './ui/hud';
import { MainMenu, openHelp, openVideo, showSplash } from './ui/menu';
import { modalCount, openModal } from './ui/modal';
import { Overlays } from './ui/overlays';
import { openSettings } from './ui/settings';
import { openWardrobe } from './ui/wardrobe';
import { LocalPlayer } from './world/local';
import { type PlayerView, Players } from './world/players';

type Listener = (...args: any[]) => void;

export class App {
  params = new URLSearchParams(location.search);
  canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  uiRoot = document.getElementById('ui')!;
  assets = assets;
  profile = loadProfile();
  engine!: Engine;
  input!: Input;
  audio!: AudioEngine;
  net = new Net();
  labels!: Labels;
  fx!: Fx;
  cam!: CameraRig;
  players!: Players;
  local!: LocalPlayer;
  hud!: Hud;
  overlays!: Overlays;
  menu!: MainMenu;
  meId = '';
  room = '';
  roster: PlayerInfo[] = [];
  show: ShowState | null = null;
  settings: RoomSettings | null = null;
  arena: Arena | null = null;
  view: ArenaView | null = null;
  def: GameDef | null = null;
  game: ClientGame | null = null;
  gameRoot: THREE.Group | null = null;
  gstate: Record<string, any> = {};
  mode: 'menu' | 'game' = 'menu';
  hostPanelOpen = false;
  panels: Record<string, () => void> = {};
  mflags = new Set<string>();
  private arenaKey = '';
  private projs = new Map<number, { mesh: THREE.Mesh; p: THREE.Vector3; v: THREE.Vector3; t: number }>();
  private preview: Avatar | null = null;
  private pedestal: THREE.Group | null = null;
  private last = performance.now();
  private chaos: { c: string; until: number } | null = null;
  private cdShown = -1;
  private wardrobeCam = false;
  private jukebox = '';
  private cinematic = false;
  private mutFx: { lights: THREE.PointLight[]; spot: THREE.SpotLight | null; confettiAcc: number } = { lights: [], spot: null, confettiAcc: 0 };
  private listeners = new Map<string, Listener[]>();
  private boardHeld = false;
  private autostartSent = false;
  private physAcc = 0;

  on(name: 'event' | 'show' | 'frame' | 'arena' | 'snap' | 'roster', fn: Listener): void {
    (this.listeners.get(name) || this.listeners.set(name, []).get(name)!).push(fn);
  }
  private emit(name: string, ...args: unknown[]): void {
    for (const fn of this.listeners.get(name) || []) {
      try {
        fn(...args);
      } catch (e) {
        console.error(e);
      }
    }
  }

  async start(): Promise<void> {
    await Promise.all([assets.load(), document.fonts?.load('40px "Russo One"').catch(() => {})]);
    const q = (this.params.get('quality') as Quality) || this.profile.settings.quality;
    this.engine = new Engine(this.canvas, q);
    this.input = new Input(this.canvas);
    this.audio = new AudioEngine(assets);
    this.labels = new Labels(document.getElementById('labels')!);
    this.fx = new Fx(this.engine.scene);
    this.cam = new CameraRig(this.engine.camera);
    this.players = new Players(this.engine.scene, this.labels, this.audio, this.fx);
    this.local = new LocalPlayer(this.input, this.net, this.audio, this.fx, this.cam);
    this.local.onEvent = (k) => k === 'tomato' && this.audio.sfx('tomato');
    this.hud = new Hud(this);
    this.overlays = new Overlays(this);
    this.menu = new MainMenu(this);
    this.engine.onResize = () => this.fx.setScale(this.engine.pointScale());
    this.fx.setScale(this.engine.pointScale());
    this.audio.onSubtitle = (text, _id, ms) => this.hud.subtitle(text, ms);
    this.cinematic = this.params.get('cinematic') === '1';
    if (this.params.get('mute') === '1') this.profile.settings.master = 0;
    this.panels = {
      wardrobe: () => openWardrobe(this),
      settings: () => openSettings(this),
      help: () => openHelp(this),
      intro: () => openVideo(this, '🎬 Интро', assets.intro()),
      trailer: () => openVideo(this, '📺 Трейлер', assets.trailer()),
      achievements: () => this.openAchievements(),
      pause: () => this.openPause(),
    };
    this.applySettings();
    this.input.mountTouch(this.uiRoot);
    installMeta(this);
    this.buildMenuScene();
    this.net.on((m) => this.onMessage(m));
    this.net.onClose = () => {
      this.toast('Связь с сервером потеряна. Переподключение…');
      setTimeout(() => location.reload(), 2500);
    };
    this.canvas.addEventListener('mousedown', () => {
      if (this.mode === 'game' && !this.modalOpen() && !this.hud.chat.open) this.input.requestLock();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
    });
    (window as unknown as { __kb: App }).__kb = this;
    requestAnimationFrame(this.frame);
    if (this.params.get('autostart') === '1' || this.params.get('name')) {
      if (this.params.get('name')) this.profile.name = this.params.get('name')!.slice(0, 16);
      this.audio.unlock();
      this.enterGame(this.params.get('room') || undefined);
    } else showSplash(this, () => this.menu.show());
  }

  modalOpen(): boolean {
    return modalCount() > 0;
  }

  // ------------------------------------------------------------------ menu scene

  private buildMenuScene(): void {
    this.preview = new Avatar(this.profile.look);
    this.preview.root.position.set(0, 1.5, 0);
    this.pedestal = new THREE.Group();
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 1, 48), new THREE.MeshStandardMaterial({ color: 0x2a1f5c, roughness: 0.4, metalness: 0.3 }));
    ped.position.y = 0.5;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2bd6).multiplyScalar(2), toneMapped: false }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1;
    const glow = new THREE.PointLight(0xff2bd6, 8, 10);
    glow.position.set(-1.5, 3, 2);
    const glow2 = new THREE.PointLight(0x19f0ff, 8, 10);
    glow2.position.set(2, 2, 2);
    this.pedestal.add(ped, rim, glow, glow2);
    this.engine.scene.add(this.pedestal, this.preview.root);
    this.cam.setFixed({ x: -1.6, y: 2.3, z: 5.2 }, { x: -1.3, y: 1.7, z: 0 });
    this.engine.camera.position.set(-1.6, 2.3, 5.2);
  }

  private disposeMenuScene(): void {
    this.preview?.dispose();
    this.preview = null;
    if (this.pedestal) disposeObject(this.pedestal);
    this.pedestal = null;
  }

  // ------------------------------------------------------------------ connection

  async enterGame(room?: string): Promise<void> {
    if (this.mode === 'game') return;
    this.mode = 'game';
    this.menu.hide();
    this.toast('Подключаемся к станции «Балаган-9»…');
    try {
      await this.net.connect();
    } catch (e) {
      this.mode = 'menu';
      this.toast((e as Error).message);
      this.menu.show();
      return;
    }
    this.net.send({ t: 'hello', v: PROTOCOL_VERSION, name: this.profile.name || 'Плюх', look: this.profile.look, room, level: this.profile.level });
  }

  private onMessage(m: S2C): void {
    switch (m.t) {
      case 'welcome':
        this.meId = m.id;
        this.room = m.room;
        this.settings = m.settings;
        this.disposeMenuScene();
        this.hud.mount(this.uiRoot);
        this.overlays.mount(this.uiRoot);
        this.hud.setVisible(!this.cinematic);
        if (this.cinematic) document.getElementById('labels')!.style.display = 'none';
        const url = new URL(location.href);
        url.searchParams.set('room', m.room);
        for (const k of ['autostart', 'games', 'mutators', 'bots', 'rounds']) url.searchParams.delete(k);
        history.replaceState(null, '', url.toString());
        this.cam.follow();
        break;
      case 'err':
        this.toast(m.m);
        break;
      case 'roster':
        this.roster = m.players;
        this.players.sync(m.players, this.meId);
        this.local.view = this.players.map.get(this.meId) || null;
        this.maybeAutostart();
        this.emit('roster', m.players);
        break;
      case 'settings':
        this.settings = m.settings;
        break;
      case 'show':
        this.onShow(m.s);
        break;
      case 'snap':
        this.onSnap(m);
        break;
      case 'evs':
        for (const e of m.e) this.onEvent(e);
        break;
      case 'chat': {
        const p = this.roster.find((r) => r.id === m.from);
        this.hud.chat.add(m.name, m.m, !!m.sys, p?.look.color);
        if (m.from) this.labels.bubble(m.from, m.m);
        if (m.from === this.meId) this.bumpStat('chats');
        break;
      }
    }
  }

  private maybeAutostart(): void {
    if (this.autostartSent || this.params.get('autostart') !== '1') return;
    const me = this.roster.find((p) => p.id === this.meId);
    if (!me?.host) return;
    this.autostartSent = true;
    const games = this.params.get('games')?.split(',').filter(Boolean);
    const mutators = this.params.get('mutators')?.split(',').filter(Boolean);
    const bots = Number(this.params.get('bots') || 0);
    const rounds = Number(this.params.get('rounds') || 0);
    setTimeout(() => {
      if (rounds) this.net.send({ t: 'host', c: 'settings', x: { rounds } });
      this.net.send({ t: 'host', c: 'start', x: { games, mutators, bots } });
    }, 500);
  }

  vote(g: string): void {
    this.net.send({ t: 'vote', g });
    this.audio.sfx('vote');
  }

  copyInvite(): void {
    const url = `${location.origin}${location.pathname}?room=${this.room}`;
    navigator.clipboard?.writeText(url).then(
      () => this.toast(`Ссылка скопирована: ${url}`),
      () => window.prompt('Скопируй ссылку для друзей:', url),
    );
  }

  toast(text: string): void {
    if (this.mode === 'game' && this.hud) this.hud.toast(text);
    else {
      const el = h('div', { class: 'toast', style: { position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: '60' } }, text);
      this.uiRoot.appendChild(el);
      setTimeout(() => el.remove(), 3500);
    }
  }

  // ------------------------------------------------------------------ show / arena

  arenaTime(): number {
    return this.show ? (this.net.now() - this.show.roundStart) / 1000 : 0;
  }

  private onShow(s: ShowState): void {
    const prev = this.show;
    this.show = s;
    const key = `${s.game}|${s.seed}|${s.arenaN}`;
    if (key !== this.arenaKey) this.loadArena(s);
    const phaseChanged = !prev || prev.phase !== s.phase || prev.round !== s.round || prev.game !== s.game;
    if (phaseChanged) this.onPhase(s, prev);
    this.overlays.onShow(s);
    this.emit('show', s, prev);
  }

  private onPhase(s: ShowState, prev: ShowState | null): void {
    const a = this.arena!;
    this.local.frozen = s.phase === 'intro' || s.phase === 'countdown';
    this.cdShown = -1;
    switch (s.phase) {
      case 'hub':
        this.audio.music(this.jukebox || 'hub');
        this.cam.follow();
        break;
      case 'vote':
        this.audio.music(this.jukebox || 'hub');
        this.cam.follow();
        this.audio.sfx('ui_open');
        break;
      case 'intro': {
        const music = this.mflags.has('disco') ? 'disco' : s.finale ? 'finale' : this.def?.music || 'battle';
        this.audio.music(music);
        const ci = a.camIntro;
        if (ci) this.cam.setPath(ci.from, ci.to, ci.look, 6200);
        else this.cam.setOrbit(a.center, a.radius * 1.3, a.radius * 0.8);
        this.audio.sfx('whoosh');
        if (s.mutators.length) setTimeout(() => this.audio.sfx('mutator'), 1500);
        break;
      }
      case 'countdown':
        this.cam.follow();
        this.audio.jingle('jingle_round');
        break;
      case 'play':
        this.hud.big('ПОЕХАЛИ!', '#b6ff3b', 1200);
        this.audio.sfx('go');
        this.cam.follow();
        break;
      case 'results': {
        const r = s.lastResults;
        const win = r?.ranking[0]?.[0];
        const wp = win ? this.players.map.get(win) : undefined;
        this.cam.setOrbit(wp ? wp.pos : a.center, 7, 4);
        const place = r ? r.ranking.findIndex((g) => g.includes(this.meId)) : -1;
        if (place === 0) this.audio.jingle('jingle_win');
        else if (place >= 0 && r && place >= r.ranking.length / 2) this.audio.jingle('jingle_lose');
        this.audio.sfx('whistle');
        if (place === 0) this.fx.confetti({ x: this.local.body.pos.x, y: this.local.body.pos.y + 3, z: this.local.body.pos.z }, 120);
        break;
      }
      case 'podium': {
        this.audio.music('podium');
        const ci = a.camIntro;
        if (ci) this.cam.setFixed(ci.to, ci.look);
        this.audio.sfx('fanfare');
        break;
      }
    }
    if (prev?.phase === 'results' && s.phase !== 'results') this.overlays.lastReward = null;
  }

  private loadArena(s: ShowState): void {
    this.arenaKey = `${s.game}|${s.seed}|${s.arenaN}`;
    try {
      this.game?.dispose?.();
    } catch (e) {
      console.error(e);
    }
    this.game = null;
    if (this.gameRoot) disposeObject(this.gameRoot);
    this.view?.dispose();
    this.labels.clear();
    for (const p of this.projs.values()) disposeObject(p.mesh);
    this.projs.clear();
    for (const l of this.mutFx.lights) l.removeFromParent();
    this.mutFx.lights = [];
    this.mutFx.spot?.removeFromParent();
    this.mutFx.spot = null;
    this.def = GAMES[s.game] || GAMES.hub;
    this.arena = this.def.createArena({ seed: s.seed, players: s.arenaN, mutators: s.mutators });
    this.view = new ArenaView(this.arena, assets, this.audio);
    this.engine.scene.add(this.view.group);
    this.engine.setSky(this.arena.sky, assets);
    this.gameRoot = new THREE.Group();
    this.engine.scene.add(this.gameRoot);
    this.gstate = {};
    this.players.clearBuffers();
    this.mflags = mutatorFlags(s.mutators);
    this.chaos = null;
    this.applyPhys();
    this.local.eInteracts = this.def.id === 'hub';
    this.applyMutatorVisuals();
    const factory = CLIENT_GAMES[this.def.id];
    if (factory) {
      try {
        this.game = factory(this.makeCtx());
        this.game.init?.();
      } catch (e) {
        console.error(`[client game ${this.def.id}]`, e);
        this.game = null;
      }
    }
    this.emit('arena', this.arena, this.def);
  }

  private makeCtx(): ClientGameCtx {
    return {
      scene: this.engine.scene,
      root: this.gameRoot!,
      camera: this.engine.camera,
      arena: this.arena!,
      def: this.def!,
      view: this.view!,
      show: () => this.show!,
      meId: this.meId,
      players: this.players.map,
      me: () => this.players.map.get(this.meId),
      local: this.local,
      t: () => this.arenaTime(),
      state: () => this.gstate,
      audio: this.audio,
      fx: this.fx,
      assets,
      labels: this.labels,
      hud: { big: (t, c, ms) => this.hud.big(t, c, ms), toast: (t) => this.hud.toast(t), feed: (t) => this.hud.feed(t) },
      mutators: this.show?.mutators || [],
      send: (a, d, x) => this.net.send({ t: 'act', a, d: d ? [d.x, d.y, d.z] : undefined, x }),
      sendRaw: (m) => this.net.send(m),
      openPanel: (n) => this.openPanel(n),
    };
  }

  private applyPhys(): void {
    const s = this.show;
    if (!s || !this.def) return;
    const P = physFor(s.mutators, this.def.phys);
    if (this.chaos?.c === 'gravity_glitch') P.gravity *= 0.45;
    if (this.chaos?.c === 'speed_boost') P.speed *= 1.3;
    this.local.setPhys(P);
    this.local.flags = this.mflags;
    this.local.seed = s.seed;
  }

  private applyMutatorVisuals(): void {
    const f = this.mflags;
    if (f.has('fog')) this.engine.setFog(0.05, 0x5a2a8a);
    else if (f.has('darkness')) this.engine.setFog(0.02, 0x05020f);
    else this.engine.setFog(0.0055);
    this.engine.darkness = f.has('darkness') ? 1 : 0;
    const mirror = f.has('mirror');
    this.canvas.classList.toggle('mirror', mirror);
    this.labels.mirror = mirror;
    this.cam.mirror = mirror;
    this.local.mirror = mirror;
    const a = this.arena!;
    if (f.has('disco')) {
      for (let i = 0; i < 4; i++) {
        const l = new THREE.PointLight([0xff2bd6, 0x19f0ff, 0xb6ff3b, 0xffd23f][i], 40, a.radius * 2.5, 1.2);
        l.position.set(a.center.x, a.center.y + 8, a.center.z);
        this.engine.scene.add(l);
        this.mutFx.lights.push(l);
      }
    }
    if (f.has('darkness')) {
      const sp = new THREE.SpotLight(0xfff4e0, 120, 40, 0.55, 0.6, 1.4);
      this.engine.scene.add(sp, sp.target);
      this.mutFx.spot = sp;
    }
  }

  private onSnap(m: Extract<S2C, { t: 'snap' }>): void {
    for (const p of m.pl) this.players.pushSnap(p, m.now);
    const me = m.pl.find((p) => p.i === this.meId);
    if (me) {
      const ghost = !!(me.f & F.GHOST);
      if (ghost !== this.local.ghost) {
        this.local.ghost = ghost;
        if (!ghost) this.local.body.vel = { x: 0, y: 0, z: 0 };
      }
      this.local.forceFrozen = !!(me.f & F.FROZEN) && this.show?.phase !== 'play';
    }
    this.gstate = m.g || {};
    this.view?.applyState(this.gstate as { off?: number[]; warn?: number[] });
    this.local.setOverride(this.gstate.ph?.[this.meId]);
    for (const v of this.players.map.values()) v.team = this.gstate.tm?.[v.id] ?? -1;
    if (this.game?.state) {
      try {
        this.game.state(this.gstate);
      } catch (e) {
        console.error(e);
      }
    }
    const seen = new Set<number>();
    for (const pr of m.pr || []) {
      seen.add(pr.i);
      let e = this.projs.get(pr.i);
      const p = new THREE.Vector3(pr.p[0], pr.p[1], pr.p[2]);
      if (!e) {
        const color = new THREE.Color(pr.c || '#ff3b30');
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(pr.r, 16, 12), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.3, transparent: pr.k === 'bubble', opacity: pr.k === 'bubble' ? 0.75 : 1 }));
        mesh.position.copy(p);
        this.engine.scene.add(mesh);
        e = { mesh, p, v: new THREE.Vector3(), t: m.now };
        this.projs.set(pr.i, e);
      } else {
        const dt = Math.max(1, m.now - e.t) / 1000;
        e.v.copy(p).sub(e.p).divideScalar(dt);
        e.p.copy(p);
        e.t = m.now;
      }
    }
    for (const [id, e] of this.projs)
      if (!seen.has(id)) {
        disposeObject(e.mesh);
        this.projs.delete(id);
      }
    this.emit('snap', m);
  }

  private posOf(id: string): THREE.Vector3 | undefined {
    return this.players.map.get(id)?.pos;
  }

  private onEvent(e: GameEvent): void {
    const p3 = (a?: Vec3Arr) => (a ? new THREE.Vector3(a[0], a[1], a[2]) : undefined);
    switch (e.k) {
      case 'knock': {
        const pos = this.posOf(e.id);
        if (e.id === this.meId) {
          this.local.knock(e.v, e.s);
          this.hud.hitFlash();
        }
        if (pos) this.fx.hit(pos);
        break;
      }
      case 'tp':
        if (e.id === this.meId) this.local.teleport(e.p);
        else this.players.snapTo(e.id, e.p);
        if (e.r) {
          const pos = p3(e.p);
          if (pos) this.fx.sparkle(pos, '#19f0ff', 20);
        }
        break;
      case 'elim': {
        const pos = this.posOf(e.id);
        if (pos) this.fx.boom(pos, ['#ff2bd6', '#ffffff', '#19f0ff']);
        if (e.id === this.meId) {
          this.local.ghost = true;
          this.hud.big('ВЫБЫЛ!', '#ff4d3d', 1800);
          this.cam.shake(0.6);
        }
        break;
      }
      case 'freeze':
        if (e.id === this.meId) this.local.forceFrozen = !!e.on;
        break;
      case 'sfx':
        this.audio.sfx(e.s, { pos: p3(e.p) });
        if (e.s === 'explosion' || e.s === 'meteor_hit') {
          const pos = p3(e.p);
          if (pos && pos.distanceTo(this.engine.camera.position) < 25) this.cam.shake(0.5);
        }
        break;
      case 'fx': {
        const pos = p3(e.p);
        if (pos) this.fx.play(e.f, pos, e.c, e.n, e.s);
        break;
      }
      case 'say':
        this.audio.voice(e.l);
        break;
      case 'toast':
        this.hud.toast(e.m);
        break;
      case 'big':
        this.hud.big(e.m, e.c, e.ms);
        break;
      case 'feed':
        this.hud.feed(e.m);
        break;
      case 'emote': {
        const v = this.players.map.get(e.id);
        if (!v) break;
        if (e.id !== this.meId || !v.avatar.emoting) v.avatar.playEmote(e.e);
        this.labels.sticker(e.id, assets.sticker(e.e), EMOTE_ICONS[e.e] || '✨');
        this.audio.sfx('emote', { pos: e.id === this.meId ? undefined : v.pos, vol: 0.6 });
        if (e.e === 'heart') this.fx.emit({ pos: { x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }, n: 14, speed: 2, up: 2, color: ['#ff6fb5', '#ff2b6b'], size: 0.35, life: 1.4, gravity: -1, intensity: 1.8 });
        if (e.e === 'cry') this.fx.emitSolid({ pos: { x: v.pos.x, y: v.pos.y + 0.5, z: v.pos.z }, n: 18, speed: 2, up: 1, color: '#6fd8ff', size: 0.16, life: 1, gravity: 9 });
        break;
      }
      case 'sound': {
        const v = this.players.map.get(e.id);
        this.audio.sfx(e.s, { pos: e.id === this.meId ? undefined : v?.pos, vol: 0.9, minGap: 0 });
        if (v) this.labels.sticker(e.id, undefined, '🔊', 1200);
        break;
      }
      case 'punch': {
        const v = this.players.map.get(e.id);
        if (v && !v.isLocal) {
          v.avatar.punch();
          this.audio.sfx('punch', { pos: v.pos, vol: 0.6 });
        }
        break;
      }
      case 'tomato_hit':
        if (e.id === this.meId) this.hud.tomatoSplat();
        if (e.by === this.meId) this.hud.toast('🍅 Попадание!');
        break;
      case 'reward': {
        const r = applyReward(this.profile, e);
        if (!e.episode) {
          this.overlays.lastReward = r;
          if (this.show?.phase === 'results') {
            (this.overlays as unknown as { shownKey: string }).shownKey = '';
            this.overlays.onShow(this.show);
          }
        }
        this.hud.toast(`+${r.xp} XP · +${r.q} ◆`);
        if (r.levelUps) {
          this.hud.big(`УРОВЕНЬ ${this.profile.level}!`, '#ffd23f', 1800);
          this.audio.sfx('levelup');
        }
        for (const id of r.newAch) this.announceAchievement(id);
        break;
      }
      case 'music':
        this.jukebox = e.m;
        if (this.show?.phase === 'hub' || this.show?.phase === 'vote') this.audio.music(e.m);
        break;
      case 'chaos': {
        const names: Record<string, string> = { gravity_glitch: 'ГРАВИТАЦИОННЫЙ СБОЙ!', speed_boost: 'УСКОРЕНИЕ ДЛЯ ВСЕХ!', confetti_storm: 'КОНФЕТТИ-ШТОРМ!', applause: 'АПЛОДИСМЕНТЫ!', sponsor: 'РЕКЛАМНАЯ ПАУЗА' };
        this.hud.big(names[e.c] || e.c, '#19f0ff', 1600);
        if (e.c === 'gravity_glitch' || e.c === 'speed_boost') {
          this.chaos = { c: e.c, until: e.until };
          this.applyPhys();
        }
        if (e.c === 'confetti_storm') for (let i = 0; i < 6; i++) setTimeout(() => this.fx.confetti({ x: this.local.body.pos.x + (Math.random() - 0.5) * 16, y: this.local.body.pos.y + 8, z: this.local.body.pos.z + (Math.random() - 0.5) * 16 }, 90), i * 300);
        if (e.c === 'applause') this.audio.sfx('applause');
        if (e.c === 'sponsor') this.audio.jingle('jingle_round', 0.6);
        break;
      }
      case 'cutscene':
        if (!this.cinematic) this.overlays.cutscene(e.c);
        break;
      case 'g':
        try {
          this.game?.event?.(e);
        } catch (err) {
          console.error(err);
        }
        break;
    }
    this.emit('event', e);
  }

  private announceAchievement(id: string): void {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return;
    this.audio.sfx('achievement');
    this.hud.toast(`🏆 Достижение: ${a.icon} ${a.name} (+${a.reward} ◆)`, 6000);
  }

  checkAchievements(): void {
    const got = checkAchievements(this.profile);
    saveProfile(this.profile);
    for (const id of got) {
      if (this.mode === 'game') this.announceAchievement(id);
      else this.toast(`🏆 ${ACHIEVEMENTS.find((a) => a.id === id)?.name}`);
    }
  }

  bumpStat(k: string, n = 1): void {
    this.profile.stats[k] = (this.profile.stats[k] || 0) + n;
    saveProfile(this.profile);
  }

  // ------------------------------------------------------------------ panels

  openPanel(name: string): void {
    const fn = this.panels[name];
    if (!fn) {
      this.toast('Скоро в эфире!');
      return;
    }
    this.input.exitLock();
    this.audio.sfx('ui_open');
    fn();
  }

  private openAchievements(): void {
    const m = openModal('🏆 Достижения', { wide: true });
    const p = this.profile;
    m.body.appendChild(h('div', { class: 'muted', style: { marginBottom: '12px' } }, `Открыто ${p.achievements.length} из ${ACHIEVEMENTS.length}`));
    m.body.appendChild(
      h('div', { class: 'item-grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' } }, ...ACHIEVEMENTS.map((a) => {
        const done = p.achievements.includes(a.id);
        const img = assets.achievement(a.id);
        const pr = Math.round(a.progress(p) * 100);
        return h('div', { class: `item${done ? ' sel' : ' locked'}`, style: { cursor: 'default' } }, img ? h('img', { src: img, style: { width: '72px', height: '72px', borderRadius: '50%', filter: done ? 'none' : 'grayscale(1) brightness(.6)' } }) : h('div', { style: { fontSize: '40px' } }, a.icon), h('div', { class: 'title' }, a.name), h('div', { class: 'muted' }, a.desc), h('div', { class: 'price' }, done ? '✔ получено' : `${pr}% · +${a.reward} ◆`));
      })),
    );
  }

  private openPause(): void {
    const m = openModal('⏸ Меню');
    const b = (t: string, cls: string, fn: () => void) => h('button', { class: `btn ${cls}`, onclick: () => (m.close(), fn()) }, t);
    m.body.appendChild(
      h('div', { class: 'col' }, b('▶ Продолжить', 'lime', () => {}), b('👕 Гардероб', 'ghost', () => this.openPanel('wardrobe')), b('⚙️ Настройки', 'ghost', () => this.openPanel('settings')), b('❓ Как играть', 'ghost', () => this.openPanel('help')), b('🏆 Достижения', 'ghost', () => this.openPanel('achievements')), b('🔗 Позвать друзей', 'cyan', () => this.copyInvite()), b('🚪 Выйти в главное меню', 'ghost', () => (location.href = location.pathname))),
    );
  }

  setWardrobeCam(on: boolean): void {
    this.wardrobeCam = on;
    if (this.mode === 'menu') {
      this.cam.setFixed(on ? { x: 1.2, y: 2.2, z: 4.6 } : { x: -1.6, y: 2.3, z: 5.2 }, on ? { x: 1.6, y: 1.8, z: 0 } : { x: -1.3, y: 1.7, z: 0 });
    } else if (!on) this.cam.follow();
  }

  onLookChanged(): void {
    this.preview?.setLook(this.profile.look);
    if (this.mode === 'game') this.net.send({ t: 'look', look: this.profile.look, level: this.profile.level });
    this.menu.refreshChip();
  }

  applySettings(): void {
    const s = this.profile.settings;
    this.audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx, voice: s.voice });
    this.engine.setQuality(s.quality);
    this.engine.camera.fov = s.fov;
    this.engine.camera.updateProjectionMatrix();
    this.input.sens = s.sens;
    this.input.invertY = s.invertY;
    this.cam.shakeEnabled = s.shake;
  }

  // ------------------------------------------------------------------ frame

  private tagFor(v: PlayerView): TagData {
    const d = this.players.defaultTag(v);
    const g = this.gstate;
    d.lives = g.lv?.[v.id];
    d.team = g.tm?.[v.id] ?? -1;
    let icon: string | undefined;
    try {
      icon = this.game?.playerIcon?.(v.id);
    } catch {
      icon = undefined;
    }
    d.icon = icon ?? g.it?.[v.id] ?? (this.show?.champion === v.id && this.show.phase !== 'podium' ? '👑' : undefined);
    return d;
  }

  private hotkeys(): void {
    const inp = this.input;
    if (this.mode !== 'game') return;
    const typing = this.hud.chat.open;
    if (!typing && !this.modalOpen()) {
      if (inp.hitAny('Enter') || inp.hitAny('KeyT')) this.hud.chat.toggle();
      if (inp.hitAny('Escape')) this.openPanel('pause');
      const emoteKeys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus'];
      emoteKeys.forEach((k, i) => {
        if (!inp.hitAny(k)) return;
        if (inp.heldAny('AltLeft') && i < 4) return this.hud.chat.quickPhrase(i);
        this.emote(EMOTES[i]);
      });
      const sb: Record<string, string> = { KeyZ: 'sb_airhorn', KeyX: 'sb_rimshot', KeyC: 'sb_trombone', KeyV: 'sb_quack' };
      for (const [k, s] of Object.entries(sb)) if (inp.hitAny(k)) this.net.send({ t: 'sound', s });
      if (inp.hitAny('KeyQ')) this.panels.emotewheel ? this.openPanel('emotewheel') : this.emote(EMOTES[Math.floor(Math.random() * EMOTES.length)]);
      if (inp.hitAny('KeyB') && this.panels.soundboard) this.openPanel('soundboard');
      if (inp.hitAny('KeyH')) this.hostPanelOpen = !this.hostPanelOpen;
    }
    const board = inp.heldAny('Tab') && !typing;
    if (board !== this.boardHeld) {
      this.boardHeld = board;
      this.overlays.showBoard(board);
    }
    inp.enabled = !typing && !this.modalOpen();
  }

  emote(e: string): void {
    this.net.send({ t: 'emote', e });
    this.local.view?.avatar.playEmote(e);
    this.bumpStat('emotes_local');
  }

  private mutatorFrame(dt: number, t: number): void {
    const f = this.mflags;
    const a = this.arena!;
    const inRound = this.show?.phase === 'play' || this.show?.phase === 'countdown' || this.show?.phase === 'intro';
    if (!inRound) return;
    if (f.has('disco')) {
      this.mutFx.lights.forEach((l, i) => {
        const ang = t * 1.3 + (i * Math.PI) / 2;
        l.position.set(a.center.x + Math.sin(ang) * a.radius * 0.6, a.center.y + 7, a.center.z + Math.cos(ang) * a.radius * 0.6);
        l.intensity = 30 + 30 * Math.abs(Math.sin(t * 6 + i));
      });
      this.engine.hemi.color.setHSL((t * 0.2) % 1, 0.8, 0.6);
    }
    if (this.mutFx.spot && this.local.view) {
      const p = this.local.view.pos;
      this.mutFx.spot.position.set(p.x, p.y + 12, p.z + 4);
      this.mutFx.spot.target.position.set(p.x, p.y, p.z);
    }
    if (f.has('confetti')) {
      this.mutFx.confettiAcc += dt;
      if (this.mutFx.confettiAcc > 0.7) {
        this.mutFx.confettiAcc = 0;
        const p = this.local.body.pos;
        this.fx.confetti({ x: p.x + (Math.random() - 0.5) * 20, y: p.y + 10, z: p.z + (Math.random() - 0.5) * 20 }, 50);
        if (Math.random() < 0.15) this.audio.sfx('confetti', { vol: 0.4 });
      }
    }
    if (f.has('quake') && this.show?.phase === 'play') {
      const seg = Math.floor(t / 3.7);
      const ph = t - seg * 3.7;
      if (ph < 0.25 && hash01(this.show.seed + seg * 31) > 0.35) this.cam.shake(dt * 6);
    }
  }

  private frame = (): void => {
    requestAnimationFrame(this.frame);
    const now = performance.now();
    const rawDt = Math.min(0.25, (now - this.last) / 1000);
    const dt = Math.min(0.1, rawDt);
    this.last = now;
    const inp = this.input;
    inp.pollGamepad();
    this.hotkeys();
    if (this.mode === 'game' && this.arena && this.show) {
      const t = this.arenaTime();
      this.arena.update(t);
      if (this.chaos && this.net.now() > this.chaos.until) {
        this.chaos = null;
        this.applyPhys();
      }
      if (this.local.view) {
        const r = 0.5 * this.local.P.scale;
        const others: { pos: THREE.Vector3; radius: number }[] = [];
        for (const v of this.players.map.values()) if (!v.isLocal && !v.ghost && v.pos.y > -90) others.push({ pos: v.pos, radius: r });
        // Fixed-step local physics so slow frames don't turn into slow motion.
        this.physAcc = Math.min(0.25, this.physAcc + rawDt);
        const step = 1 / 60;
        let n = 0;
        while (this.physAcc >= step && n < 15) {
          this.physAcc -= step;
          this.local.update(step, this.arena, t - this.physAcc, others, n === 0);
          n++;
        }
      }
      if (inp.enabled && !this.wardrobeCam && (inp.locked || inp.heldAny('Mouse2') || inp.isTouch || navigator.getGamepads?.()[0])) this.cam.handleInput(inp);
      else inp.look();
      this.players.update(dt, this.net.now(), this.arena, {
        scale: this.local.P.scale,
        invisible: this.mflags.has('invisible') && this.show.phase === 'play',
        darkness: this.mflags.has('darkness'),
        bighead: this.mflags.has('bighead'),
        t,
        tags: (v) => this.tagFor(v),
      });
      this.view?.update(dt, t);
      if (this.game?.update) {
        try {
          this.game.update(dt, t);
        } catch (e) {
          console.error(e);
        }
      }
      for (const e of this.projs.values()) {
        const age = Math.min(0.15, (this.net.now() - e.t) / 1000);
        e.mesh.position.set(e.p.x + e.v.x * age, e.p.y + e.v.y * age, e.p.z + e.v.z * age);
      }
      const me = this.local.view;
      if (this.wardrobeCam && me) {
        const fw = { x: Math.sin(me.yaw), z: Math.cos(me.yaw) };
        this.cam.setFixed({ x: me.pos.x + fw.x * 3.4, y: me.pos.y + 1.2, z: me.pos.z + fw.z * 3.4 }, { x: me.pos.x, y: me.pos.y + 0.4, z: me.pos.z });
      }
      if (this.cinematic && this.cam.mode === 'follow') this.cam.setOrbit(this.arena.center, this.arena.radius * 1.1, this.arena.radius * 0.6);
      this.cam.update(dt, me?.pos);
      if (me) this.engine.focusShadow(me.pos.x, me.pos.z);
      this.labels.update(this.engine.camera, this.players.tagPos);
      if (this.show.phase === 'countdown') {
        const n = Math.ceil((this.show.endsAt - this.net.now()) / 1000);
        if (n !== this.cdShown && n >= 1 && n <= 3) {
          this.cdShown = n;
          this.hud.big(String(n), ['#b6ff3b', '#ffd23f', '#ff2bd6'][n - 1], 900);
          this.audio.sfx('countdown');
          this.audio.voice(`countdown_${n}_1`, true);
        }
      }
      this.mutatorFrame(dt, t);
      this.hud.update(dt);
      this.overlays.update();
      this.emit('frame', dt, t);
    } else if (this.preview) {
      this.preview.root.rotation.y += dt * 0.6;
      this.preview.update({ speed: 0, vy: 0, grounded: true, stun: false, dash: false, frozen: false, dt });
      if (Math.random() < dt * 0.15) this.preview.playEmote(EMOTES[Math.floor(Math.random() * EMOTES.length)]);
      this.cam.update(dt);
    }
    this.fx.update(dt);
    this.engine.render(dt);
    this.audio.updateListener(this.engine.camera);
    inp.endFrame();
  };
}
