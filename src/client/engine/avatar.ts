// «Плюх» — procedural jelly-bean avatar: pattern skin, eyes, hats, squash & stretch, emotes.

import * as THREE from 'three';
import { DEFAULT_LOOK, type Look } from '../../shared/cosmetics';
import { clamp } from '../../shared/math';

const G = {
  body: new THREE.SphereGeometry(0.5, 36, 26),
  sphere: new THREE.SphereGeometry(1, 18, 14),
  lowSphere: new THREE.SphereGeometry(1, 10, 8),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  cone: new THREE.ConeGeometry(1, 1, 24),
  torus: new THREE.TorusGeometry(1, 0.18, 10, 32),
  box: new THREE.BoxGeometry(1, 1, 1),
  shadow: new THREE.PlaneGeometry(1, 1),
};
for (const g of Object.values(G)) g.userData.shared = true;

const matCache = new Map<string, THREE.Material>();
function mat(color: THREE.ColorRepresentation, o: { emissive?: number; rough?: number; metal?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${new THREE.Color(color).getHexString()}|${o.emissive || 0}|${o.rough ?? 0.5}|${o.metal ?? 0}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.5, metalness: o.metal ?? 0 });
    if (o.emissive) {
      m.emissive = new THREE.Color(color);
      m.emissiveIntensity = o.emissive;
    }
    m.userData.shared = true;
    matCache.set(key, m);
  }
  return m;
}

let shadowTex: THREE.Texture | null = null;
function getShadowTex(): THREE.Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,.6)');
  gr.addColorStop(0.6, 'rgba(0,0,0,.25)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

const skinCache = new Map<string, THREE.CanvasTexture>();
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, clamp(hsl.l + k, 0, 1));
  return `#${c.getHexString()}`;
}

