// Local player profile (localStorage): look, XP/level, quarks, owned cosmetics, stats, achievements, settings.

import { XP_FOR_LEVEL } from '../../shared/constants';
import { COSMETIC_SLOTS, type CosSlot, DEFAULT_LOOK, type Look, PLAYER_COLORS, sanitizeLook } from '../../shared/cosmetics';
import type { Quality } from '../engine/renderer';
import { checkAchievements } from './achievements';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  quality: Quality;
  sens: number;
  invertY: boolean;
  fov: number;
  shake: boolean;
  subtitles: boolean;
  fps: boolean;
}

export interface Profile {
  v: 1;
  name: string;
  look: Look;
  xp: number;
  level: number;
  quarks: number;
  owned: string[];
  stats: Record<string, number>;
  achievements: string[];
  mutatorsSeen: string[];
  settings: Settings;
  seenIntro: boolean;
}

const KEY = 'kb_profile_v1';

export const DEFAULT_SETTINGS: Settings = {
  master: 0.8,
  music: 0.5,
  sfx: 0.8,
  voice: 0.9,
  quality: 'medium',
  sens: 1,
  invertY: false,
  fov: 70,
  shake: true,
  subtitles: true,
  fps: false,
};

export function loadProfile(): Profile {
  let raw: Partial<Profile> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    raw = {};
  }
  const look = raw.look ? sanitizeLook(raw.look) : { ...DEFAULT_LOOK, color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)] };
  return {
    v: 1,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 16) : '',
    look,
    xp: Number(raw.xp) || 0,
    level: Math.max(1, Number(raw.level) || 1),
    quarks: Number.isFinite(raw.quarks) ? Number(raw.quarks) : 120,
    owned: Array.isArray(raw.owned) ? raw.owned : [],
    stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
    achievements: Array.isArray(raw.achievements) ? raw.achievements : [],
    mutatorsSeen: Array.isArray(raw.mutatorsSeen) ? raw.mutatorsSeen : [],
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    seenIntro: !!raw.seenIntro,
  };
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled */
  }
}

export function owns(p: Profile, slot: CosSlot, id: string): boolean {
  const item = COSMETIC_SLOTS[slot].find((i) => i.id === id);
  if (!item) return false;
  if (item.unlock === 'champion') return (p.stats.champion || 0) > 0 || p.owned.includes(`${slot}:${id}`);
  return item.price === 0 || p.owned.includes(`${slot}:${id}`);
}

export function xpProgress(p: Profile): { level: number; cur: number; need: number } {
  return { level: p.level, cur: p.xp, need: XP_FOR_LEVEL(p.level) };
}

export interface RewardResult {
  xp: number;
  q: number;
  levelUps: number;
  newAch: string[];
}

/** Apply a server reward event to the profile. */
export function applyReward(p: Profile, r: Record<string, any>): RewardResult {
  const xp = Math.max(0, Math.floor(Number(r.xp) || 0));
  let q = Math.max(0, Math.floor(Number(r.q) || 0));
  const s = p.stats;
  const inc = (k: string, n = 1) => (s[k] = (s[k] || 0) + n);
  if (r.episode) {
    inc('episodes');
    if (r.champion) inc('champion');
    if (r.place <= 3) inc('podiums');
  } else {
    inc('rounds');
    if (r.win) {
      inc('wins');
      inc(`win_${r.game}`);
    }
    inc(`played_${r.game}`);
    for (const [k, v] of Object.entries((r.stats || {}) as Record<string, number>)) if (Number.isFinite(v)) inc(k, v);
    for (const m of (r.mutators || []) as string[]) if (!p.mutatorsSeen.includes(m)) p.mutatorsSeen.push(m);
  }
  if ((r.humans || 0) >= 4) inc('party4');
  p.xp += xp;
  let levelUps = 0;
  while (p.xp >= XP_FOR_LEVEL(p.level)) {
    p.xp -= XP_FOR_LEVEL(p.level);
    p.level++;
    levelUps++;
    q += 20;
  }
  p.quarks += q;
  const newAch = checkAchievements(p);
  saveProfile(p);
  return { xp, q, levelUps, newAch };
}
