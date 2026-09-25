// The local player's client-authoritative movement, actions and ghost (spectator) flight.

import * as THREE from 'three';
import type { Arena } from '../../shared/arena';
import { CLIENT_SEND_HZ } from '../../shared/constants';
import { v3 } from '../../shared/math';
import { mutatorForce } from '../../shared/mutators';
import { type Body, DEFAULT_PHYS, type PhysParams, applyKnock, makeBody, stepBody } from '../../shared/physics';
import { F, type Vec3Arr } from '../../shared/protocol';
import type { AudioEngine } from '../engine/audio';
import type { CameraRig } from '../engine/camera';
import type { Input } from '../engine/input';
import type { Fx } from '../engine/particles';
import type { Net } from '../net';
import type { PlayerView } from './players';

export class LocalPlayer {
  body: Body = makeBody(v3(0, 3, 0));
  P: PhysParams = { ...DEFAULT_PHYS };
  private override: Partial<PhysParams> | null = null;
  private base: PhysParams = { ...DEFAULT_PHYS };
  flags = new Set<string>();
  seed = 0;
  ghost = false;
  frozen = false;
  forceFrozen = false;
  view: PlayerView | null = null;
  mirror = false;
  /** Disables punch on E (hub uses E for interactions). */
  eInteracts = false;
  private sendAcc = 0;
  private punchAt = 0;
  private specialAt = 0;
  private tomatoAt = 0;
  private fellSent = false;
  private airJumpFlag = 0;
  lastPunch = 0;
  onEvent?: (kind: string) => void;

  constructor(
    public input: Input,
    private net: Net,
    private audio: AudioEngine,
    private fx: Fx,
    private cam: CameraRig,
  ) {}

  setPhys(base: PhysParams): void {
    this.base = base;
    this.P = this.override ? { ...base, ...this.override } : { ...base };
  }
  setOverride(o: Partial<PhysParams> | undefined): void {
    const key = JSON.stringify(o || null);
    if (key === JSON.stringify(this.override)) return;
    this.override = o || null;
    this.setPhys(this.base);
  }

  teleport(p: Vec3Arr): void {
    this.body.pos = { x: p[0], y: p[1], z: p[2] };
    this.body.vel = v3();
    this.body.stun = 0;
    this.fellSent = false;
  }

  knock(v: Vec3Arr, stun: number): void {
    applyKnock(this.body, { x: v[0], y: v[1], z: v[2] }, stun, this.P);
    this.cam.shake(0.35);
  }

  cooldowns(): { dash: number; punch: number; special: number } {
    const now = performance.now();
    return {
      dash: Math.max(0, this.body.dashCd) / this.P.dashCd,
      punch: Math.max(0, this.P.punchCd * 1000 - (now - this.punchAt)) / (this.P.punchCd * 1000),
      special: Math.max(0, 450 - (now - this.specialAt)) / 450,
    };
  }

