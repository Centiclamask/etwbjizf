// Small visual toolkit shared by the PLATFORM client modules (race, hexfall, colors, tower).

import * as THREE from 'three';

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface SignOpts {
  color?: string;
  sub?: string;
  /** Width in metres (height follows the canvas aspect). */
  width?: number;
  checker?: boolean;
  bg?: string;
  /** Face the camera. */
  billboard?: boolean;
}

/** Neon text sign (glowing letters on a dark glass panel). */
export function makeSign(text: string, o: SignOpts = {}): THREE.Mesh {
  const color = o.color || '#19f0ff';
  const W = 1024, H = o.sub ? 300 : 220;
  const tex = canvasTex(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    const r = 40;
    g.beginPath();
    g.roundRect(8, 8, W - 16, H - 16, r);
    g.fillStyle = o.bg || 'rgba(12,6,34,0.82)';
    g.fill();
    if (o.checker) {
      g.save();
      g.clip();
      const s = 34;
      for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) if (((x + y) / s) % 2 === 0) {
        g.fillStyle = 'rgba(255,255,255,0.10)';
        g.fillRect(x, y, s, s);
      }
      g.restore();
    }
    g.lineWidth = 10;
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 30;
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let fs = 150;
    g.font = `${fs}px "Russo One", "Rubik", sans-serif`;
    while (g.measureText(text).width > W - 90 && fs > 40) {
      fs -= 8;
      g.font = `${fs}px "Russo One", "Rubik", sans-serif`;
    }
    g.fillStyle = '#ffffff';
    g.shadowBlur = 36;
    g.fillText(text, W / 2, o.sub ? H * 0.4 : H / 2 + 6);
    if (o.sub) {
      g.font = '64px "Rubik", sans-serif';
      g.shadowBlur = 16;
      g.fillStyle = color;
      g.fillText(o.sub, W / 2, H * 0.78);
    }
  });
  const w = o.width ?? 6;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  mat.color.setScalar(1.35);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * H) / W), mat);
  m.renderOrder = 2;
  if (o.billboard) m.onBeforeRender = (_r, _s, cam) => m.quaternion.copy(cam.quaternion);
  return m;
}

/** Additive glow material for neon strips (blooms). */
export function neonMat(color: THREE.ColorRepresentation, k = 2.2): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false });
}

let glowTex: THREE.Texture | null = null;
/** Soft radial sprite texture. */
export function softGlow(): THREE.Texture {
  if (glowTex) return glowTex;
  glowTex = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
  return glowTex;
}

/**
 * MeshStandardMaterial for InstancedMesh with a per-instance glow: emissive = instanceColor × aGlow.
 * The geometry must carry an InstancedBufferAttribute 'aGlow' (itemSize 1).
 */
export function instancedGlowMaterial(p: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.08, ...p });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\ntotalEmissiveRadiance += vColor.rgb * vGlow;\n#endif');
  };
  m.customProgramCacheKey = () => 'kb-inst-glow';
  return m;
}

export function addGlowAttr(geo: THREE.BufferGeometry, count: number, init = 0): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(init), 1);
  a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aGlow', a);
  return a;
}

/** Top-centre HUD banner (DOM), removed on dispose. */
export class Banner {
  el: HTMLDivElement;
  private label: HTMLDivElement;
  private sub: HTMLDivElement;
  private bar: HTMLDivElement;
  private fill: HTMLDivElement;
  private swatch: HTMLDivElement;
  private key = '';

  constructor(top = 132) {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;top:${top}px;left:50%;transform:translateX(-50%);z-index:6;pointer-events:none;display:none;` +
      'min-width:260px;padding:10px 22px 12px;border-radius:18px;background:rgba(20,10,50,.78);backdrop-filter:blur(6px);' +
      'border:2px solid #19f0ff;box-shadow:0 0 22px rgba(25,240,255,.35);text-align:center;font-family:"Russo One",sans-serif;color:#fff;';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;';
    this.swatch = document.createElement('div');
    this.swatch.style.cssText = 'width:30px;height:30px;border-radius:9px;display:none;border:2px solid rgba(255,255,255,.8);';
    this.label = document.createElement('div');
    this.label.style.cssText = 'font-size:28px;letter-spacing:1px;text-shadow:0 0 14px currentColor, 0 3px 0 rgba(0,0,0,.45);white-space:nowrap;';
    row.append(this.swatch, this.label);
    this.sub = document.createElement('div');
    this.sub.style.cssText = 'font-family:"Rubik",sans-serif;font-weight:600;font-size:14px;opacity:.85;margin-top:2px;';
    this.bar = document.createElement('div');
    this.bar.style.cssText = 'height:8px;border-radius:5px;background:rgba(255,255,255,.14);margin-top:8px;overflow:hidden;display:none;';
    this.fill = document.createElement('div');
    this.fill.style.cssText = 'height:100%;width:100%;border-radius:5px;background:#19f0ff;';
    this.bar.append(this.fill);
    el.append(row, this.sub, this.bar);
    document.body.appendChild(el);
    this.el = el;
  }

  /** frac: 0..1 remaining time (undefined hides the bar). */
  set(text: string | null, o: { color?: string; sub?: string; frac?: number; swatch?: string } = {}): void {
    if (!text) {
      if (this.key !== '') {
        this.el.style.display = 'none';
        this.key = '';
      }
      return;
    }
    const color = o.color || '#19f0ff';
    const key = `${text}|${color}|${o.sub || ''}|${o.swatch || ''}`;
    if (key !== this.key) {
      this.key = key;
      this.el.style.display = '';
      this.label.textContent = text;
      this.label.style.color = color;
      this.sub.textContent = o.sub || '';
      this.sub.style.display = o.sub ? '' : 'none';
      this.el.style.borderColor = color;
      this.el.style.boxShadow = `0 0 24px ${color}66`;
      this.fill.style.background = color;
      this.swatch.style.display = o.swatch ? '' : 'none';
      if (o.swatch) {
        this.swatch.style.background = o.swatch;
        this.swatch.style.boxShadow = `0 0 16px ${o.swatch}`;
      }
    }
    if (o.frac === undefined) this.bar.style.display = 'none';
    else {
      this.bar.style.display = '';
      this.fill.style.width = `${Math.max(0, Math.min(1, o.frac)) * 100}%`;
    }
  }

  dispose(): void {
    this.el.remove();
  }
}

/** Dispose everything under an object (geometries, materials, textures). */
export function disposeDeep(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats) {
      for (const v of Object.values(mt)) if (v instanceof THREE.Texture) v.dispose();
      mt.dispose();
    }
  });
}