/** Body skin texture: base colour + procedural pattern (tiles horizontally around the sphere). */
export function skinTexture(color: string, pattern: string): THREE.CanvasTexture {
  const key = `${color}|${pattern}`;
  const hit = skinCache.get(key);
  if (hit) return hit;
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const light = shade(color, 0.16), dark = shade(color, -0.2);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, light);
  grad.addColorStop(0.55, color);
  grad.addColorStop(1, dark);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const rnd = (() => {
    let s = 1234;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  })();
  const star = (x: number, y: number, r: number) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  };
  const heart = (x: number, y: number, s: number) => {
    g.beginPath();
    g.moveTo(x, y + s * 0.3);
    g.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
    g.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
    g.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
    g.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
    g.fill();
  };
  switch (pattern) {
    case 'stripes':
      g.fillStyle = shade(color, 0.28);
      for (let y = 20; y < H; y += 44) g.fillRect(0, y, W, 16);
      break;
    case 'dots':
      g.fillStyle = '#ffffff';
      for (let y = 18; y < H; y += 40) for (let x = (y / 40) % 2 ? 32 : 0; x < W; x += 64) {
        g.beginPath();
        g.arc(x, y, 9, 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'checker':
      g.fillStyle = dark;
      for (let y = 0; y < H; y += 32) for (let x = (y / 32) % 2 ? 32 : 0; x < W; x += 64) g.fillRect(x, y, 32, 32);
      break;
    case 'stars':
      g.fillStyle = '#FFD23F';
      for (let i = 0; i < 26; i++) star((i * 97) % W, 20 + ((i * 53) % (H - 40)), 10 + (i % 3) * 4);
      break;
    case 'hearts':
      g.fillStyle = '#FF6FB5';
      for (let i = 0; i < 22; i++) heart((i * 89) % W, 10 + ((i * 61) % (H - 40)), 22);
      break;
    case 'zebra':
      g.fillStyle = '#15102a';
      for (let x = 0; x < W; x += 42) {
        g.beginPath();
        g.moveTo(x, 0);
        for (let y = 0; y <= H; y += 16) g.lineTo(x + Math.sin(y * 0.05 + x) * 12, y);
        for (let y = H; y >= 0; y -= 16) g.lineTo(x + 14 + Math.sin(y * 0.05 + x + 1) * 12, y);
        g.fill();
      }
      break;
    case 'camo':
      for (const col of [dark, shade(color, -0.35), light]) {
        g.fillStyle = col;
        for (let i = 0; i < 26; i++) {
          g.beginPath();
          g.ellipse(rnd() * W, rnd() * H, 18 + rnd() * 30, 10 + rnd() * 18, rnd() * 3, 0, Math.PI * 2);
          g.fill();
        }
      }
      break;
    case 'lightning':
      g.strokeStyle = '#FFD23F';
      g.lineWidth = 7;
      for (let x = 20; x < W; x += 85) {
        g.beginPath();
        let yy = 0;
        g.moveTo(x, yy);
        while (yy < H) {
          yy += 28;
          g.lineTo((yy / 28) % 2 ? x + 18 : x - 6, yy);
        }
        g.stroke();
      }
      break;
    case 'galaxy': {
      const gg = g.createLinearGradient(0, 0, W, H);
      gg.addColorStop(0, '#1a0840');
      gg.addColorStop(0.5, '#5a1a9a');
      gg.addColorStop(1, '#0b2a5a');
      g.fillStyle = gg;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 18; i++) {
        const rg = g.createRadialGradient(rnd() * W, rnd() * H, 0, rnd() * W, rnd() * H, 60);
        rg.addColorStop(0, 'rgba(255,43,214,.35)');
        rg.addColorStop(1, 'rgba(255,43,214,0)');
        g.fillStyle = rg;
        g.fillRect(0, 0, W, H);
      }
      g.fillStyle = '#fff';
      for (let i = 0; i < 160; i++) g.fillRect(rnd() * W, rnd() * H, rnd() < 0.1 ? 3 : 1.5, rnd() < 0.1 ? 3 : 1.5);
      break;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  skinCache.set(key, tex);
  return tex;
}

function part(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  return mesh;
}

function buildEyes(type: string, bodyColor: string): THREE.Group {
  const g = new THREE.Group();
  const white = mat('#ffffff', { rough: 0.2 });
  const black = mat('#120a24', { rough: 0.3 });
  const shine = mat('#ffffff', { emissive: 1.5 });
  const pair = (fn: (s: number) => void) => [-1, 1].forEach(fn);
  switch (type) {
    case 'cyclops':
      g.add(part(G.sphere, white, 0, 0.02, 0, 0.2));
      g.add(part(G.sphere, black, 0, 0.02, 0.14, 0.1));
      g.add(part(G.sphere, shine, 0.04, 0.07, 0.22, 0.03));
      break;
    case 'shades': {
      const lens = mat('#0a0a14', { rough: 0.05, metal: 0.8 });
      pair((s) => g.add(part(G.box, lens, s * 0.17, 0.02, 0.04, 0.26, 0.14, 0.06)));
      g.add(part(G.box, lens, 0, 0.05, 0.04, 0.12, 0.03, 0.04));
      pair((s) => g.add(part(G.box, mat('#ffffff', { emissive: 1 }), s * 0.12, 0.06, 0.08, 0.06, 0.02, 0.01)));
      break;
    }
    case 'robot':
      g.add(part(G.box, mat('#19f0ff', { emissive: 2.2 }), 0, 0.02, 0.03, 0.5, 0.1, 0.06));
      break;
    case 'happy':
      pair((s) => {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 16, Math.PI), black);
        arc.position.set(s * 0.17, 0, 0.04);
        g.add(arc);
      });
      break;
    default: {
      const big = type === 'anime' ? 1.3 : 1;
      pair((s) => {
        g.add(part(G.sphere, white, s * 0.17, 0, 0, 0.13 * big, 0.14 * big, 0.1));
        let pupil: THREE.Mesh;
        if (type === 'heart') pupil = part(G.sphere, mat('#ff2b6b', { emissive: 0.8 }), s * 0.17, 0, 0.08, 0.075, 0.065, 0.04);
        else if (type === 'dizzy') pupil = part(G.torus, black, s * 0.17, 0, 0.09, 0.05, 0.05, 0.05);
        else pupil = part(G.sphere, type === 'anime' ? mat('#2b1a7a', { rough: 0.2 }) : black, s * 0.17, -0.01, 0.075, 0.07 * big, 0.08 * big, 0.04);
        pupil.userData.pupil = true;
        g.add(pupil);
        g.add(part(G.sphere, shine, s * 0.17 + 0.03, 0.04, 0.11, 0.025 * big));
        if (type === 'anime') g.add(part(G.sphere, shine, s * 0.17 - 0.03, -0.04, 0.11, 0.015));
        if (type === 'sleepy') {
          const lid = part(G.sphere, mat(bodyColor, { rough: 0.3 }), s * 0.17, 0.035, 0.01, 0.14, 0.1, 0.11);
          g.add(lid);
        }
        if (type === 'angry') {
          const brow = part(G.box, black, s * 0.17, 0.15, 0.08, 0.16, 0.035, 0.03);
          brow.rotation.z = s * -0.45;
          g.add(brow);
        }
      });
    }
  }
  return g;
}

