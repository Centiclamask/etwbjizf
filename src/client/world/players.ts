// Remote/local player views: interpolation, avatar animation, trails, name tags, flag-derived sound effects.

import * as THREE from 'three';
import type { Arena } from '../../shared/arena';
import { INTERP_DELAY_MS } from '../../shared/constants';
import { titleName } from '../../shared/cosmetics';
import { groundAt } from '../../shared/physics';
import { F, type PlayerInfo, type PlayerSnap } from '../../shared/protocol';
import type { AudioEngine } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import type { Labels, TagData } from '../engine/labels';
import type { Fx } from '../engine/particles';

export interface PlayerView {
  id: string;
  info: PlayerInfo;
  avatar: Avatar;
  isLocal: boolean;
  /** Render position (body centre). */
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  flags: number;
  ghost: boolean;
  team: number;
  buf: { t: number; x: number; y: number; z: number; yaw: number; f: number }[];
  grounded: boolean;
  trailAcc: number;
}

const TRAIL: Record<string, { colors: string[]; size: number; up: number; grav: number; solid?: boolean }> = {
  sparkle: { colors: ['#ffd23f', '#ffffff', '#19f0ff'], size: 0.25, up: 0.6, grav: -0.3 },
  bubbles: { colors: ['#9fe8ff', '#ffffff'], size: 0.35, up: 1.2, grav: -1.2 },
  notes: { colors: ['#ff2bd6', '#19f0ff', '#b6ff3b'], size: 0.3, up: 1.4, grav: -0.8 },
  hearts: { colors: ['#ff6fb5', '#ff2b6b'], size: 0.32, up: 1, grav: -0.6 },
  smoke: { colors: ['#b8aee0', '#7a7a9a'], size: 0.5, up: 0.5, grav: -0.4, solid: true },
  pixels: { colors: ['#ff2bd6', '#19f0ff', '#ffd23f', '#b6ff3b'], size: 0.22, up: 0.3, grav: 2, solid: true },
  fire: { colors: ['#ffd23f', '#ff8a00', '#ff3b30'], size: 0.4, up: 2, grav: -2 },
  rainbow: { colors: ['#ff3b30', '#ff8a00', '#ffd23f', '#3bff8a', '#19f0ff', '#8a5bff'], size: 0.34, up: 0.2, grav: 0 },
};

export class Players {
  map = new Map<string, PlayerView>();
  meId = '';
  tagPos = new Map<string, THREE.Vector3 | null>();

  constructor(
    private scene: THREE.Scene,
    private labels: Labels,
    private audio: AudioEngine,
    private fx: Fx,
  ) {}

