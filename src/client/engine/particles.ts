// Cheap particle systems (THREE.Points) + expanding shockwave rings.

import * as THREE from 'three';
import { PARTICLE_FS, PARTICLE_VS } from './shaders';

type P3 = { x: number; y: number; z: number };
export type ColorIn = string | number | (string | number)[];

function spriteTex(kind: 'glow' | 'square'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  if (kind === 'glow') {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  } else {
    g.fillStyle = '#fff';
    g.beginPath();
    g.roundRect(12, 18, 40, 28, 6);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const _col = new THREE.Color();
function pickColor(c: ColorIn | undefined, i: number): THREE.Color {
  if (c === undefined) return _col.set(0xffffff);
  const v = Array.isArray(c) ? c[i % c.length] : c;
  return _col.set(v as THREE.ColorRepresentation);
}

export interface EmitOpts {
  pos: P3;
  n: number;
  spread?: number;
  speed?: number;
  up?: number;
  dir?: P3;
  color?: ColorIn;
  size?: number;
  sizeEnd?: number;
  life?: number;
  gravity?: number;
  drag?: number;
  intensity?: number;
}

class System {
  points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private cursor = 0;
  private active = false;
  mat: THREE.ShaderMaterial;

  constructor(
    private cap: number,
    kind: 'glow' | 'square',
    additive: boolean,
  ) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    this.s0 = new Float32Array(cap);
    this.s1 = new Float32Array(cap);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      uniforms: { map: { value: spriteTex(kind) }, scale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  emit(o: EmitOpts): void {
    const n = Math.min(o.n, this.cap);
    const inten = o.intensity ?? 1;
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.cap;
      const sp = (o.speed ?? 4) * (0.35 + Math.random() * 0.65);
      let dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl;
      dy /= dl;
      dz /= dl;
      if (o.dir) {
        dx = dx * 0.35 + o.dir.x;
        dy = dy * 0.35 + o.dir.y;
        dz = dz * 0.35 + o.dir.z;
      }
      const s = o.spread ?? 0.2;
      this.pos[i * 3] = o.pos.x + (Math.random() - 0.5) * s * 2;
      this.pos[i * 3 + 1] = o.pos.y + (Math.random() - 0.5) * s * 2;
      this.pos[i * 3 + 2] = o.pos.z + (Math.random() - 0.5) * s * 2;
      this.vel[i * 3] = dx * sp;
      this.vel[i * 3 + 1] = dy * sp + (o.up ?? 0);
      this.vel[i * 3 + 2] = dz * sp;
      const c = pickColor(o.color, k);
      this.col[i * 3] = c.r * inten;
      this.col[i * 3 + 1] = c.g * inten;
      this.col[i * 3 + 2] = c.b * inten;
      const life = (o.life ?? 0.8) * (0.6 + Math.random() * 0.6);
      this.life[i] = life;
      this.max[i] = life;
      this.grav[i] = o.gravity ?? 6;
      this.drag[i] = o.drag ?? 1.5;
      this.s0[i] = (o.size ?? 0.35) * (0.6 + Math.random() * 0.8);
      this.s1[i] = o.sizeEnd ?? this.s0[i] * 0.2;
      this.size[i] = this.s0[i];
      this.alpha[i] = 1;
    }
    this.active = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.max[i];
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.alpha[i] = t < 0.1 ? t * 10 : 1 - Math.pow(t, 2.2);
    }
    if (!alive) this.active = false;
    const a = this.geo.attributes;
    a.position.needsUpdate = true;
    a.pcolor.needsUpdate = true;
    a.size.needsUpdate = true;
    a.alpha.needsUpdate = true;
  }
}

export class Fx {
  glow: System;
  solid: System;
  private rings: { mesh: THREE.Mesh; t: number; dur: number; size: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 64);

  constructor(private scene: THREE.Scene) {
    this.glow = new System(3500, 'glow', true);
    this.solid = new System(2500, 'square', false);
    scene.add(this.glow.points, this.solid.points);
  }

  setScale(s: number): void {
    this.glow.mat.uniforms.scale.value = s;
    this.solid.mat.uniforms.scale.value = s;
  }

  emit(o: EmitOpts): void {
    this.glow.emit(o);
  }
  emitSolid(o: EmitOpts): void {
    this.solid.emit(o);
  }

  hit(p: P3, color: string = '#ffffff'): void {
    this.glow.emit({ pos: p, n: 22, speed: 7, color: [color, '#ffffff'], size: 0.4, life: 0.45, gravity: 4, intensity: 2.2 });
  }
  dust(p: P3, n = 10): void {
    this.solid.emit({ pos: { x: p.x, y: p.y + 0.05, z: p.z }, n, speed: 2.5, up: 0.8, color: ['#c9b8ff', '#8a7bd0'], size: 0.35, sizeEnd: 0.6, life: 0.5, gravity: 1, drag: 4 });
  }
  boom(p: P3, color: ColorIn = ['#ffd23f', '#ff8a00', '#ff4d3d']): void {
    this.glow.emit({ pos: p, n: 90, speed: 13, color, size: 0.9, sizeEnd: 0.1, life: 0.9, gravity: 3, drag: 2.2, intensity: 2.5 });
    this.solid.emit({ pos: p, n: 30, speed: 6, up: 2, color: ['#444', '#777', '#222'], size: 0.9, sizeEnd: 1.6, life: 1.2, gravity: -0.5, drag: 2 });
    this.ring(p, 6, 0.6, '#ffb040');
  }
  confetti(p: P3, n = 80, colors: ColorIn = ['#ff2bd6', '#19f0ff', '#ffd23f', '#b6ff3b', '#ffffff', '#8a5bff']): void {
    this.solid.emit({ pos: p, n, speed: 9, up: 5, color: colors, size: 0.28, sizeEnd: 0.26, life: 2.6, gravity: 5, drag: 1.3, spread: 0.5 });
  }
  splat(p: P3, color: ColorIn = '#ff3b30'): void {
    this.solid.emit({ pos: p, n: 26, speed: 6, up: 2, color, size: 0.35, life: 0.7, gravity: 14, drag: 1 });
  }
  sparkle(p: P3, color: ColorIn = '#ffd23f', n = 16): void {
    this.glow.emit({ pos: p, n, speed: 3, up: 1.5, color, size: 0.3, life: 0.8, gravity: -0.5, intensity: 2, spread: 0.4 });
  }
  ring(p: P3, size = 5, dur = 0.7, color: string = '#19f0ff'): void {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(p.x, p.y + 0.08, p.z);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, dur, size });
  }

  /** Dispatch a server fx event by kind. */
  play(kind: string, p: P3, c?: string, n?: number, s?: number): void {
    switch (kind) {
      case 'hit':
        return this.hit(p, c);
      case 'boom':
        return this.boom(p);
      case 'confetti':
        return this.confetti(p, n ?? 80, c ? [c, '#ffffff', '#ffd23f'] : undefined);
      case 'splat':
        return this.splat(p, c);
      case 'sparkle':
        return this.sparkle(p, c, n);
      case 'dust':
        return this.dust(p, n);
      case 'shockwave':
        return this.ring(p, s ?? 8, 0.8, c || '#ff4d3d');
      case 'ring':
        return this.ring(p, s ?? 4, 0.6, c || '#19f0ff');
      default:
        return this.sparkle(p, c, n);
    }
  }

  update(dt: number): void {
    this.glow.update(dt);
    this.solid.update(dt);
    for (const r of this.rings) {
      r.t += dt;
      const k = r.t / r.dur;
      const s = 0.2 + k * r.size;
      r.mesh.scale.set(s, s, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }
    this.rings = this.rings.filter((r) => {
      if (r.t < r.dur) return true;
      r.mesh.removeFromParent();
      (r.mesh.material as THREE.Material).dispose();
      return false;
    });
  }
}
