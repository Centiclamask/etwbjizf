// DOM overlay for name tags, chat bubbles, emote stickers, icons and floating texts projected from 3D.

import * as THREE from 'three';
import { h } from '../ui/dom';

export interface TagData {
  name: string;
  title?: string;
  bot?: boolean;
  me?: boolean;
  ghost?: boolean;
  team?: number;
  icon?: string;
  lives?: number;
}

interface Tag {
  el: HTMLDivElement;
  nm: HTMLDivElement;
  ttl: HTMLDivElement;
  icon: HTMLDivElement;
  lives: HTMLDivElement;
  bubble: HTMLDivElement | null;
  bubbleUntil: number;
  sticker: HTMLElement | null;
  stickerUntil: number;
  key: string;
}

const _v = new THREE.Vector3();

export class Labels {
  private tags = new Map<string, Tag>();
  private floats: { el: HTMLElement; pos: THREE.Vector3; until: number }[] = [];
  private hints = new Map<string, { el: HTMLElement; pos: THREE.Vector3 }>();
  mirror = false;

  constructor(private root: HTMLElement) {}

  private make(id: string): Tag {
    const nm = h('div', { class: 'nm' });
    const ttl = h('div', { class: 'ttl' });
    const icon = h('div', { class: 'icon' });
    const lives = h('div', { class: 'lives' });
    const el = h('div', { class: 'tag' }, icon, lives, nm, ttl) as HTMLDivElement;
    this.root.appendChild(el);
    const t: Tag = { el, nm, ttl, icon, lives, bubble: null, bubbleUntil: 0, sticker: null, stickerUntil: 0, key: '' };
    this.tags.set(id, t);
    return t;
  }

  set(id: string, d: TagData): void {
    const t = this.tags.get(id) || this.make(id);
    const key = `${d.name}|${d.title}|${d.bot}|${d.me}|${d.ghost}|${d.team}|${d.icon}|${d.lives}`;
    if (key === t.key) return;
    t.key = key;
    t.nm.textContent = d.name;
    t.ttl.textContent = d.title || '';
    t.ttl.style.display = d.title ? '' : 'none';
    t.icon.textContent = d.icon || '';
    t.icon.style.display = d.icon ? '' : 'none';
    t.lives.textContent = d.lives && d.lives > 0 ? '❤️'.repeat(Math.min(d.lives, 5)) : '';
    t.lives.style.display = d.lives ? '' : 'none';
    t.el.className = `tag${d.bot ? ' bot' : ''}${d.me ? ' me' : ''}${d.ghost ? ' ghost' : ''}${d.team !== undefined && d.team >= 0 ? ` team${d.team}` : ''}`;
  }

  remove(id: string): void {
    const t = this.tags.get(id);
    if (t) {
      t.el.remove();
      this.tags.delete(id);
    }
  }

  bubble(id: string, text: string, ms = 5000): void {
    const t = this.tags.get(id);
    if (!t) return;
    t.bubble?.remove();
    t.bubble = h('div', { class: 'bubble' }, text) as HTMLDivElement;
    t.el.insertBefore(t.bubble, t.el.firstChild);
    t.bubbleUntil = performance.now() + ms;
  }

  sticker(id: string, url: string | undefined, emoji: string, ms = 2200): void {
    const t = this.tags.get(id);
    if (!t) return;
    t.sticker?.remove();
    t.sticker = url ? h('img', { class: 'sticker', src: url, alt: emoji }) : h('div', { class: 'sticker-emoji' }, emoji);
    t.el.insertBefore(t.sticker, t.el.firstChild);
    t.stickerUntil = performance.now() + ms;
  }

  floatText(text: string, pos: { x: number; y: number; z: number }, color?: string): void {
    const el = h('div', { class: 'float-pts', style: color ? { color } : undefined }, text);
    this.root.appendChild(el);
    this.floats.push({ el, pos: new THREE.Vector3(pos.x, pos.y, pos.z), until: performance.now() + 1100 });
  }

  hint(key: string, text: string | null, pos?: { x: number; y: number; z: number }): void {
    const cur = this.hints.get(key);
    if (!text || !pos) {
      if (cur) {
        cur.el.remove();
        this.hints.delete(key);
      }
      return;
    }
    if (cur) {
      if (cur.el.textContent !== text) cur.el.textContent = text;
      cur.pos.set(pos.x, pos.y, pos.z);
      return;
    }
    const el = h('div', { class: 'zone-hint' }, text);
    this.root.appendChild(el);
    this.hints.set(key, { el, pos: new THREE.Vector3(pos.x, pos.y, pos.z) });
  }

  private place(el: HTMLElement, p: THREE.Vector3, cam: THREE.Camera, w: number, hgt: number, maxDist = 70): boolean {
    _v.copy(p).project(cam);
    const dist = cam.position.distanceTo(p);
    if (_v.z > 1 || _v.z < -1 || dist > maxDist) {
      el.style.display = 'none';
      return false;
    }
    let x = (_v.x * 0.5 + 0.5) * w;
    if (this.mirror) x = w - x;
    const y = (-_v.y * 0.5 + 0.5) * hgt;
    el.style.display = '';
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    return true;
  }

  update(cam: THREE.Camera, positions: Map<string, THREE.Vector3 | null>): void {
    const w = window.innerWidth, hgt = window.innerHeight, now = performance.now();
    for (const [id, t] of this.tags) {
      const p = positions.get(id);
      if (!p) {
        t.el.style.display = 'none';
        continue;
      }
      this.place(t.el, p, cam, w, hgt);
      if (t.bubble && now > t.bubbleUntil) {
        t.bubble.remove();
        t.bubble = null;
      }
      if (t.sticker && now > t.stickerUntil) {
        t.sticker.remove();
        t.sticker = null;
      }
    }
    this.floats = this.floats.filter((f) => {
      if (now > f.until) {
        f.el.remove();
        return false;
      }
      this.place(f.el, f.pos, cam, w, hgt, 120);
      return true;
    });
    for (const hnt of this.hints.values()) this.place(hnt.el, hnt.pos, cam, w, hgt, 40);
  }

  clear(): void {
    for (const hnt of this.hints.values()) hnt.el.remove();
    this.hints.clear();
    for (const f of this.floats) f.el.remove();
    this.floats = [];
  }
}