  sync(roster: PlayerInfo[], meId: string): void {
    this.meId = meId;
    const seen = new Set<string>();
    for (const info of roster) {
      seen.add(info.id);
      let v = this.map.get(info.id);
      if (!v) {
        const avatar = new Avatar(info.look);
        this.scene.add(avatar.root, avatar.shadow);
        v = { id: info.id, info, avatar, isLocal: info.id === meId, pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), yaw: 0, flags: 0, ghost: false, team: -1, buf: [], grounded: true, trailAcc: 0 };
        this.map.set(info.id, v);
      } else {
        if (JSON.stringify(v.info.look) !== JSON.stringify(info.look)) v.avatar.setLook(info.look);
        v.info = info;
      }
    }
    for (const [id, v] of this.map)
      if (!seen.has(id)) {
        v.avatar.dispose();
        this.labels.remove(id);
        this.map.delete(id);
        this.tagPos.delete(id);
      }
  }

  pushSnap(s: PlayerSnap, t: number): void {
    const v = this.map.get(s.i);
    if (!v) return;
    if (v.isLocal) {
      v.flags = (v.flags & ~(F.GHOST | F.FROZEN | F.INVULN)) | (s.f & (F.GHOST | F.FROZEN | F.INVULN));
      return;
    }
    const last = v.buf[v.buf.length - 1];
    if (last && t <= last.t) return;
    v.buf.push({ t, x: s.p[0], y: s.p[1], z: s.p[2], yaw: s.y, f: s.f });
    if (v.buf.length > 30) v.buf.shift();
  }

  snapTo(id: string, p: [number, number, number]): void {
    const v = this.map.get(id);
    if (!v || v.isLocal) return;
    v.buf = [];
    v.pos.set(p[0], p[1], p[2]);
  }

  private interpolate(v: PlayerView, renderT: number, dt: number): void {
    const b = v.buf;
    if (!b.length) return;
    const prev = v.pos.clone();
    let a = b[0], c = b[b.length - 1];
    if (renderT <= a.t) {
      v.pos.set(a.x, a.y, a.z);
      v.yaw = a.yaw;
    } else if (renderT >= c.t) {
      const n = b.length;
      const extra = Math.min(renderT - c.t, 150) / 1000;
      if (n >= 2) {
        const p = b[n - 2];
        const k = 1000 / Math.max(1, c.t - p.t);
        v.pos.set(c.x + (c.x - p.x) * k * extra, c.y + (c.y - p.y) * k * extra, c.z + (c.z - p.z) * k * extra);
      } else v.pos.set(c.x, c.y, c.z);
      v.yaw = c.yaw;
    } else {
      for (let i = 0; i < b.length - 1; i++)
        if (b[i].t <= renderT && b[i + 1].t >= renderT) {
          a = b[i];
          c = b[i + 1];
          break;
        }
      const k = (renderT - a.t) / Math.max(1, c.t - a.t);
      v.pos.set(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k);
      let dy = c.yaw - a.yaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      v.yaw = a.yaw + dy * k;
    }
    if (dt > 0) v.vel.lerp(prev.sub(v.pos).multiplyScalar(-1 / dt), 0.3);
    const f = (renderT >= c.t ? c : a).f;
    this.flagEvents(v, v.flags, f);
    v.flags = f;
  }

  private flagEvents(v: PlayerView, old: number, f: number): void {
    const p = v.pos;
    const wasG = !!(old & F.GROUNDED), isG = !!(f & F.GROUNDED);
    if (f & F.GHOST) return;
    if (wasG && !isG && v.vel.y > 2) {
      this.audio.sfx('jump', { pos: p, vol: 0.5, minGap: 0 });
      v.avatar.jump();
    }
    if (!wasG && isG) {
      const impact = Math.max(3, -v.vel.y);
      v.avatar.land(impact);
      if (impact > 8) this.fx.dust(new THREE.Vector3(p.x, p.y - 0.5, p.z), 8);
      this.audio.sfx(impact > 12 ? 'land_hard' : 'land', { pos: p, vol: 0.5, minGap: 0 });
    }
    if (f & F.DASH && !(old & F.DASH)) this.audio.sfx('dash', { pos: p, vol: 0.6, minGap: 0 });
    if (f & F.AIRJUMP && !(old & F.AIRJUMP)) this.audio.sfx('jump2', { pos: p, vol: 0.5, minGap: 0 });
    if (f & F.PUNCH && !(old & F.PUNCH)) v.avatar.punch();
  }

  /** Per-frame update for all avatars. local: position is driven by LocalPlayer. */
  update(dt: number, serverNow: number, arena: Arena | null, o: { scale: number; invisible: boolean; darkness: boolean; bighead: boolean; t: number; tags: (v: PlayerView) => TagData }): void {
    const renderT = serverNow - INTERP_DELAY_MS;
    for (const v of this.map.values()) {
      if (!v.isLocal) this.interpolate(v, renderT, dt);
      const av = v.avatar;
      v.ghost = !!(v.flags & F.GHOST);
      av.root.position.copy(v.pos);
      av.root.rotation.y = v.yaw;
      av.root.scale.setScalar(o.scale);
      av.setGhost(v.ghost);
      let op = 1;
      if (o.invisible && !v.ghost) {
        const ph = (o.t + (v.id.charCodeAt(1) % 3)) % 6;
        op = ph > 3.6 ? (v.isLocal ? 0.45 : 0.06) : 1;
      }
      if (v.flags & F.INVULN) op *= Math.sin(performance.now() / 45) > 0 ? 1 : 0.35;
      av.setOpacity(op);
      av.glow = o.darkness ? 0.9 : 0;
      av.bigHead = o.bighead;
      const speed = Math.hypot(v.vel.x, v.vel.z);
      av.update({
        speed,
        vy: v.vel.y,
        grounded: !!(v.flags & F.GROUNDED),
        stun: !!(v.flags & F.STUN),
        dash: !!(v.flags & F.DASH),
        frozen: !!(v.flags & F.FROZEN),
        dt,
      });
      if (arena) av.updateShadow(groundAt(arena.colliders, v.pos.x, v.pos.z, v.pos.y), o.scale);
      const trail = TRAIL[v.info.look.trail];
      if (trail && !v.ghost && op > 0.5 && (speed > 2.5 || !(v.flags & F.GROUNDED))) {
        v.trailAcc += dt * 40;
        const n = Math.floor(v.trailAcc);
        v.trailAcc -= n;
        if (n > 0) {
          const e = { pos: { x: v.pos.x, y: v.pos.y - 0.25 * o.scale, z: v.pos.z }, n, speed: 0.6, up: trail.up, color: trail.colors, size: trail.size * o.scale, life: 0.9, gravity: trail.grav, drag: 2, spread: 0.25 };
          if (trail.solid) this.fx.emitSolid(e);
          else this.fx.emit({ ...e, intensity: 1.6 });
        }
      }
      const tp = this.tagPos.get(v.id) || new THREE.Vector3();
      tp.set(v.pos.x, v.pos.y + 1.05 * o.scale + (o.bighead ? 0.5 : 0), v.pos.z);
      this.tagPos.set(v.id, op < 0.2 ? null : tp);
      this.labels.set(v.id, o.tags(v));
    }
  }

  defaultTag(v: PlayerView): TagData {
    const title = v.info.bot || v.info.look.title === 'rookie' ? '' : titleName(v.info.look.title);
    return { name: v.info.name, title, bot: v.info.bot, me: v.isLocal, ghost: v.ghost, team: v.team };
  }

  clearBuffers(): void {
    for (const v of this.map.values()) v.buf = [];
  }
}
