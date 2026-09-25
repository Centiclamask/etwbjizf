// Network simulation: N fake *human* clients connect over WebSocket, run the same client-side physics as the
// browser (stepBody at 60 Hz with random inputs) and report anomalies. Validates multiplayer end to end.
// Usage: npm run netsim -- --url=ws://localhost:5173/ws --clients=4 --bots=4 --games=sumo,race --seconds=120

import WebSocket from 'ws';
import type { Arena } from '../shared/arena';
import { PROTOCOL_VERSION } from '../shared/constants';
import { randomLook } from '../shared/cosmetics';
import { GAMES } from '../shared/games';
import { mutatorFlags, mutatorForce, physFor } from '../shared/mutators';
import { type PhysParams, applyKnock, makeBody, stepBody } from '../shared/physics';
import { F, type S2C, type ShowState } from '../shared/protocol';
import { Rng } from '../shared/rng';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? 'true']));
const URL = String(args.url || 'ws://localhost:5173/ws');
const N = Number(args.clients || 3);
const SECONDS = Number(args.seconds || 90);
const ROOM = String(args.room || `NS${Math.floor(Math.random() * 90 + 10)}`);
const games = args.games ? String(args.games).split(',') : undefined;

interface Stats {
  knocks: number;
  maxSpeed: number;
  falls: number;
  elims: number;
  tps: number;
  phases: string[];
  msgs: number;
  spikes: string[];
}

class FakeClient {
  ws: WebSocket;
  id = '';
  show: ShowState | null = null;
  arena: Arena | null = null;
  key = '';
  body = makeBody({ x: 0, y: 3, z: 0 });
  P: PhysParams = physFor([]);
  offset = 0;
  ghost = false;
  forceFrozen = false;
  rng: Rng;
  dir = { x: 0, z: 0 };
  nextTurn = 0;
  sendAcc = 0;
  st: Stats = { knocks: 0, maxSpeed: 0, falls: 0, elims: 0, tps: 0, phases: [], msgs: 0, spikes: [] };
  fellSent = false;
  isHost = false;
  started = false;

  constructor(public idx: number) {
    this.rng = new Rng(1000 + idx);
    this.ws = new WebSocket(URL);
    this.ws.on('open', () => this.send({ t: 'hello', v: PROTOCOL_VERSION, name: `Человек-${idx + 1}`, look: randomLook(this.rng), room: ROOM, level: 1 }));
    this.ws.on('message', (d) => this.onMsg(JSON.parse(String(d)) as S2C));
    this.ws.on('error', (e) => console.error(`client ${idx} ws error`, e.message));
  }
  send(m: unknown): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  now(): number {
    return Date.now() + this.offset;
  }
  onMsg(m: S2C): void {
    this.st.msgs++;
    switch (m.t) {
      case 'welcome':
        this.id = m.id;
        this.offset = m.now - Date.now();
        break;
      case 'roster':
        this.isHost = !!m.players.find((p) => p.id === this.id)?.host;
        if (this.isHost && !this.started) {
          this.started = true;
          setTimeout(() => this.send({ t: 'host', c: 'start', x: { games, bots: Number(args.bots || 0) } }), 1500);
        }
        break;
      case 'show': {
        this.show = m.s;
        if (this.st.phases[this.st.phases.length - 1] !== `${m.s.phase}:${m.s.game}`) this.st.phases.push(`${m.s.phase}:${m.s.game}`);
        const key = `${m.s.game}|${m.s.seed}|${m.s.arenaN}`;
        if (key !== this.key) {
          this.key = key;
          this.arena = (GAMES[m.s.game] || GAMES.hub).createArena({ seed: m.s.seed, players: m.s.arenaN, mutators: m.s.mutators });
          this.P = physFor(m.s.mutators, GAMES[m.s.game]?.phys);
        }
        if (m.s.phase === 'vote' && m.s.voteOptions.length) this.send({ t: 'vote', g: this.rng.pick(m.s.voteOptions) });
        break;
      }
      case 'snap': {
        const me = m.pl.find((p) => p.i === this.id);
        if (me) {
          this.ghost = !!(me.f & F.GHOST);
          this.forceFrozen = !!(me.f & F.FROZEN) && this.show?.phase !== 'play';
        }
        if (this.arena && m.g?.off) {
          const off = new Set<number>(m.g.off);
          for (const c of this.arena.colliders) if (c.toggle) c.enabled = !off.has(c.id);
        }
        break;
      }
      case 'evs':
        for (const e of m.e) {
          if (e.k === 'knock' && e.id === this.id) {
            this.st.knocks++;
            applyKnock(this.body, { x: e.v[0], y: e.v[1], z: e.v[2] }, e.s, this.P);
          }
          if (e.k === 'tp' && e.id === this.id) {
            this.st.tps++;
            this.body.pos = { x: e.p[0], y: e.p[1], z: e.p[2] };
            this.body.vel = { x: 0, y: 0, z: 0 };
            this.fellSent = false;
          }
          if (e.k === 'elim' && e.id === this.id) this.st.elims++;
          if (e.k === 'pong') this.offset = e.now - Date.now();
        }
        break;
      case 'pong':
        this.offset = m.now + (Date.now() - m.c) / 2 - Date.now();
        break;
    }
  }