function buildHat(id: string): { obj: THREE.Object3D; spin?: THREE.Object3D } {
  const g = new THREE.Group();
  let spin: THREE.Object3D | undefined;
  const add = (m: THREE.Mesh, rx = 0, rz = 0) => {
    m.rotation.x = rx;
    m.rotation.z = rz;
    g.add(m);
    return m;
  };
  switch (id) {
    case 'party':
      add(part(G.cone, mat('#ff2bd6', { emissive: 0.3 }), 0, 0.22, 0, 0.2, 0.45, 0.2), 0, 0.15);
      add(part(G.sphere, mat('#ffd23f', { emissive: 0.6 }), -0.07, 0.46, 0, 0.07));
      break;
    case 'propeller': {
      add(part(G.sphere, mat('#3b8bff'), 0, 0, 0, 0.3, 0.16, 0.3));
      add(part(G.cyl, mat('#ffd23f'), 0, 0.16, 0, 0.02, 0.12, 0.02));
      const p = new THREE.Group();
      p.position.y = 0.23;
      p.add(part(G.box, mat('#ff3b6b'), 0, 0, 0, 0.55, 0.02, 0.09));
      p.add(part(G.box, mat('#b6ff3b'), 0, 0, 0, 0.09, 0.02, 0.55));
      g.add(p);
      spin = p;
      break;
    }
    case 'antenna':
      [-1, 1].forEach((s) => {
        add(part(G.cyl, mat('#c0c0ff', { metal: 0.6 }), s * 0.12, 0.18, 0, 0.015, 0.36, 0.015), 0, s * -0.3);
        add(part(G.sphere, mat('#b6ff3b', { emissive: 2 }), s * 0.22, 0.36, 0, 0.06));
      });
      break;
    case 'cone':
      add(part(G.cone, mat('#ff8a00'), 0, 0.25, 0, 0.24, 0.5, 0.24));
      add(part(G.cyl, mat('#ffffff'), 0, 0.2, 0, 0.17, 0.07, 0.17));
      add(part(G.box, mat('#ff8a00'), 0, 0.01, 0, 0.5, 0.03, 0.5));
      break;
    case 'bucket':
      add(part(G.cyl, mat('#9aa0b8', { metal: 0.8, rough: 0.3 }), 0, 0.12, 0, 0.3, 0.3, 0.3));
      break;
    case 'flower':
      add(part(G.cyl, mat('#3bff8a'), 0, 0.12, 0, 0.015, 0.24, 0.015));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(part(G.sphere, mat('#ff6fb5'), Math.cos(a) * 0.08, 0.28, Math.sin(a) * 0.08, 0.06, 0.03, 0.06));
      }
      add(part(G.sphere, mat('#ffd23f', { emissive: 0.5 }), 0, 0.29, 0, 0.05));
      break;
    case 'catears':
      [-1, 1].forEach((s) => {
        add(part(G.cone, mat('#ff6fb5'), s * 0.2, 0.07, 0, 0.1, 0.22, 0.06), 0, s * -0.25);
        add(part(G.cone, mat('#ffffff'), s * 0.2, 0.06, 0.02, 0.05, 0.14, 0.03), 0, s * -0.25);
      });
      break;
    case 'cowboy':
      add(part(G.cyl, mat('#8b5a2b'), 0, 0.02, 0, 0.5, 0.03, 0.5));
      add(part(G.cyl, mat('#8b5a2b'), 0, 0.15, 0, 0.24, 0.26, 0.24));
      add(part(G.cyl, mat('#3a2410'), 0, 0.06, 0, 0.25, 0.05, 0.25));
      break;
    case 'tophat':
      add(part(G.cyl, mat('#15102a'), 0, 0.02, 0, 0.36, 0.03, 0.36));
      add(part(G.cyl, mat('#15102a'), 0, 0.23, 0, 0.22, 0.42, 0.22));
      add(part(G.cyl, mat('#ff2b6b', { emissive: 0.4 }), 0, 0.08, 0, 0.225, 0.06, 0.225));
      break;
    case 'chef':
      add(part(G.cyl, mat('#ffffff'), 0, 0.08, 0, 0.24, 0.16, 0.24));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(part(G.sphere, mat('#ffffff', { rough: 0.9 }), Math.cos(a) * 0.12, 0.25, Math.sin(a) * 0.12, 0.16));
      }
      add(part(G.sphere, mat('#ffffff', { rough: 0.9 }), 0, 0.3, 0, 0.18));
      break;
    case 'headphones':
      add(part(G.torus, mat('#15102a'), 0, -0.05, 0, 0.5, 0.5, 0.6));
      [-1, 1].forEach((s) => add(part(G.cyl, mat('#ff2bd6', { emissive: 0.5 }), s * 0.5, -0.28, 0, 0.13, 0.08, 0.13), 0, Math.PI / 2));
      break;
    case 'pirate':
      add(part(G.cone, mat('#15102a'), 0, 0.12, 0, 0.46, 0.26, 0.3));
      add(part(G.sphere, mat('#ffffff'), 0, 0.14, 0.2, 0.06));
      break;
    case 'horns':
      [-1, 1].forEach((s) => add(part(G.cone, mat('#ff3b30', { emissive: 0.3 }), s * 0.22, 0.05, 0, 0.07, 0.26, 0.07), 0, s * -0.6));
      break;
    case 'banana': {
      const b = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 10, 20, Math.PI * 0.9), mat('#ffe14a'));
      b.position.y = 0.05;
      b.rotation.z = 0.2;
      g.add(b);
      break;
    }
    case 'duck':
      add(part(G.sphere, mat('#ffe14a'), 0, 0.1, 0, 0.2, 0.15, 0.24));
      add(part(G.sphere, mat('#ffe14a'), 0, 0.28, 0.1, 0.12));
      add(part(G.cone, mat('#ff8a00'), 0, 0.27, 0.24, 0.05, 0.1, 0.05), Math.PI / 2);
      add(part(G.sphere, mat('#15102a'), 0.06, 0.32, 0.19, 0.02));
      add(part(G.sphere, mat('#15102a'), -0.06, 0.32, 0.19, 0.02));
      break;
    case 'viking':
      add(part(G.sphere, mat('#9aa0b8', { metal: 0.85, rough: 0.3 }), 0, -0.02, 0, 0.36, 0.24, 0.36));
      [-1, 1].forEach((s) => add(part(G.cone, mat('#fff4dc'), s * 0.36, 0.12, 0, 0.07, 0.3, 0.07), 0, s * -0.9));
      break;
    case 'helmet': {
      const glass = new THREE.MeshPhysicalMaterial({ color: '#bfefff', transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0, clearcoat: 1 });
      const d = part(G.sphere, glass, 0, -0.45, 0, 0.72);
      g.add(d);
      add(part(G.torus, mat('#e0e0f0', { metal: 0.7 }), 0, -0.95, 0, 0.62, 0.62, 0.3), Math.PI / 2);
      break;
    }
    case 'mohawk':
      for (let i = 0; i < 6; i++) add(part(G.cone, mat(['#ff2bd6', '#19f0ff', '#b6ff3b'][i % 3], { emissive: 0.4 }), 0, 0.1, -0.22 + i * 0.09, 0.05, 0.28, 0.05));
      break;
    case 'pizza': {
      const shape = new THREE.Shape();
      shape.moveTo(-0.25, 0);
      shape.lineTo(0.25, 0);
      shape.lineTo(0, 0.45);
      shape.closePath();
      const pz = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }), mat('#ffc24a'));
      pz.rotation.x = -Math.PI / 2;
      pz.position.set(0, 0.02, 0.22);
      g.add(pz);
      for (const [x, z] of [[-0.08, 0.1], [0.07, 0.05], [0, -0.1]]) add(part(G.cyl, mat('#d0302a'), x, 0.08, z, 0.05, 0.02, 0.05));
      break;
    }
    case 'wizard':
      add(part(G.cyl, mat('#5a1a9a'), 0, 0.02, 0, 0.42, 0.03, 0.42));
      add(part(G.cone, mat('#5a1a9a'), 0, 0.32, 0, 0.26, 0.62, 0.26), -0.15);
      add(part(G.sphere, mat('#ffd23f', { emissive: 1.5 }), 0, 0.4, 0.14, 0.04));
      add(part(G.sphere, mat('#ffd23f', { emissive: 1.5 }), 0.08, 0.2, 0.2, 0.03));
      break;
    case 'halo': {
      const h = part(G.torus, mat('#ffd23f', { emissive: 2.5 }), 0, 0.3, 0, 0.26, 0.26, 0.26);
      h.rotation.x = Math.PI / 2;
      g.add(h);
      spin = h;
      break;
    }
    case 'ufo': {
      const u = new THREE.Group();
      u.position.y = 0.35;
      u.add(part(G.sphere, mat('#c0c0ff', { metal: 0.8, rough: 0.2 }), 0, 0, 0, 0.36, 0.08, 0.36));
      u.add(part(G.sphere, new THREE.MeshPhysicalMaterial({ color: '#19f0ff', transparent: true, opacity: 0.6, emissive: '#19f0ff', emissiveIntensity: 0.6 }), 0, 0.06, 0, 0.15, 0.13, 0.15));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        u.add(part(G.sphere, mat(i % 2 ? '#ff2bd6' : '#b6ff3b', { emissive: 2 }), Math.cos(a) * 0.3, -0.02, Math.sin(a) * 0.3, 0.035));
      }
      g.add(u);
      spin = u;
      break;
    }
    case 'crown': {
      const gold = mat('#ffd23f', { metal: 0.9, rough: 0.25, emissive: 0.25 });
      add(part(G.cyl, gold, 0, 0.08, 0, 0.24, 0.16, 0.24));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(part(G.cone, gold, Math.cos(a) * 0.21, 0.22, Math.sin(a) * 0.21, 0.05, 0.14, 0.05));
        add(part(G.sphere, mat(i % 2 ? '#ff2b6b' : '#19f0ff', { emissive: 1.2 }), Math.cos(a) * 0.245, 0.08, Math.sin(a) * 0.245, 0.03));
      }
      break;
    }
  }
  return { obj: g, spin };
}

