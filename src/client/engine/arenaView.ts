// Builds Three.js visuals for an Arena: merged static geometry with neon edges, dynamic/kinematic meshes,
// toggle (drop/pop) + warning animations, and decor (jumbotrons with video, billboards, stands, host hologram).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Arena, Decor } from '../../shared/arena';
import type { Collider } from '../../shared/physics';
import type { Assets } from './assets';
import type { AudioEngine } from './audio';

const DARK_THRESHOLD = 0.28;
const NEON = [0xff2bd6, 0x19f0ff, 0xb6ff3b, 0xffd23f, 0x8a5bff];

let gridTex: THREE.Texture | null = null;
function getGridTex(): THREE.Texture {
  if (gridTex) return gridTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(0,0,0,.14)';
  for (let i = 0; i < 256; i += 32) {
    g.fillRect(i, 0, 2, 256);
    g.fillRect(0, i, 256, 2);
  }
  g.fillStyle = 'rgba(255,255,255,.5)';
  g.fillRect(0, 0, 256, 3);
  g.fillRect(0, 0, 3, 256);
  gridTex = new THREE.CanvasTexture(c);
  gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
  gridTex.colorSpace = THREE.SRGBColorSpace;
  gridTex.anisotropy = 8;
  return gridTex;
}

let hazardTex: THREE.Texture | null = null;
function getHazardTex(): THREE.Texture {
  if (hazardTex) return hazardTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd23f';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1a1030';
  for (let i = -128; i < 256; i += 44) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 22, 0);
    g.lineTo(i + 22 + 128, 128);
    g.lineTo(i + 128, 128);
    g.fill();
  }
  hazardTex = new THREE.CanvasTexture(c);
  hazardTex.wrapS = hazardTex.wrapT = THREE.RepeatWrapping;
  hazardTex.colorSpace = THREE.SRGBColorSpace;
  return hazardTex;
}