  step(dt: number): void {
    if (!this.arena || !this.show || !this.id) return;
    const t = (this.now() - this.show.roundStart) / 1000;
    this.arena.update(t);
    const b = this.body;
    if (this.ghost) {
      b.pos.y = 9;
      this.sendState(dt);
      return;
    }
    const nowMs = Date.now();
    if (nowMs > this.nextTurn) {
      this.nextTurn = nowMs + this.rng.range(600, 2200);
      // Mostly walk towards the arena centre with noise (like a human who wants to stay alive).
      const cx = this.arena.center.x - b.pos.x, cz = this.arena.center.z - b.pos.z;
      const a = Math.atan2(cx, cz) + this.rng.range(-1.6, 1.6);
      this.dir = this.rng.chance(0.15) ? { x: 0, z: 0 } : { x: Math.sin(a), z: Math.cos(a) };
    }
    const phase = this.show.phase;
    b.frozen = phase === 'intro' || phase === 'countdown' || this.forceFrozen;
    const flags = mutatorFlags(this.show.mutators);
    const force = flags.size ? mutatorForce(flags, t, b.pos, this.arena.center, this.show.seed, { x: 0, y: 0, z: 0 }) : undefined;
    const ev = stepBody(b, { mx: this.dir.x, mz: this.dir.z, jump: this.rng.chance(0.01), dash: this.rng.chance(0.004) }, this.arena.colliders, this.P, dt, { force });
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    this.st.maxSpeed = Math.max(this.st.maxSpeed, sp);
    if (sp > 46 && this.st.spikes.length < 5) this.st.spikes.push(`${phase}:${this.show.game} v=${sp.toFixed(1)} pos=${[b.pos.x, b.pos.y, b.pos.z].map((x) => x.toFixed(1))}`);
    if (ev.killed && !this.fellSent) {
      this.fellSent = true;
      this.send({ t: 'act', a: 'fell' });
    }
    if (b.pos.y < this.arena.killY - 1 && !this.fellSent) {
      this.fellSent = true;
      this.st.falls++;
    }
    if (phase === 'play' && this.rng.chance(0.02)) this.send({ t: 'act', a: 'punch', d: [Math.sin(b.yaw), 0, Math.cos(b.yaw)] });
    if (this.rng.chance(0.002)) this.send({ t: 'emote', e: 'dance' });
    this.sendState(dt);
  }

  sendState(dt: number): void {
    this.sendAcc += dt;
    if (this.sendAcc < 0.05) return;
    this.sendAcc = 0;
    const b = this.body;
    const r = (x: number) => Math.round(x * 100) / 100;
    this.send({ t: 'st', p: [r(b.pos.x), r(b.pos.y), r(b.pos.z)], v: [r(b.vel.x), r(b.vel.y), r(b.vel.z)], y: r(b.yaw), f: b.grounded ? F.GROUNDED : 0 });
  }
}

const clients = Array.from({ length: N }, (_, i) => new FakeClient(i));
const t0 = Date.now();
let last = Date.now();
const iv = setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const c of clients) c.step(dt);
  if (now - t0 > SECONDS * 1000) {
    clearInterval(iv);
    for (const c of clients) {
      console.log(`Человек-${c.idx + 1}${c.isHost ? ' (host)' : ''}: msgs=${c.st.msgs} knocks=${c.st.knocks} tps=${c.st.tps} elims=${c.st.elims} maxSpeed=${c.st.maxSpeed.toFixed(1)}`);
      if (c.st.spikes.length) console.log(`  spikes: ${c.st.spikes.join(' ; ')}`);
    }
    console.log(`phases (client 1): ${clients[0].st.phases.join(' → ')}`);
    for (const c of clients) c.ws.close();
    setTimeout(() => process.exit(0), 300);
  }
}, 16);
