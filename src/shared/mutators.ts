// Mutators: physics multipliers + visual flags + deterministic environmental forces.

import { type V3, TAU, hash01 } from './math';
import { DEFAULT_PHYS, type PhysParams } from './physics';
import type { Rng } from './rng';

export interface MutatorPhys {
  gravity?: number;
  speed?: number;
  accel?: number;
  jump?: number;
  dashCd?: number;
  scale?: number;
  knockTaken?: number;
  knockDealt?: number;
  traction?: number;
  airJumps?: number;
  invert?: boolean;
  bouncy?: boolean;
}

export interface MutatorDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  phys?: MutatorPhys;
  /** Visual/behaviour flags interpreted by client/server: fog, darkness, disco, bighead, mirror, quake, confetti, invisible, wind, magnet. */
  flags?: string[];
  weight?: number;
  excl?: string[];
}

export const MUTATORS: MutatorDef[] = [
  { id: 'lowgrav', name: 'Лунная Гравитация', icon: '🌙', desc: 'Гравитация слабее, прыжки выше и дольше', phys: { gravity: 0.45, jump: 0.8 }, excl: ['highgrav', 'slowmo'] },
  { id: 'highgrav', name: 'Юпитерианская Тяжесть', icon: '🪐', desc: 'Всё тяжелее и быстрее падает', phys: { gravity: 1.6, jump: 1.2 }, excl: ['lowgrav'] },
  { id: 'speed', name: 'Турбо-Режим', icon: '⚡', desc: 'Скорость ×1,5', phys: { speed: 1.5, accel: 1.4 }, excl: ['slowmo'] },
  { id: 'ice', name: 'Ледяной Пол', icon: '🧊', desc: 'Скользко! Сцепление почти нулевое', phys: { traction: 0.15 } },
  { id: 'giant', name: 'Великаны', icon: '🦖', desc: 'Все огромные и тяжёлые', phys: { scale: 1.6, knockTaken: 0.7 }, excl: ['tiny'] },
  { id: 'tiny', name: 'Малыши', icon: '🐜', desc: 'Все крошечные и шустрые', phys: { scale: 0.6, speed: 1.15 }, excl: ['giant'] },
  { id: 'bighead', name: 'Головастики', icon: '🎈', desc: 'Огромные головы', flags: ['bighead'] },
  { id: 'bouncy', name: 'Попрыгунчики', icon: '🏀', desc: 'Приземление подбрасывает', phys: { bouncy: true } },
  { id: 'superpunch', name: 'Супер-Удар', icon: '🥊', desc: 'Отброс ×2', phys: { knockDealt: 2 } },
  { id: 'dashspam', name: 'Рывок без Тормозов', icon: '🚀', desc: 'Рывок перезаряжается в 4 раза быстрее', phys: { dashCd: 0.25 } },
  { id: 'reverse', name: 'Зеркальное Управление', icon: '🔄', desc: 'Управление инвертировано', phys: { invert: true }, weight: 0.4, excl: ['mirror'] },
  { id: 'fog', name: 'Туманность', icon: '🌫️', desc: 'Густой цветной туман', flags: ['fog'], excl: ['darkness'] },
  { id: 'darkness', name: 'Отключили Свет', icon: '🔦', desc: 'Темнота, светятся только Плюхи', flags: ['darkness'], excl: ['fog'] },
  { id: 'disco', name: 'Дискотека', icon: '🪩', desc: 'Мигающий свет и диско-музыка', flags: ['disco'] },
  { id: 'magnet', name: 'Магнитная Буря', icon: '🧲', desc: 'Периодически всех тянет к центру', flags: ['magnet'] },
  { id: 'wind', name: 'Солнечный Ветер', icon: '🌬️', desc: 'Ветер меняет направление', flags: ['wind'] },
  { id: 'doublejump', name: 'Двойной Прыжок', icon: '🪽', desc: 'Можно прыгнуть в воздухе', phys: { airJumps: 1 } },
  { id: 'mirror', name: 'Зеркальный Мир', icon: '🪞', desc: 'Мир отражён по горизонтали', flags: ['mirror'], weight: 0.5, excl: ['reverse'] },
  { id: 'quake', name: 'Космотрясение', icon: '🌋', desc: 'Тряска и случайные подбросы', flags: ['quake'] },
  { id: 'confetti', name: 'Праздник', icon: '🎉', desc: 'Конфетти и дудки. Просто красиво', flags: ['confetti'] },
  { id: 'invisible', name: 'Невидимки', icon: '👻', desc: 'Игроки периодически исчезают', flags: ['invisible'] },
  { id: 'slowmo', name: 'Слоу-Мо', icon: '🐌', desc: 'Всё медленно и плавно', phys: { speed: 0.65, gravity: 0.5, jump: 0.7, accel: 0.6 }, excl: ['speed', 'lowgrav'] },
];