export interface AvatarState {
  speed: number;
  vy: number;
  grounded: boolean;
  stun: boolean;
  dash: boolean;
  frozen: boolean;
  dt: number;
}

export class Avatar {
  root = new THREE.Group();
  pivot = new THREE.Group();
  body: THREE.Mesh;
  bodyMat: THREE.MeshPhysicalMaterial;
  face = new THREE.Group();
  hatAnchor = new THREE.Group();
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  mouth: THREE.Mesh;
  shadow: THREE.Mesh;
  private eyes: THREE.Group | null = null;
  private hat: THREE.Object3D | null = null;
  private hatSpin?: THREE.Object3D;
  private stars: THREE.Group;
  private extra = new THREE.Group();
  look: Look = { ...DEFAULT_LOOK };
  private sq = 0;
  private sqV = 0;
  private phase = 0;
  private emote = '';
  private emoteT = 0;
  private punchT = 0;
  private spinY = 0;
  private ghost = false;
  private opacity = 1;
  bigHead = false;
  glow = 0;
  time = Math.random() * 10;

  constructor(look: Look) {
    this.bodyMat = new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.2, sheen: 0.15, emissiveIntensity: 0.06, envMapIntensity: 0.7 });
    this.body = new THREE.Mesh(G.body, this.bodyMat);
    this.body.position.y = 0.6;
    this.body.scale.set(1, 1.2, 1);
    this.body.castShadow = true;
    this.pivot.position.y = -0.5;
    this.pivot.add(this.body);
    this.face.position.set(0, 0.8, 0.43);
    this.pivot.add(this.face);
    this.mouth = part(G.sphere, mat('#2a0b1e', { rough: 0.4 }), 0, -0.16, 0.035, 0.07, 0.03, 0.03);
    this.face.add(this.mouth);
    this.armL = part(G.sphere, this.bodyMat, -0.5, 0.45, 0.05, 0.13, 0.16, 0.13);
    this.armR = part(G.sphere, this.bodyMat, 0.5, 0.45, 0.05, 0.13, 0.16, 0.13);
    this.pivot.add(this.armL, this.armR);
    this.hatAnchor.position.y = 1.16;
    this.pivot.add(this.hatAnchor);
    this.stars = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const s = part(G.sphere, mat('#ffd23f', { emissive: 2 }), Math.cos((i / 4) * 6.28) * 0.4, 0, Math.sin((i / 4) * 6.28) * 0.4, 0.06);
      this.stars.add(s);
    }
    this.stars.position.y = 1.45;
    this.stars.visible = false;
    this.pivot.add(this.stars, this.extra);
    this.root.add(this.pivot);
    this.shadow = new THREE.Mesh(G.shadow, new THREE.MeshBasicMaterial({ map: getShadowTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
    this.setLook(look);
  }

  setLook(look: Look): void {
    const prev = this.look;
    this.look = { ...look };
    this.bodyMat.map = skinTexture(look.color, look.pattern);
    this.bodyMat.color.set('#ffffff');
    this.bodyMat.emissive.set(look.color);
    this.bodyMat.sheenColor = new THREE.Color(look.color).lerp(new THREE.Color('#ffffff'), 0.5);
    this.bodyMat.needsUpdate = true;
    if (!this.eyes || prev.eyes !== look.eyes || prev.color !== look.color) {
      if (this.eyes) this.face.remove(this.eyes);
      this.eyes = buildEyes(look.eyes, look.color);
      this.face.add(this.eyes);
    }
    if (!this.hat || prev.hat !== look.hat) this.setHat(look.hat);
  }

  setHat(id: string): void {
    if (this.hat) this.hatAnchor.remove(this.hat);
    const { obj, spin } = buildHat(id);
    this.hat = obj;
    this.hatSpin = spin;
    this.hatAnchor.add(obj);
  }

  jump(): void {
    this.sqV -= 4.5;
  }
  land(impact: number): void {
    this.sqV += clamp(impact * 0.35, 1, 7);
  }
  punch(): void {
    this.punchT = 0.22;
  }
  playEmote(e: string): void {
    this.emote = e;
    this.emoteT = 0;
  }
  get emoting(): boolean {
    return !!this.emote;
  }

  setGhost(on: boolean): void {
    if (this.ghost === on) return;
    this.ghost = on;
    this.applyOpacity();
  }
  setOpacity(a: number): void {
    if (Math.abs(a - this.opacity) < 0.01) return;
    this.opacity = a;
    this.applyOpacity();
  }
  private applyOpacity(): void {
    const a = this.ghost ? 0.32 * this.opacity : this.opacity;
    const transparent = a < 0.99;
    this.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || o === this.shadow) return;
      if (m.userData.shared) {
        if (transparent) {
          const own = (o as THREE.Mesh).userData.own || m.clone();
          (o as THREE.Mesh).userData.own = own;
          own.userData.shared = false;
          own.transparent = true;
          own.opacity = a;
          own.depthWrite = a > 0.5;
          (o as THREE.Mesh).material = own;
        }
      } else {
        m.transparent = transparent;
        m.opacity = a;
        m.depthWrite = a > 0.5;
      }
    });
    this.shadow.visible = !this.ghost && this.opacity > 0.3;
  }

  update(st: AvatarState): void {
    const dt = st.dt;
    this.time += dt;
    const t = this.time;
    // squash & stretch spring
    let target = 0;
    if (!st.grounded) target = -clamp(Math.abs(st.vy) / 28, 0, 0.28);
    this.sqV += (-(this.sq - target) * 140 - this.sqV * 14) * dt;
    this.sq = clamp(this.sq + this.sqV * dt, -0.45, 0.6);
    let sx = 1 + this.sq * 0.32, sy = 1 - this.sq * 0.42;
    let lean = 0, roll = 0, bob = 0, flipX = 0;
    const moving = st.speed > 0.8 && st.grounded;
    if (moving) {
      this.phase += dt * (6 + st.speed * 1.1);
      bob = Math.abs(Math.sin(this.phase)) * 0.08;
      roll = Math.sin(this.phase) * 0.12;
      lean = clamp(st.speed / 8, 0, 1) * 0.18;
    } else {
      sy *= 1 + Math.sin(t * 2.4) * 0.018;
      sx *= 1 - Math.sin(t * 2.4) * 0.012;
    }
    if (st.dash) lean = 0.55;
    let armLr = 0, armRr = 0, armRx = 0, armLz = 0.2, armRz = -0.2, armLy = 0.45, armRy = 0.45, armLf = 0.05, armRf = 0.05;
    if (moving) {
      armLf = 0.05 + Math.sin(this.phase) * 0.14;
      armRf = 0.05 - Math.sin(this.phase) * 0.14;
    }
    if (!st.grounded) {
      armLy = armRy = 0.62;
      armLz = 0.9;
      armRz = -0.9;
    }
    // punch
    if (this.punchT > 0) {
      this.punchT -= dt;
      const k = Math.sin((1 - this.punchT / 0.22) * Math.PI);
      armRf = 0.05 + k * 0.45;
      armRy = 0.55;
      lean += k * 0.25;
    }
    // emotes
    if (this.emote) {
      this.emoteT += dt;
      const e = this.emoteT;
      switch (this.emote) {
        case 'wave':
          armRy = 1.0;
          armRz = -1.4 + Math.sin(e * 14) * 0.5;
          break;
        case 'dance':
          roll = Math.sin(e * 10) * 0.3;
          bob = Math.abs(Math.sin(e * 10)) * 0.2;
          armLy = 0.7 + Math.sin(e * 10) * 0.3;
          armRy = 0.7 - Math.sin(e * 10) * 0.3;
          this.spinY = Math.sin(e * 5) * 0.6;
          break;
        case 'laugh':
          sy *= 1 + Math.sin(e * 30) * 0.05;
          lean = -0.2;
          break;
        case 'cry':
          lean = 0.3;
          sy *= 0.92;
          break;
        case 'flip':
          if (e < 0.8) {
            flipX = -(e / 0.8) * Math.PI * 2;
            bob = Math.sin((e / 0.8) * Math.PI) * 1.2;
          }
          break;
        case 'spin':
          this.spinY += dt * 16;
          break;
        case 'sit':
          sy *= 0.62;
          sx *= 1.22;
          armLy = armRy = 0.2;
          break;
        case 'heart':
          roll = Math.sin(e * 4) * 0.15;
          armLr = armRr = 1;
          break;
        case 'angry':
          roll = Math.sin(e * 45) * 0.06;
          this.bodyMat.emissiveIntensity = 0.3 + Math.sin(e * 12) * 0.2;
          break;
        case 'clap':
          armLz = 1.3;
          armRz = -1.3;
          armLf = armRf = 0.35;
          armLy = armRy = 0.62;
          armLr = Math.abs(Math.sin(e * 16)) * 0.3;
          armRr = armLr;
          break;
        case 'sleep':
          roll = 0.35;
          sy *= 1 + Math.sin(e * 2) * 0.04;
          break;
      }
      if (e > 2.6 || (st.speed > 1.5 && this.emote !== 'dance')) {
        this.emote = '';
        this.spinY = 0;
        this.bodyMat.emissiveIntensity = 0.06 + this.glow;
      }
    }
    if (st.stun) this.spinY += dt * 12;
    else if (!this.emote) this.spinY *= Math.exp(-10 * dt);
    this.stars.visible = st.stun;
    if (st.stun) this.stars.rotation.y += dt * 6;

    const head = this.bigHead ? 1.65 : 1;
    this.pivot.scale.set(sx, sy, sx);
    this.pivot.position.y = -0.5 + bob;
    this.pivot.rotation.set(lean + flipX, this.spinY, roll);
    this.face.scale.setScalar(head);
    this.face.position.set(0, this.bigHead ? 0.9 : 0.8, this.bigHead ? 0.5 : 0.43);
    this.body.scale.set(this.bigHead ? 1.25 : 1, this.bigHead ? 1.3 : 1.2, this.bigHead ? 1.25 : 1);
    this.hatAnchor.scale.setScalar(head);
    this.hatAnchor.position.y = this.bigHead ? 1.35 : 1.16;
    this.armL.position.set(-0.5 - armLr * 0.05, armLy, armLf);
    this.armR.position.set(0.5 + armRr * 0.05, armRy, armRf);
    this.armL.rotation.z = armLz;
    this.armR.rotation.z = armRz;
    this.armR.rotation.x = armRx;
    this.mouth.scale.set(0.07, this.emote === 'laugh' ? 0.07 : this.emote === 'cry' ? 0.02 : 0.03, 0.03);
    if (this.hatSpin) this.hatSpin.rotation.y += dt * (this.look.hat === 'propeller' ? 18 : 2);
    if (this.eyes && Math.sin(t * 0.9) > 0.995) this.eyes.scale.y = 0.15;
    else if (this.eyes) this.eyes.scale.y += (1 - this.eyes.scale.y) * Math.min(1, dt * 20);
    this.bodyMat.emissiveIntensity = this.emote === 'angry' ? this.bodyMat.emissiveIntensity : 0.06 + this.glow;
  }

  /** Place blob shadow at ground height gy (world). */
  updateShadow(gy: number, scale: number): void {
    const h = this.root.position.y - 0.5 * scale - gy;
    if (!Number.isFinite(gy) || h > 25) {
      this.shadow.visible = false;
      return;
    }
    this.shadow.visible = !this.ghost && this.opacity > 0.3;
    const s = scale * (1.25 - clamp(h / 12, 0, 0.7));
    this.shadow.position.set(this.root.position.x, gy + 0.03, this.root.position.z);
    this.shadow.scale.set(s, s, s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 1 - clamp(h / 14, 0, 0.8);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.shadow.removeFromParent();
    this.bodyMat.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.root.traverse((o) => {
      const own = (o as THREE.Mesh).userData.own as THREE.Material | undefined;
      own?.dispose();
    });
  }
}
