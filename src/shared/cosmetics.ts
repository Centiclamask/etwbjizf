// Cosmetics catalogue. META agent extends names/prices/visuals; ids are stable.

import type { Rng } from './rng';

export interface Look {
  color: string;
  pattern: string;
  eyes: string;
  hat: string;
  trail: string;
  title: string;
}

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export interface CosItem {
  id: string;
  name: string;
  rarity: Rarity;
  /** Price in quarks; 0 = free. */
  price: number;
  /** Special unlock (e.g. 'champion', 'level:10'). */
  unlock?: string;
}

export const RARITY_PRICE: Record<Rarity, number> = { common: 50, rare: 150, epic: 400, legendary: 1000 };
export const RARITY_NAME: Record<Rarity, string> = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', legendary: 'Легендарный' };

export const PLAYER_COLORS = [
  '#FF3B6B', '#FF8A00', '#FFD23F', '#B6FF3B', '#3BFF8A', '#19F0FF', '#3B8BFF', '#8A5BFF',
  '#FF2BD6', '#FFFFFF', '#FF6FB5', '#00C2A8', '#C0C0FF', '#FFB36B', '#7A7A9A', '#2B2B40',
];

const item = (id: string, name: string, rarity: Rarity, unlock?: string): CosItem => ({
  id,
  name,
  rarity,
  price: id === 'none' || id === 'normal' || id === 'solid' ? 0 : RARITY_PRICE[rarity],
  unlock,
});

export const HATS: CosItem[] = [
  item('none', 'Без шапки', 'common'),
  item('party', 'Праздничный колпак', 'common'),
  item('propeller', 'Кепка-пропеллер', 'common'),
  item('antenna', 'Антенны', 'common'),
  item('cone', 'Дорожный конус', 'common'),
  item('bucket', 'Ведро', 'common'),
  item('flower', 'Цветочек', 'common'),
  item('catears', 'Кошачьи ушки', 'rare'),
  item('cowboy', 'Ковбойская шляпа', 'rare'),
  item('tophat', 'Цилиндр', 'rare'),
  item('chef', 'Колпак шеф-повара', 'rare'),
  item('headphones', 'Наушники', 'rare'),
  item('pirate', 'Пиратская треуголка', 'rare'),
  item('horns', 'Рожки', 'rare'),
  item('banana', 'Банан', 'rare'),
  item('duck', 'Уточка', 'epic'),
  item('viking', 'Шлем викинга', 'epic'),
  item('helmet', 'Шлем астронавта', 'epic'),
  item('mohawk', 'Ирокез', 'epic'),
  item('pizza', 'Кусок пиццы', 'epic'),
  item('wizard', 'Колпак волшебника', 'epic'),
  item('halo', 'Нимб', 'legendary'),
  item('ufo', 'Летающая тарелка', 'legendary'),
  item('crown', 'Корона Балагана', 'legendary', 'champion'),
];

export const EYES: CosItem[] = [
  item('normal', 'Обычные', 'common'),
  item('happy', 'Счастливые', 'common'),
  item('sleepy', 'Сонные', 'common'),
  item('angry', 'Злые', 'rare'),
  item('anime', 'Аниме', 'rare'),
  item('shades', 'Тёмные очки', 'rare'),
  item('dizzy', 'Головокружение', 'epic'),
  item('heart', 'Влюблённые', 'epic'),
  item('cyclops', 'Циклоп', 'epic'),
  item('robot', 'Робо-визор', 'legendary'),
];

export const PATTERNS: CosItem[] = [
  item('solid', 'Однотонный', 'common'),
  item('stripes', 'Полоски', 'common'),
  item('dots', 'Горошек', 'common'),
  item('checker', 'Шахматы', 'rare'),
  item('stars', 'Звёзды', 'rare'),
  item('hearts', 'Сердечки', 'rare'),
  item('zebra', 'Зебра', 'epic'),
  item('camo', 'Камуфляж', 'epic'),
  item('lightning', 'Молнии', 'epic'),
  item('galaxy', 'Галактика', 'legendary'),
];

export const TRAILS: CosItem[] = [
  item('none', 'Без шлейфа', 'common'),
  item('sparkle', 'Искры', 'common'),
  item('bubbles', 'Пузыри', 'rare'),
  item('notes', 'Ноты', 'rare'),
  item('hearts', 'Сердечки', 'rare'),
  item('smoke', 'Дымок', 'rare'),
  item('pixels', 'Пиксели', 'epic'),
  item('fire', 'Огонь', 'epic'),
  item('rainbow', 'Радуга', 'legendary'),
];

export const TITLES: CosItem[] = [
  item('rookie', 'Новичок Балагана', 'common'),
  item('hooligan', 'Космический Хулиган', 'common'),
  item('trampoline', 'Король Батутов', 'rare'),
  item('pusher', 'Мастер Толчка', 'rare'),
  item('bomber', 'Бомбист', 'rare'),
  item('unsinkable', 'Непотопляемый', 'rare'),
  item('zombie', 'Зомби-Апокалипсис', 'epic'),
  item('painter', 'Художник Галактики', 'epic'),
  item('stars', 'Ловец Звёзд', 'epic'),
  item('ghost', 'Призрак Оперы', 'epic'),
  item('samurai', 'Желейный Самурай', 'epic'),
  item('rebel', 'Гравитационный Бунтарь', 'epic'),
  item('favorite', 'Любимчик Квазара', 'legendary'),
  item('legend', 'Легенда Шоу', 'legendary'),
  item('champion', 'Чемпион Балагана', 'legendary', 'champion'),
];

export const COSMETIC_SLOTS = { hat: HATS, eyes: EYES, pattern: PATTERNS, trail: TRAILS, title: TITLES } as const;
export type CosSlot = keyof typeof COSMETIC_SLOTS;

export const DEFAULT_LOOK: Look = { color: '#19F0FF', pattern: 'solid', eyes: 'normal', hat: 'none', trail: 'none', title: 'rookie' };

export function titleName(id: string): string {
  return TITLES.find((t) => t.id === id)?.name || '';
}

export function randomLook(rng: Rng): Look {
  const nonLegend = (l: CosItem[]) => l.filter((i) => !i.unlock);
  return {
    color: rng.pick(PLAYER_COLORS),
    pattern: rng.chance(0.5) ? 'solid' : rng.pick(nonLegend(PATTERNS)).id,
    eyes: rng.pick(nonLegend(EYES)).id,
    hat: rng.chance(0.25) ? 'none' : rng.pick(nonLegend(HATS)).id,
    trail: rng.chance(0.5) ? 'none' : rng.pick(nonLegend(TRAILS)).id,
    title: 'rookie',
  };
}

const validId = (list: CosItem[], id: unknown, def: string) => (typeof id === 'string' && list.some((i) => i.id === id) ? id : def);

export function sanitizeLook(x: unknown): Look {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const color = typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : DEFAULT_LOOK.color;
  return {
    color,
    pattern: validId(PATTERNS, o.pattern, 'solid'),
    eyes: validId(EYES, o.eyes, 'normal'),
    hat: validId(HATS, o.hat, 'none'),
    trail: validId(TRAILS, o.trail, 'none'),
    title: validId(TITLES, o.title, 'rookie'),
  };
}