export const MUTATOR_BY_ID: Record<string, MutatorDef> = Object.fromEntries(MUTATORS.map((m) => [m.id, m]));

export function physFor(mutators: readonly string[], game?: Partial<PhysParams>): PhysParams {
  const P: PhysParams = { ...DEFAULT_PHYS, ...(game || {}) };
  for (const id of mutators) {
    const m = MUTATOR_BY_ID[id]?.phys;
    if (!m) continue;
    if (m.gravity) P.gravity *= m.gravity;
    if (m.jump) P.jumpVel *= m.jump;
    if (m.speed) P.speed *= m.speed;
    if (m.accel) {
      P.accel *= m.accel;
      P.airAccel *= m.accel;
    }
    if (m.dashCd) P.dashCd *= m.dashCd;
    if (m.scale) P.scale *= m.scale;
    if (m.knockTaken) P.knockTaken *= m.knockTaken;
    if (m.knockDealt) P.knockDealt *= m.knockDealt;
    if (m.traction) P.traction *= m.traction;
    if (m.airJumps) P.airJumps += m.airJumps;
    if (m.invert) P.invert = true;
    if (m.bouncy) P.bouncy = true;
  }
  return P;
}

export function mutatorFlags(mutators: readonly string[]): Set<string> {
  const s = new Set<string>();
  for (const id of mutators) for (const f of MUTATOR_BY_ID[id]?.flags || []) s.add(f);
  return s;
}

/** Environmental acceleration from mutators at arena time t (deterministic → same on every machine). */
export function mutatorForce(flags: Set<string>, t: number, pos: V3, center: V3, seed: number, out: V3): V3 {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  if (t < 0) return out;
  if (flags.has('wind')) {
    const seg = Math.floor(t / 5);
    const f = (t / 5) - seg;
    const a0 = hash01(seed + seg * 7919) * TAU;
    const a1 = hash01(seed + (seg + 1) * 7919) * TAU;
    const w = f < 0.8 ? 0 : (f - 0.8) / 0.2;
    const ax = Math.sin(a0) * (1 - w) + Math.sin(a1) * w;
    const az = Math.cos(a0) * (1 - w) + Math.cos(a1) * w;
    out.x += ax * 9;
    out.z += az * 9;
  }
  if (flags.has('magnet')) {
    const ph = t % 6;
    if (ph > 4.6) {
      const dx = center.x - pos.x, dz = center.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1) {
        out.x += (dx / d) * 16;
        out.z += (dz / d) * 16;
      }
    }
  }
  if (flags.has('quake')) {
    const seg = Math.floor(t / 3.7);
    const ph = t - seg * 3.7;
    if (ph < 0.18 && hash01(seed + seg * 31) > 0.35) {
      const a = hash01(seed + seg * 131) * TAU;
      out.y += 60;
      out.x += Math.sin(a) * 20;
      out.z += Math.cos(a) * 20;
    }
  }
  return out;
}

/** Roll mutators for a round. chance ∈ [0,1]; 15% of rolls add a second mutator. */
export function rollMutators(rng: Rng, chance: number): string[] {
  if (!rng.chance(chance)) return [];
  const out: string[] = [];
  const count = rng.chance(0.15) ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const pool = MUTATORS.filter((m) => !out.includes(m.id) && !out.some((o) => MUTATOR_BY_ID[o].excl?.includes(m.id) || m.excl?.includes(o)));
    if (!pool.length) break;
    out.push(rng.weighted(pool, (m) => m.weight ?? 1).id);
  }
  return out;
}
