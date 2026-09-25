// «Цветовой Хаос» — client: instanced candy tiles (colour flips, pulses, drops), colour beacon, rim lights, banner.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLOR_DEFS, COLOR_STAGE, COLORS_GRID } from '../../shared/games/colors';
import { Banner, addGlowAttr, canvasTex, instancedGlowMaterial, softGlow } from './race_kit';
import type { ClientGameFactory } from './types';

const FLIP = 0.34;
const DARK = new THREE.Color(0x1a1236);

export const colors: ClientGameFactory = (ctx) => {
  const tiles = ctx.arena.byTag('tile');
  const N = tiles.length;
  const { n, tile, half } = COLORS_GRID;
  const textures: THREE.Texture[] = [];

  // ---------------------------------------------------------------- tiles
  const tileTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    const gr = g.createRadialGradient(128, 110, 20, 128, 128, 190);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(150,150,170,1)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 10;
    g.beginPath();
    g.roundRect(22, 22, 212, 212, 30);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(92, 78, 52, 22, -0.5, 0, Math.PI * 2);
    g.fill();
  });
  textures.push(tileTex);
  const geo = new RoundedBoxGeometry(half * 2, 1.0, half * 2, 3, 0.16);
  const glow = addGlowAttr(geo, N, 0.4);
  const mat = instancedGlowMaterial({ map: tileTex, roughness: 0.25, metalness: 0.05 });
  const inst = new THREE.InstancedMesh(geo, mat, N);
  inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  inst.receiveShadow = true;
  inst.frustumCulled = false;
  ctx.root.add(inst);

  const shown = new Int8Array(N).fill(-1);
  const want = new Int8Array(N).fill(-1);
  const flipAt = new Float32Array(N).fill(-1);
  const dropT = new Float32Array(N);
  const popT = new Float32Array(N).fill(1);
  const prevEn = tiles.map((c) => c.enabled);
  const waveDelay = tiles.map((c) => Math.hypot(c.pos.x, c.pos.z) * 0.018);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const xAxis = new THREE.Vector3(1, 0, 0);

  // ---------------------------------------------------------------- rim, beacon, lights, void
  const R = (n * tile) / 2 + 0.35;
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const rim = new THREE.Group();
  for (let s = 0; s < 4; s++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(R * 2 + 0.3, 0.16, 0.16), rimMat);
    const a = (s * Math.PI) / 2;
    bar.position.set(Math.sin(a) * R, -0.2, Math.cos(a) * R);
    bar.rotation.y = a;
    rim.add(bar);
  }
  ctx.root.add(rim);

  const beacon = new THREE.Group();
  beacon.position.set(0, 12, 0);
  const orbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.2, metalness: 0.1, flatShading: true });
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), orbMat);
  beacon.add(orb);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(7);
  beacon.add(halo);
  const SEG = 30;
  const segGeo = new THREE.BoxGeometry(0.55, 0.22, 0.22);
  const segMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const segs = new THREE.InstancedMesh(segGeo, segMat, SEG);
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    m4.compose(new THREE.Vector3(Math.sin(a) * 3.1, 0, Math.cos(a) * 3.1), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + Math.PI / 2), new THREE.Vector3(1, 1, 1));
    segs.setMatrixAt(i, m4);
    segs.setColorAt(i, col.set(0x444466));
  }
  beacon.add(segs);
  ctx.root.add(beacon);

  const wash = new THREE.PointLight(0xffffff, 0, 46, 1.4);
  wash.position.set(0, 9, 0);
  ctx.root.add(wash);

  const voidTex = canvasTex(256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,60,210,0.55)');
    gr.addColorStop(0.45, 'rgba(120,40,255,0.25)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  });
  textures.push(voidTex);
  const voidDisc = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshBasicMaterial({ map: voidTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  voidDisc.rotation.x = -Math.PI / 2;
  voidDisc.position.y = -16;
  ctx.root.add(voidDisc);

  const banner = new Banner();
  let clock = 0;
  let lastTick = -1;
  let lastKey = '';

  const cdef = (i: number) => COLOR_DEFS[i] as (typeof COLOR_DEFS)[number] | undefined;

  function syncGrid(g: Record<string, any>): void {
    const s = g.g;
    if (typeof s !== 'string' || s.length !== N || s === lastKey) return;
    lastKey = s;
    for (let k = 0; k < N; k++) {
      const ci = s.charCodeAt(k) - 48;
      if (ci === want[k]) continue;
      want[k] = ci;
      flipAt[k] = shown[k] < 0 ? clock : clock + waveDelay[k];
    }
  }

  function tilesOfColor(ci: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let k = 0; k < N; k++) if (want[k] === ci) out.push(new THREE.Vector3(tiles[k].pos.x, 0.05, tiles[k].pos.z));
    return out;
  }

  return {
    state(g) {
      syncGrid(g);
    },
    event(e) {
      if (e.e === 'call') {
        const d = cdef(e.c);
        if (d) for (const p of tilesOfColor(e.c)) ctx.fx.ring(p, 2.4, 0.6, d.hex);
      } else if (e.e === 'drop') {
        const d = cdef(e.c);
        for (let k = 0; k < N; k += 3) if (want[k] !== e.c) ctx.fx.dust({ x: tiles[k].pos.x, y: -0.2, z: tiles[k].pos.z }, 6);
        if (d) for (const p of tilesOfColor(e.c)) ctx.fx.sparkle({ x: p.x, y: 0.6, z: p.z }, d.hex, 10);
      } else if (e.e === 'remix') {
        for (let k = 0; k < N; k += 2) ctx.fx.sparkle({ x: tiles[k].pos.x, y: 0.4, z: tiles[k].pos.z }, '#ffd23f', 5);
        ctx.audio.sfx('whoosh', { vol: 0.7 });
      } else if (e.e === 'shuffle') {
        ctx.audio.sfx('swoosh', { vol: 0.5 });
      }
    },
    update(dt, t) {
      clock += dt;
      const g = ctx.state();
      syncGrid(g);
      const playing = ctx.show().phase === 'play';
      const st: number = g.st ?? -1;
      const target: number = g.c ?? -1;
      const td = cdef(target);
      const t1: number = g.t1 ?? 0;
      const t0: number = g.t0 ?? 0;
      const left = Math.max(0, t1 - t);
      const prog = st === COLOR_STAGE.search && t1 > t0 ? Math.min(1, (t - t0) / (t1 - t0)) : 0;
      const panic = st === COLOR_STAGE.search && left < 0.9;

      for (let k = 0; k < N; k++) {
        const c = tiles[k];
        let rot = 0;
        if (flipAt[k] >= 0 && clock >= flipAt[k]) {
          const f = (clock - flipAt[k]) / FLIP;
          if (f >= 1) {
            flipAt[k] = -1;
            shown[k] = want[k];
          } else {
            rot = f * Math.PI;
            if (f >= 0.5) shown[k] = want[k];
          }
        }
        const en = c.enabled;
        if (en !== prevEn[k]) {
          prevEn[k] = en;
          if (!en) dropT[k] = 1e-4;
          else {
            dropT[k] = 0;
            popT[k] = 0;
          }
        }
        let y = c.pos.y, s = 1, jx = 0, jz = 0;
        if (!en) {
          dropT[k] += dt;
          const f = dropT[k];
          y -= f * f * 14;
          s = f > 1.1 ? 0 : Math.max(0.02, 1 - f * 0.55);
          rot += f * (k % 2 ? 2.2 : -2.2);
        } else if (popT[k] < 1) {
          popT[k] = Math.min(1, popT[k] + dt / 0.38);
          const f = popT[k];
          s = 0.35 + 0.65 * (1 + 2.2 * Math.pow(f - 1, 3) + 1.2 * Math.pow(f - 1, 2));
        }
        const ci = shown[k];
        const d = ci >= 0 ? cdef(ci) : undefined;
        if (d) col.setHex(d.c);
        else col.setHSL(((c.pos.x + c.pos.z) * 0.02 + clock * 0.25) % 1, 0.9, 0.55);
        let gl = 0.42;
        if (st === COLOR_STAGE.search && target >= 0) {
          if (ci === target) gl = 0.9 + 0.55 * Math.sin(clock * 9 + k);
          else {
            gl = 0.32 * (1 - prog) + 0.04;
            col.lerp(DARK, prog * 0.55);
            if (panic) {
              gl *= Math.sin(clock * 38 + k) > 0 ? 1.6 : 0.3;
              jx = Math.sin(clock * 61 + k * 1.7) * 0.06;
              jz = Math.cos(clock * 57 + k * 2.3) * 0.06;
            }
          }
        } else if (st === COLOR_STAGE.drop && ci === target) gl = 1.25 + 0.3 * Math.sin(clock * 6);
        else if (!playing) gl = 0.5;
        inst.setColorAt(k, col);
        glow.setX(k, gl);
        pos.set(c.pos.x + jx, y, c.pos.z + jz);
        q.setFromAxisAngle(xAxis, rot);
        scl.setScalar(s);
        m4.compose(pos, q, scl);
        inst.setMatrixAt(k, m4);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      glow.needsUpdate = true;

      // Beacon, rim and light follow the called colour.
      const live = playing && td && (st === COLOR_STAGE.search || st === COLOR_STAGE.drop);
      const bc = live ? td!.c : 0xffffff;
      rimMat.color.setHex(bc).multiplyScalar(live ? 2.4 : 0.9 + 0.3 * Math.sin(clock * 3));
      orbMat.color.setHex(bc);
      orbMat.emissive.setHex(bc);
      orbMat.emissiveIntensity = live ? 1.6 + 0.5 * Math.sin(clock * 8) : 0.35;
      (halo.material as THREE.SpriteMaterial).color.setHex(bc);
      (halo.material as THREE.SpriteMaterial).opacity = live ? 0.75 : 0.25;
      orb.rotation.y += dt * (live ? 2.2 : 0.6);
      orb.rotation.x += dt * 0.4;
      beacon.position.y = 12 + Math.sin(clock * 1.4) * 0.4;
      const litN = st === COLOR_STAGE.search ? Math.ceil((1 - prog) * SEG) : st === COLOR_STAGE.drop ? SEG : 0;
      for (let i = 0; i < SEG; i++) segs.setColorAt(i, i < litN ? col.setHex(bc).multiplyScalar(2.2) : col.setHex(0x2a2446));
      if (segs.instanceColor) segs.instanceColor.needsUpdate = true;
      segs.rotation.y += dt * 0.5;
      wash.color.setHex(bc);
      wash.intensity = live ? 26 + 10 * Math.sin(clock * 8) : 6;

      if (st === COLOR_STAGE.search && playing) {
        const sec = Math.ceil(left);
        if (sec !== lastTick && sec <= 3 && sec >= 1) ctx.audio.sfx('tick', { vol: 0.8, rate: 1 + (3 - sec) * 0.12 });
        lastTick = sec;
      } else lastTick = -1;

      if (!playing) banner.set(null);
      else if (st === COLOR_STAGE.show) banner.set('ЗАПОМИНАЙ ЦВЕТА…', { color: '#ffffff', sub: 'Сейчас Квазар назовёт цвет' });
      else if (st === COLOR_STAGE.search && td) banner.set(td.name, { color: td.hex, swatch: td.hex, sub: `Встань на ${td.name.toLowerCase()} плитку!`, frac: 1 - prog });
      else if (st === COLOR_STAGE.drop && td) banner.set('ДЕРЖИСЬ!', { color: td.hex, swatch: td.hex, sub: 'Остальные плитки провалились' });
      else banner.set(null);
    },
    hudLines() {
      const g = ctx.state();
      const parts = ctx.show().participants;
      const alive = [...ctx.players.values()].filter((p) => parts.includes(p.id) && !p.ghost).length;
      const lines = [`Раунд цвета: ${(g.n ?? 0) + 1}`, `На арене: ${alive}`];
      const td = cdef(g.c ?? -1);
      if (td && g.st === COLOR_STAGE.search) lines.push(`Цвет: ${td.name} · ${Math.max(0, (g.t1 ?? 0) - ctx.t()).toFixed(1)} с`);
      return lines;
    },
    dispose() {
      banner.dispose();
      for (const tx of textures) tx.dispose();
    },
  };
};