  /** edges: process pressed-this-frame buttons (only on the first physics sub-step of a frame). */
  update(dt: number, arena: Arena, t: number, others: { pos: { x: number; y: number; z: number }; radius: number }[], edges = true): void {
    const inp = this.input;
    const hit = (c: string) => edges && inp.hit(c);
    const mv = inp.move();
    const f = this.cam.forward();
    const mx0 = this.mirror ? -mv.x : mv.x;
    const wx = f.x * mv.y - f.z * mx0;
    const wz = f.z * mv.y + f.x * mx0;
    if (this.ghost) {
      this.ghostFly(dt, wx, wz, edges);
      return;
    }
    const b = this.body;
    b.frozen = this.frozen || this.forceFrozen;
    if (b.pos.y < arena.killY - 30) {
      b.vel.x = b.vel.y = b.vel.z = 0;
      this.sendState(dt, true);
      return;
    }
    const force = this.flags.size ? mutatorForce(this.flags, t, b.pos, arena.center, this.seed, v3()) : undefined;
    const ev = stepBody(
      b,
      { mx: wx, mz: wz, jump: hit('Space'), dash: hit('ShiftLeft') || hit('ShiftRight') },
      arena.colliders,
      this.P,
      dt,
      { force, others },
    );
    const av = this.view?.avatar;
    const p = b.pos;
    if (ev.jumped) {
      this.audio.sfx('jump');
      av?.jump();
    }
    if (ev.airJumped) {
      this.audio.sfx('jump2');
      av?.playEmote('flip');
      this.airJumpFlag = 0.15;
    }
    if (ev.dashed) {
      this.audio.sfx('dash');
      this.fx.dust({ x: p.x, y: p.y - 0.5, z: p.z }, 6);
    }
    if (ev.landed > 2) {
      av?.land(ev.landed);
      this.audio.sfx(ev.landed > 13 ? 'land_hard' : 'land', { vol: Math.min(1, ev.landed / 12) });
      if (ev.landed > 9) {
        this.fx.dust({ x: p.x, y: p.y - 0.5, z: p.z }, 10);
        this.cam.shake(Math.min(0.4, ev.landed / 50));
      }
    }
    if (ev.padded) {
      this.audio.sfx('pad');
      this.fx.sparkle({ x: p.x, y: p.y - 0.4, z: p.z }, '#b6ff3b', 20);
    }
    if (ev.bounced) {
      this.audio.sfx('bounce');
      this.cam.shake(0.2);
    }
    if (ev.launched) {
      this.audio.sfx('whoosh');
      this.fx.boom({ x: p.x, y: p.y - 0.4, z: p.z }, ['#ff8a00', '#ffd23f']);
    }
    if (ev.killed && !this.fellSent) {
      this.fellSent = true;
      this.net.send({ t: 'act', a: 'fell' });
    }
    if (!b.frozen) {
      const punch = hit('Mouse0') || hit('KeyF') || (!this.eInteracts && hit('KeyE'));
      const now = performance.now();
      if (punch && now - this.punchAt > this.P.punchCd * 1000) {
        this.punchAt = now;
        this.lastPunch = now;
        const d: Vec3Arr = [Math.sin(b.yaw), 0, Math.cos(b.yaw)];
        this.net.send({ t: 'act', a: 'punch', d });
        av?.punch();
        this.audio.sfx('punch');
      }
      const special = hit('KeyR') || (inp.locked && hit('Mouse2'));
      if (special && now - this.specialAt > 150) {
        this.specialAt = now;
        const cf = new THREE.Vector3();
        this.cam.cam.getWorldDirection(cf);
        this.net.send({ t: 'act', a: 'special', d: [cf.x, cf.y, cf.z] });
      }
    }
    if (this.view) {
      this.view.pos.set(p.x, p.y, p.z);
      this.view.vel.set(b.vel.x, b.vel.y, b.vel.z);
      this.view.yaw = b.yaw;
      this.view.flags = (this.view.flags & (F.GHOST | F.FROZEN | F.INVULN)) | this.bits();
    }
    this.airJumpFlag -= dt;
    this.sendState(dt, false);
  }

  private bits(): number {
    const b = this.body;
    return (
      (b.grounded ? F.GROUNDED : 0) |
      (b.dashT > 0 ? F.DASH : 0) |
      (b.stun > 0 ? F.STUN : 0) |
      (Math.hypot(b.vel.x, b.vel.z) > 0.6 ? F.MOVING : 0) |
      (performance.now() - this.punchAt < 250 ? F.PUNCH : 0) |
      (this.airJumpFlag > 0 ? F.AIRJUMP : 0)
    );
  }

  private ghostFly(dt: number, wx: number, wz: number, edges: boolean): void {
    const b = this.body;
    const sp = 13;
    let vy = 0;
    if (this.input.held('Space')) vy += 1;
    if (this.input.held('ShiftLeft') || this.input.held('ControlLeft')) vy -= 1;
    b.vel.x += (wx * sp - b.vel.x) * Math.min(1, dt * 6);
    b.vel.z += (wz * sp - b.vel.z) * Math.min(1, dt * 6);
    b.vel.y += (vy * sp * 0.7 - b.vel.y) * Math.min(1, dt * 6);
    b.pos.x += b.vel.x * dt;
    b.pos.y = Math.max(-40, Math.min(90, b.pos.y + b.vel.y * dt));
    b.pos.z += b.vel.z * dt;
    if (Math.hypot(wx, wz) > 0.1) b.yaw = Math.atan2(wx, wz);
    const now = performance.now();
    if (edges && (this.input.hit('Mouse0') || this.input.hit('KeyF') || this.input.hit('KeyE')) && now - this.tomatoAt > 3500) {
      this.tomatoAt = now;
      const cf = new THREE.Vector3();
      this.cam.cam.getWorldDirection(cf);
      this.net.send({ t: 'act', a: 'tomato', d: [cf.x, cf.y, cf.z] });
      this.onEvent?.('tomato');
    }
    if (this.view) {
      this.view.pos.set(b.pos.x, b.pos.y, b.pos.z);
      this.view.vel.set(b.vel.x, b.vel.y, b.vel.z);
      this.view.yaw = b.yaw;
    }
    this.sendState(dt, false);
  }

  tomatoCooldown(): number {
    return Math.max(0, 3500 - (performance.now() - this.tomatoAt)) / 3500;
  }

  private sendState(dt: number, force: boolean): void {
    this.sendAcc += dt;
    if (this.sendAcc < 1 / CLIENT_SEND_HZ && !force) return;
    this.sendAcc = 0;
    const b = this.body;
    const r = (x: number) => Math.round(x * 100) / 100;
    this.net.send({ t: 'st', p: [r(b.pos.x), r(b.pos.y), r(b.pos.z)], v: [r(b.vel.x), r(b.vel.y), r(b.vel.z)], y: r(b.yaw), f: this.bits() });
  }
}
