// Achievement catalogue + unlock checks against the local profile (images: /assets/img/achievements/<id>.webp).

import type { Profile } from './profile';

export interface AchDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** Progress 0..1 */
  progress(p: Profile): number;
  reward: number;
}

const st = (p: Profile, k: string) => p.stats[k] || 0;
const ratio = (v: number, n: number) => Math.min(1, v / n);

export const ACHIEVEMENTS: AchDef[] = [
  { id: 'first_round', name: 'Первый выход в эфир', desc: 'Сыграть 1 раунд', icon: '🎬', reward: 20, progress: (p) => ratio(st(p, 'rounds'), 1) },
  { id: 'first_win', name: 'Звезда эфира', desc: 'Выиграть раунд', icon: '⭐', reward: 30, progress: (p) => ratio(st(p, 'wins'), 1) },
  { id: 'wins_10', name: 'Любимец публики', desc: '10 побед в раундах', icon: '💫', reward: 80, progress: (p) => ratio(st(p, 'wins'), 10) },
  { id: 'wins_50', name: 'Икона Балагана', desc: '50 побед в раундах', icon: '🌟', reward: 300, progress: (p) => ratio(st(p, 'wins'), 50) },
  { id: 'rounds_50', name: 'Ветеран шоу', desc: 'Сыграть 50 раундов', icon: '🎖️', reward: 100, progress: (p) => ratio(st(p, 'rounds'), 50) },
  { id: 'rounds_200', name: 'Живу на станции', desc: 'Сыграть 200 раундов', icon: '🛰️', reward: 400, progress: (p) => ratio(st(p, 'rounds'), 200) },
  { id: 'champion', name: 'Коронованный', desc: 'Стать чемпионом эпизода', icon: '👑', reward: 100, progress: (p) => ratio(st(p, 'champion'), 1) },
  { id: 'champion_5', name: 'Династия', desc: 'Стать чемпионом 5 раз', icon: '🏰', reward: 400, progress: (p) => ratio(st(p, 'champion'), 5) },
  { id: 'pusher_10', name: 'Мастер толчка', desc: 'Столкнуть 10 соперников', icon: '🥊', reward: 50, progress: (p) => ratio(st(p, 'pushoffs'), 10) },
  { id: 'pusher_100', name: 'Сумоист галактики', desc: 'Столкнуть 100 соперников', icon: '🥋', reward: 300, progress: (p) => ratio(st(p, 'pushoffs'), 100) },
  { id: 'race_first', name: 'Реактивный', desc: 'Победить в «Неоновом Забеге»', icon: '🏁', reward: 50, progress: (p) => ratio(st(p, 'win_race'), 1) },
  { id: 'hexfall_win', name: 'Последний на плитке', desc: 'Победить в «Проваливайся!»', icon: '⬡', reward: 50, progress: (p) => ratio(st(p, 'win_hexfall'), 1) },
  { id: 'bomb_survivor', name: 'Сапёр', desc: 'Победить в «Квантовой Бомбе»', icon: '💣', reward: 50, progress: (p) => ratio(st(p, 'win_bomb'), 1) },
  { id: 'koth_king', name: 'Царь горы', desc: 'Победить в «Царе Горы»', icon: '👑', reward: 50, progress: (p) => ratio(st(p, 'win_koth'), 1) },
  { id: 'paint_1000', name: 'Маляр галактики', desc: 'Победить в «Покрась Планету» 3 раза', icon: '🎨', reward: 80, progress: (p) => ratio(st(p, 'win_paint'), 3) },
  { id: 'stars_50', name: 'Ловец звёзд', desc: 'Победить в «Звездопаде»', icon: '⭐', reward: 50, progress: (p) => ratio(st(p, 'win_stars'), 1) },
  { id: 'zombie_survivor', name: 'Последний человек', desc: 'Победить в «Космо-Зомби»', icon: '🧟', reward: 50, progress: (p) => ratio(st(p, 'win_zombie'), 1) },
  { id: 'zombie_5', name: 'Нулевой пациент', desc: 'Сыграть 5 раундов «Космо-Зомби»', icon: '🦠', reward: 40, progress: (p) => ratio(st(p, 'played_zombie'), 5) },
  { id: 'goal', name: 'Гол!', desc: 'Победить в «Галакти-Бол»', icon: '⚽', reward: 50, progress: (p) => ratio(st(p, 'win_soccer'), 1) },
  { id: 'hat_trick', name: 'Хет-трик', desc: 'Победить в «Галакти-Бол» 3 раза', icon: '🥅', reward: 120, progress: (p) => ratio(st(p, 'win_soccer'), 3) },
  { id: 'blaster_ko', name: 'Снайпер пузырей', desc: 'Победить в «Бластер-Пати»', icon: '🔫', reward: 50, progress: (p) => ratio(st(p, 'win_blaster'), 1) },
  { id: 'simon_perfect', name: 'Послушный Плюх', desc: 'Победить в «Квазар Говорит»', icon: '🗣️', reward: 50, progress: (p) => ratio(st(p, 'win_simon'), 1) },
  { id: 'tower_top', name: 'Выше звёзд', desc: 'Победить в «Лифте в Космос»', icon: '🗼', reward: 50, progress: (p) => ratio(st(p, 'win_tower'), 1) },
  { id: 'meteor_win', name: 'Неуязвимый', desc: 'Победить в «Метеоритном Дожде»', icon: '☄️', reward: 50, progress: (p) => ratio(st(p, 'win_meteor'), 1) },
  { id: 'mutators_15', name: 'Мутант', desc: 'Сыграть с 15 разными мутаторами', icon: '🧬', reward: 150, progress: (p) => ratio(p.mutatorsSeen.length, 15) },
  { id: 'emotes_50', name: 'Душа компании', desc: 'Показать 50 эмоций', icon: '💃', reward: 60, progress: (p) => ratio(st(p, 'emotes'), 50) },
  { id: 'tomato_10', name: 'Помидорный снайпер', desc: 'Попасть помидором 10 раз', icon: '🍅', reward: 60, progress: (p) => ratio(st(p, 'tomatoes'), 10) },
  { id: 'level_10', name: 'Знаменитость', desc: 'Достичь 10-го уровня славы', icon: '📺', reward: 200, progress: (p) => ratio(p.level, 10) },
  { id: 'shopaholic', name: 'Шопоголик', desc: 'Купить 5 предметов', icon: '🛍️', reward: 60, progress: (p) => ratio(st(p, 'purchases'), 5) },
  { id: 'party_4', name: 'Банда в сборе', desc: 'Сыграть с 4+ живыми игроками', icon: '👯', reward: 80, progress: (p) => ratio(st(p, 'party4'), 1) },
];

/** Unlock newly completed achievements; returns their ids (and credits their quark rewards). */
export function checkAchievements(p: Profile): string[] {
  const out: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (p.achievements.includes(a.id)) continue;
    if (a.progress(p) >= 1) {
      p.achievements.push(a.id);
      p.quarks += a.reward;
      out.push(a.id);
    }
  }
  return out;
}