/** Box-projected world-space UVs (so grid textures have constant scale). */
function boxUV(geo: THREE.BufferGeometry, scale: number): void {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    let u: number, v: number;
    if (ny > 0.5) {
      u = p.getX(i);
      v = p.getZ(i);
    } else if (nx > 0.5) {
      u = p.getZ(i);
      v = p.getY(i);
    } else {
      u = p.getX(i);
      v = p.getY(i);
    }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function luminance(hex: number): number {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

export function edgeColorFor(c: Collider, i: number): number {
  if (c.data?.edge !== undefined) return c.data.edge as number;
  const col = c.color ?? 0x2a1f5c;
  if (luminance(col) > DARK_THRESHOLD) return col;
  return c.style === 'floor' || c.style === 'rim' ? 0xff2bd6 : NEON[i % 2];
}

export function geometryFor(c: Collider): THREE.BufferGeometry {
  if (c.shape === 'box') return new THREE.BoxGeometry(c.half.x * 2, c.half.y * 2, c.half.z * 2);
  if (c.shape === 'cyl') {
    const seg = c.style === 'hex' ? 6 : Math.max(16, Math.min(64, Math.round(c.half.x * 6)));
    return new THREE.CylinderGeometry(c.half.x, c.half.x, c.half.y * 2, seg, 1);
  }
  return new THREE.SphereGeometry(c.half.x, 24, 16);
}

const matCache = new Map<string, THREE.Material>();
export function surfaceMaterial(style: string | undefined, color: number): THREE.Material {
  const key = `${style}|${color}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const c = new THREE.Color(color);
  let m: THREE.Material;
  switch (style) {
    case 'neon':
    case 'cannon':
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.4 });
      break;
    case 'rim':
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.1, roughness: 0.4 });
      break;
    case 'bumper':
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.1 });
      break;
    case 'pad':
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.3, roughness: 0.3 });
      break;
    case 'hazard':
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: getHazardTex(), emissive: new THREE.Color(color), emissiveIntensity: 0.6, roughness: 0.5 });
      break;
    case 'kill':
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2, roughness: 0.6, transparent: true, opacity: 0.92 });
      break;
    case 'ice':
      m = new THREE.MeshPhysicalMaterial({ color: 0xbff2ff, roughness: 0.05, metalness: 0.05, clearcoat: 1, transparent: true, opacity: 0.88 });
      break;
    case 'glass':
      m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false });
      break;
    case 'zone':
      m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.5), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      break;
    case 'gold':
    case 'silver':
    case 'bronze':
      m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.9, roughness: 0.22, emissive: c, emissiveIntensity: 0.12 });
      break;
    case 'invisible':
      m = new THREE.MeshBasicMaterial({ visible: false });
      break;
    default: {
      const std = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.15, map: getGridTex() });
      if (luminance(color) > DARK_THRESHOLD) {
        std.emissive = c;
        std.emissiveIntensity = 0.12;
      }
      m = std;
    }
  }
  m.userData.shared = true;
  matCache.set(key, m);
  return m;
}

const lineMatCache = new Map<number, THREE.LineBasicMaterial>();
function lineMat(color: number): THREE.LineBasicMaterial {
  let m = lineMatCache.get(color);
  if (!m) {
    m = new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), toneMapped: false, transparent: true, opacity: 0.95 });
    m.userData.shared = true;
    lineMatCache.set(color, m);
  }
  return m;
}

function wantsEdges(c: Collider): boolean {
  return !['zone', 'invisible', 'glass', 'kill', 'neon', 'bumper', 'rim'].includes(c.style || '') && c.shape !== 'sphere';
}

interface DynEntry {
  obj: THREE.Mesh;
  col: Collider;
  state: 'on' | 'dropping' | 'off' | 'popping';
  t: number;
  mat: THREE.Material;
  warnMat?: THREE.MeshStandardMaterial;
}

export interface DecorInstance {
  obj: THREE.Object3D;
  update?(dt: number, t: number): void;
  dispose?(): void;
}

export class ArenaView {
  group = new THREE.Group();
  private dyn = new Map<number, DynEntry>();
  private warn = new Set<number>();
  private decor: DecorInstance[] = [];
  private videos: HTMLVideoElement[] = [];
  private owned: { dispose(): void }[] = [];
  private pulse: { mat: THREE.MeshStandardMaterial; base: number; speed: number }[] = [];
  private toggles: Collider[] = [];
  time = 0;

  constructor(
    public arena: Arena,
    private assets: Assets,
    private audio: AudioEngine,
  ) {
    this.toggles = arena.colliders.filter((c) => c.toggle);
    this.build();
  }

  private build(): void {
    const staticGroups = new Map<string, { geos: THREE.BufferGeometry[]; mat: THREE.Material }>();
    const edgeGroups = new Map<number, THREE.BufferGeometry[]>();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    this.arena.colliders.forEach((c, i) => {
      if (c.hidden || c.style === 'invisible') return;
      const color = c.color ?? 0x2a1f5c;
      const mat = surfaceMaterial(c.style, color);
      const dynamic = c.kinematic || c.toggle;
      const geo = geometryFor(c);
      if (!['zone', 'bumper', 'neon', 'kill', 'glass'].includes(c.style || '')) boxUV(geo, 0.25);
      if (dynamic) {
        const mesh = new THREE.Mesh(geo, c.toggle ? mat.clone() : mat);
        mesh.receiveShadow = true;
        mesh.castShadow = c.shape !== 'cyl' || c.half.x < 6;
        if (wantsEdges(c)) {
          const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), lineMat(edgeColorFor(c, i)));
          mesh.add(e);
        }
        mesh.position.set(c.pos.x, c.pos.y, c.pos.z);
        mesh.quaternion.set(c.rot.x, c.rot.y, c.rot.z, c.rot.w);
        this.group.add(mesh);
        this.dyn.set(c.id, { obj: mesh, col: c, state: c.enabled ? 'on' : 'off', t: 0, mat: mesh.material as THREE.Material });
        if (!c.enabled) mesh.visible = false;
        if (c.style === 'bumper' || c.style === 'pad') this.pulse.push({ mat: mesh.material as THREE.MeshStandardMaterial, base: c.style === 'pad' ? 1.3 : 0.9, speed: 3 + (i % 3) });
        return;
      }
      q.set(c.rot.x, c.rot.y, c.rot.z, c.rot.w);
      m4.compose(new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z), q, new THREE.Vector3(1, 1, 1));
      if (wantsEdges(c)) {
        const eg = new THREE.EdgesGeometry(geo, 30);
        eg.applyMatrix4(m4);
        const ec = edgeColorFor(c, i);
        (edgeGroups.get(ec) || edgeGroups.set(ec, []).get(ec)!).push(eg);
      }
      const wgeo = geo.clone();
      wgeo.applyMatrix4(m4);
      if (!['zone', 'bumper', 'neon', 'kill', 'glass'].includes(c.style || '')) boxUV(wgeo, 0.25);
      geo.dispose();
      const key = `${c.style}|${color}`;
      const grp = staticGroups.get(key) || staticGroups.set(key, { geos: [], mat }).get(key)!;
      grp.geos.push(wgeo.index ? wgeo.toNonIndexed() : wgeo);
      if (c.style === 'bumper' || c.style === 'pad') this.pulse.push({ mat: mat as THREE.MeshStandardMaterial, base: c.style === 'pad' ? 1.3 : 0.9, speed: 3 });
    });
    for (const { geos, mat } of staticGroups.values()) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.owned.push(merged);
    }
    for (const [color, geos] of edgeGroups) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      this.group.add(new THREE.LineSegments(merged, lineMat(color)));
      this.owned.push(merged);
    }
    for (const d of this.arena.decor) {
      const inst = this.buildDecor(d);
      if (inst) {
        this.decor.push(inst);
        this.group.add(inst.obj);
      }
    }
  }

  meshFor(id: number): THREE.Mesh | undefined {
    return this.dyn.get(id)?.obj;
  }

  /** Apply standard game state keys: off (disabled collider ids), warn (flashing ids). */
  applyState(g: { off?: number[]; warn?: number[] } | undefined): void {
    const off = new Set(g?.off || []);
    for (const c of this.toggles) {
      const shouldOn = !off.has(c.id);
      if (c.enabled === shouldOn) continue;
      c.enabled = shouldOn;
      const e = this.dyn.get(c.id);
      if (!e) continue;
      e.state = shouldOn ? 'popping' : 'dropping';
      e.t = 0;
      e.obj.visible = true;
    }
    this.warn = new Set(g?.warn || []);
  }

  /** Collider ids currently flashing (for games drawing their own instanced meshes). */
  isWarn(id: number): boolean {
    return this.warn.has(id);
  }

  update(dt: number, t: number): void {
    this.time += dt;
    for (const e of this.dyn.values()) {
      const c = e.col;
      const o = e.obj;
      if (e.state === 'dropping') {
        e.t += dt;
        const k = e.t / 0.9;
        o.position.set(c.pos.x, c.pos.y - k * k * 12, c.pos.z);
        o.scale.setScalar(Math.max(0.01, 1 - k * 0.6));
        if (k >= 1) {
          e.state = 'off';
          o.visible = false;
        }
        continue;
      }
      if (e.state === 'off') continue;
      if (e.state === 'popping') {
        e.t += dt;
        const k = Math.min(1, e.t / 0.35);
        o.scale.setScalar(k < 1 ? 0.6 + 0.4 * Math.sin(k * Math.PI * 0.5) * 1.05 : 1);
        if (k >= 1) {
          e.state = 'on';
          o.scale.setScalar(1);
        }
      }
      o.position.set(c.pos.x, c.pos.y, c.pos.z);
      o.quaternion.set(c.rot.x, c.rot.y, c.rot.z, c.rot.w);
      if (this.warn.has(c.id)) {
        const m = o.material as THREE.MeshStandardMaterial;
        if (m.emissive) {
          m.emissive.setHex(0xff3020);
          m.emissiveIntensity = 0.6 + Math.abs(Math.sin(this.time * 14)) * 1.6;
        }
        o.position.x += Math.sin(this.time * 60 + c.id) * 0.04;
        o.position.z += Math.cos(this.time * 55 + c.id) * 0.04;
      } else if (c.toggle) {
        const m = o.material as THREE.MeshStandardMaterial;
        const base = e.mat as THREE.MeshStandardMaterial;
        if (m.emissive && base.userData.baseEmissive === undefined) {
          base.userData.baseEmissive = m.emissive.getHex();
          base.userData.baseEI = m.emissiveIntensity;
        }
        if (m.emissive && m.emissive.getHex() === 0xff3020) {
          m.emissive.setHex(base.userData.baseEmissive ?? 0);
          m.emissiveIntensity = base.userData.baseEI ?? 0;
        }
      }
    }
    for (const p of this.pulse) p.mat.emissiveIntensity = p.base * (0.75 + 0.35 * Math.sin(this.time * p.speed));
    for (const d of this.decor) d.update?.(dt, t);
  }

  // ------------------------------------------------------------------ decor

  private buildDecor(d: Decor): DecorInstance | null {
    switch (d.kind) {
      case 'screen':
        return this.screen(d);
      case 'billboard':
        return this.billboard(d);
      case 'stands':
        return this.stands(d);
      case 'host':
        return this.host(d);
      case 'wardrobe':
        return this.booth(d, 'ГАРДЕРОБ', '#19f0ff');
      case 'jukebox':
        return this.booth(d, 'МУЗЫКА', '#ffd23f');
      case 'confetti_cannon': {
        const g = new THREE.Group();
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 2.2, 16), surfaceMaterial('neon', 0xff2bd6));
        m.rotation.z = d.yaw || 0;
        m.position.y = 1.1;
        g.add(m);
        g.position.set(d.pos.x, d.pos.y, d.pos.z);
        return { obj: g };
      }
      default:
        return null;
    }
  }

  private screen(d: Decor): DecorInstance {
    const s = d.scale || 1;
    const W = 16 * s, H = 9 * s;
    const g = new THREE.Group();
    g.position.set(d.pos.x, d.pos.y, d.pos.z);
    g.rotation.y = d.yaw || 0;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, H + 0.8, 0.5), surfaceMaterial('platform', 0x1e1b3a));
    frame.position.z = -0.3;
    g.add(frame);
    frame.add(new THREE.LineSegments(new THREE.EdgesGeometry(frame.geometry), lineMat(0xff2bd6)));
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, d.pos.y + 10, 12), surfaceMaterial('platform', 0x1e1b3a));
    post.position.set(0, -(d.pos.y + 10) / 2 - H / 2, -0.4);
    g.add(post);
    const vids = this.assets.jumbotron();
    const slot = Number(d.data?.slot ?? 0);
    let tex: THREE.Texture;
    let upd: ((dt: number) => void) | undefined;
    if (vids.length && this.videos.length < 4) {
      const pick = vids[(slot * 5 + Math.floor(Math.random() * vids.length)) % vids.length];
      const v = document.createElement('video');
      v.src = pick.file;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.crossOrigin = 'anonymous';
      v.preload = 'auto';
      v.play().catch(() => {});
      this.videos.push(v);
      tex = new THREE.VideoTexture(v);
      tex.colorSpace = THREE.SRGBColorSpace;
      let since = 0;
      upd = (dt) => {
        since += dt;
        if (v.paused && since > 2) {
          since = 0;
          v.play().catch(() => {});
        }
        if (since > 24 && vids.length > 1) {
          since = 0;
          v.src = vids[Math.floor(Math.random() * vids.length)].file;
          v.play().catch(() => {});
        }
      };
    } else {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 288;
      const cx = c.getContext('2d')!;
      const ct = new THREE.CanvasTexture(c);
      ct.colorSpace = THREE.SRGBColorSpace;
      tex = ct;
      let acc = 0, tt = slot * 3;
      const lines = ['КОСМОБАЛАГАН', 'ПРЯМОЙ ЭФИР', 'РЕЙТИНГИ ↑↑↑', 'ГРАВИКОЛА', 'ХАОС 24/7'];
      upd = (dt) => {
        acc += dt;
        tt += dt;
        if (acc < 0.1) return;
        acc = 0;
        const gr = cx.createLinearGradient(0, 0, 512, 288);
        gr.addColorStop(0, `hsl(${(tt * 40) % 360},80%,25%)`);
        gr.addColorStop(1, `hsl(${(tt * 40 + 120) % 360},80%,12%)`);
        cx.fillStyle = gr;
        cx.fillRect(0, 0, 512, 288);
        cx.fillStyle = 'rgba(255,255,255,.06)';
        for (let y = 0; y < 288; y += 4) cx.fillRect(0, y, 512, 1);
        cx.font = '64px "Russo One", sans-serif';
        cx.textAlign = 'center';
        cx.fillStyle = '#fff';
        cx.shadowColor = '#ff2bd6';
        cx.shadowBlur = 24;
        cx.fillText(lines[Math.floor(tt / 3) % lines.length], 256, 165 + Math.sin(tt * 3) * 6);
        cx.shadowBlur = 0;
        ct.needsUpdate = true;
      };
    }
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.15, 1.15, 1.15) }));
    g.add(scr);
    return {
      obj: g,
      update: (dt) => upd?.(dt),
      dispose: () => tex.dispose(),
    };
  }

  private billboard(d: Decor): DecorInstance {
    const posters = this.assets.posters();
    const slot = Number(d.data?.slot ?? 0);
    const p = posters.length ? posters[slot % posters.length] : undefined;
    const brands = [['Гравикола', 'Пей — и взлетай!'], ['Кваркофе', 'Бодрит на субатомном уровне'], ['Чёрная Дыра Бургер', 'Затягивает!'], ['Лунный Сыр', 'С дырками от метеоритов'], ['Туманность-Такси', 'Довезём за парсек'], ['МетеорСтрах', 'Застрахуем от всего'], ['Плюх-Шампунь', 'Для блестящей слизи'], ['Астро-Носки', 'Не теряются в вакууме']];
    const [brand, slogan] = p ? [p.brand, p.slogan] : brands[slot % brands.length];
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 640;
    const g2 = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const draw = (img?: HTMLImageElement) => {
      const gr = g2.createLinearGradient(0, 0, 0, 640);
      gr.addColorStop(0, '#2a0e5c');
      gr.addColorStop(1, '#0b0620');
      g2.fillStyle = gr;
      g2.fillRect(0, 0, 512, 640);
      if (img) g2.drawImage(img, 0, 0, 512, 512);
      const fade = g2.createLinearGradient(0, 380, 0, 520);
      fade.addColorStop(0, 'rgba(11,6,32,0)');
      fade.addColorStop(1, 'rgba(11,6,32,1)');
      g2.fillStyle = fade;
      g2.fillRect(0, 380, 512, 140);
      g2.fillStyle = '#0b0620';
      g2.fillRect(0, 512, 512, 128);
      g2.textAlign = 'center';
      g2.font = `${brand.length > 14 ? 40 : 52}px "Russo One", sans-serif`;
      g2.fillStyle = '#ffffff';
      g2.shadowColor = '#ff2bd6';
      g2.shadowBlur = 18;
      g2.fillText(brand, 256, 560);
      g2.shadowBlur = 0;
      g2.font = '600 26px Rubik, sans-serif';
      g2.fillStyle = '#19f0ff';
      g2.fillText(slogan, 256, 606);
      tex.needsUpdate = true;
    };
    draw();
    if (p) {
      const img = new Image();
      img.onload = () => draw(img);
      img.src = p.url;
    }
    document.fonts?.ready.then(() => draw());
    const grp = new THREE.Group();
    grp.position.set(d.pos.x, d.pos.y, d.pos.z);
    grp.rotation.y = d.yaw || 0;
    const s = d.scale || 1;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(5 * s, 6.25 * s), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }));
    grp.add(plane);
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(5.3 * s, 6.55 * s)), lineMat(NEON[slot % NEON.length]));
    grp.add(frame);
    const base = grp.position.y;
    return {
      obj: grp,
      update: (_dt, t) => {
        grp.position.y = base + Math.sin(t * 0.8 + slot) * 0.3;
      },
      dispose: () => tex.dispose(),
    };
  }

  private stands(d: Decor): DecorInstance {
    const R = Number(d.data?.radius ?? 40);
    const g = new THREE.Group();
    const tiers = 3;
    for (let i = 0; i < tiers; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(R + i * 3 + 3, R + i * 3 + 3, 1.2, 64, 1, true), surfaceMaterial('platform', 0x1e1b3a));
      ring.position.y = -3 + i * 2.2;
      (ring.material as THREE.Material).side = THREE.DoubleSide;
      g.add(ring);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R + i * 3 + 1.5, 0.08, 6, 96), surfaceMaterial('rim', i % 2 ? 0x19f0ff : 0xff2bd6));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -2.3 + i * 2.2;
      g.add(rim);
    }
    const N = 260;
    const blob = new THREE.SphereGeometry(0.6, 10, 8);
    const inst = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ roughness: 0.35, emissiveIntensity: 0.25 }), N);
    const cols = ['#ff3b6b', '#ff8a00', '#ffd23f', '#b6ff3b', '#3bff8a', '#19f0ff', '#3b8bff', '#8a5bff', '#ff2bd6', '#ffffff'];
    const seats: { x: number; y: number; z: number; ph: number }[] = [];
    const m = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      const tier = i % tiers;
      const a = (i / N) * Math.PI * 2 * 3 + tier * 0.4;
      const r = R + tier * 3 + 1.5;
      const seat = { x: Math.sin(a) * r, y: -1.6 + tier * 2.2, z: Math.cos(a) * r, ph: Math.random() * 10 };
      seats.push(seat);
      m.makeScale(1, 1.2, 1).setPosition(seat.x, seat.y, seat.z);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    }
    g.add(inst);
    g.position.set(d.pos.x, d.pos.y, d.pos.z);
    let k = 0;
    let excite = 0;
    return {
      obj: g,
      update: (dt, t) => {
        excite = Math.max(0, excite - dt * 0.3);
        const amp = 0.25 + excite;
        for (let n = 0; n < 65; n++) {
          k = (k + 1) % N;
          const s = seats[k];
          const b = Math.abs(Math.sin(t * (3 + (k % 5)) + s.ph)) * amp;
          m.makeScale(1, 1.2 + b * 0.3, 1).setPosition(s.x, s.y + b, s.z);
          inst.setMatrixAt(k, m);
        }
        inst.instanceMatrix.needsUpdate = true;
      },
    };
  }

  private host(d: Decor): DecorInstance {
    const g = new THREE.Group();
    const s = 2.2;
    g.scale.setScalar(s);
    g.position.set(d.pos.x, d.pos.y, d.pos.z);
    const tv = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 0.7), new THREE.MeshStandardMaterial({ color: 0x8a5bff, roughness: 0.4, metalness: 0.3 }));
    tv.position.y = 1.9;
    g.add(tv);
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 96;
    const cx = c.getContext('2d')!;
    const ft = new THREE.CanvasTexture(c);
    ft.colorSpace = THREE.SRGBColorSpace;
    ft.magFilter = THREE.NearestFilter;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.66), new THREE.MeshBasicMaterial({ map: ft, toneMapped: false }));
    face.position.set(0, 1.9, 0.36);
    g.add(face);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5), surfaceMaterial('platform', 0xc0c0ff));
    ant.position.set(0.3, 2.5, 0);
    ant.rotation.z = -0.4;
    g.add(ant);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06), surfaceMaterial('neon', 0xff2bd6));
    tip.position.set(0.4, 2.72, 0);
    g.add(tip);
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.3, 24), new THREE.MeshStandardMaterial({ color: 0x5a1a9a, roughness: 0.3, metalness: 0.5, emissive: 0x2a0e5c, emissiveIntensity: 0.4 }));
    body.position.y = 0.95;
    body.rotation.x = Math.PI;
    g.add(body);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.1), surfaceMaterial('neon', 0xff2bd6));
    bow.position.set(0, 1.45, 0.3);
    g.add(bow);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 32), surfaceMaterial('neon', 0x19f0ff));
    disc.position.y = 0.2;
    g.add(disc);
    const light = new THREE.PointLight(0xff2bd6, 6, 14, 2);
    light.position.set(0, 2.2, 1.2);
    g.add(light);
    let acc = 0, blink = 0;
    const drawFace = (talk: number, t: number) => {
      cx.fillStyle = '#10062a';
      cx.fillRect(0, 0, 128, 96);
      cx.fillStyle = 'rgba(25,240,255,.08)';
      for (let y = 0; y < 96; y += 3) cx.fillRect(0, y, 128, 1);
      cx.fillStyle = '#19f0ff';
      const eh = blink > 0 ? 2 : 12;
      cx.fillRect(34, 28 + (12 - eh) / 2, 14, eh);
      cx.fillRect(80, 28 + (12 - eh) / 2, 14, eh);
      cx.fillStyle = '#ff2bd6';
      cx.fillRect(30, 56, 68, 8);
      cx.fillRect(24, 60, 10, 8);
      cx.fillRect(94, 60, 10, 8);
      cx.fillStyle = '#ffffff';
      const mh = 3 + talk * 16;
      cx.fillRect(52, 70, 24, mh);
      if (Math.sin(t * 0.7) > 0.97) {
        cx.fillStyle = '#ffd23f';
        cx.fillText('★', 110, 16);
      }
      ft.needsUpdate = true;
    };
    drawFace(0, 0);
    const baseY = g.position.y;
    return {
      obj: g,
      update: (dt, t) => {
        g.position.y = baseY + Math.sin(t * 1.3) * 0.15;
        g.rotation.y = (d.yaw || 0) + Math.sin(t * 0.5) * 0.25;
        acc += dt;
        blink = Math.max(0, blink - dt);
        if (Math.random() < dt * 0.4) blink = 0.12;
        if (acc > 0.066) {
          acc = 0;
          drawFace(this.audio.speaking ? this.audio.voiceLevel() : 0, t);
        }
      },
      dispose: () => ft.dispose(),
    };
  }

  private booth(d: Decor, label: string, color: string): DecorInstance {
    const g = new THREE.Group();
    g.position.set(d.pos.x, d.pos.y, d.pos.z);
    g.rotation.y = d.yaw || 0;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3, 0.4), surfaceMaterial('platform', 0x1e1b3a));
    frame.position.set(0, 1.5, -1.6);
    g.add(frame);
    frame.add(new THREE.LineSegments(new THREE.EdgesGeometry(frame.geometry), lineMat(new THREE.Color(color).getHex())));
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.5), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05 }));
    mirror.position.set(0, 1.5, -1.38);
    g.add(mirror);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const cx = c.getContext('2d')!;
    const draw = () => {
      cx.clearRect(0, 0, 256, 64);
      cx.font = '38px "Russo One", sans-serif';
      cx.textAlign = 'center';
      cx.fillStyle = color;
      cx.shadowColor = color;
      cx.shadowBlur = 14;
      cx.fillText(label, 128, 46);
      tex.needsUpdate = true;
    };
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    draw();
    document.fonts?.ready.then(draw);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    sign.position.set(0, 3.4, -1.35);
    g.add(sign);
    return { obj: g, dispose: () => tex.dispose() };
  }

  dispose(): void {
    for (const d of this.decor) d.dispose?.();
    for (const v of this.videos) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    this.videos = [];
    for (const o of this.owned) o.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat) && !mat.userData?.shared) mat.dispose();
    });
    this.group.removeFromParent();
  }
}
