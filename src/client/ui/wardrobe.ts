// Wardrobe & shop: colours, patterns, eyes, hats, trails, titles. Buying with quarks, equipping, live preview.

import { COSMETIC_SLOTS, type CosSlot, PLAYER_COLORS, RARITY_NAME } from '../../shared/cosmetics';
import type { App } from '../app';
import { owns, saveProfile } from '../meta/profile';
import { clear, h } from './dom';
import { openModal } from './modal';

const TABS: { id: CosSlot | 'color'; name: string }[] = [
  { id: 'color', name: '🎨 Цвет' },
  { id: 'pattern', name: '🦓 Узор' },
  { id: 'eyes', name: '👀 Глаза' },
  { id: 'hat', name: '🎩 Шапки' },
  { id: 'trail', name: '✨ Шлейф' },
  { id: 'title', name: '🏷️ Титул' },
];

export const COS_ICONS: Record<string, string> = {
  none: '∅', party: '🥳', propeller: '🚁', antenna: '📡', cone: '🚧', bucket: '🪣', flower: '🌸', catears: '🐱', cowboy: '🤠', tophat: '🎩', chef: '👨‍🍳', headphones: '🎧', pirate: '🏴‍☠️', horns: '😈', banana: '🍌', duck: '🦆', viking: '⚔️', helmet: '👨‍🚀', mohawk: '🦔', pizza: '🍕', wizard: '🧙', halo: '😇', ufo: '🛸', crown: '👑',
  normal: '👀', happy: '😊', sleepy: '😪', angry: '😠', anime: '🥺', shades: '😎', dizzy: '😵', heart: '😍', cyclops: '👁️', robot: '🤖',
  solid: '⬤', stripes: '〰️', dots: '⚪', checker: '♟️', stars: '⭐', hearts: '💕', zebra: '🦓', camo: '🪖', lightning: '⚡', galaxy: '🌌',
  sparkle: '✨', bubbles: '🫧', notes: '🎵', smoke: '💨', pixels: '👾', fire: '🔥', rainbow: '🌈',
};

export function openWardrobe(app: App): void {
  let tab: CosSlot | 'color' = 'color';
  app.setWardrobeCam(true);
  const m = openModal('👕 Гардероб', { side: 'right', onClose: () => app.setWardrobeCam(false) });
  const tabs = h('div', { class: 'tabs' });
  const wallet = h('div', { class: 'quarks title', style: { marginBottom: '10px' } });
  const grid = h('div');
  m.body.append(wallet, tabs, grid);
  const equip = (slot: CosSlot | 'color', id: string) => {
    const p = app.profile;
    p.look = { ...p.look, [slot]: id };
    saveProfile(p);
    app.audio.sfx('ui_click');
    app.onLookChanged();
    render();
  };
  const buy = (slot: CosSlot, id: string) => {
    const p = app.profile;
    const it = COSMETIC_SLOTS[slot].find((i) => i.id === id);
    if (!it || it.unlock === 'champion') return app.audio.sfx('error');
    if (p.quarks < it.price) {
      app.audio.sfx('error');
      app.toast(`Не хватает кварков: нужно ◆ ${it.price}`);
      return;
    }
    p.quarks -= it.price;
    p.owned.push(`${slot}:${id}`);
    p.stats.purchases = (p.stats.purchases || 0) + 1;
    app.audio.sfx('buy');
    app.toast(`Куплено: ${it.name}!`);
    app.checkAchievements();
    equip(slot, id);
  };
  const render = () => {
    const p = app.profile;
    wallet.textContent = `◆ ${p.quarks} кварков`;
    clear(tabs);
    for (const t of TABS)
      tabs.appendChild(
        h('button', {
          class: `tab${t.id === tab ? ' active' : ''}`,
          onclick: () => {
            tab = t.id;
            app.audio.sfx('ui_click');
            render();
          },
        }, t.name),
      );
    clear(grid);
    if (tab === 'color') {
      grid.appendChild(h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '10px' } }, ...PLAYER_COLORS.map((c) => h('div', { class: `color-swatch${p.look.color === c ? ' sel' : ''}`, style: { background: c }, onclick: () => equip('color', c) }))));
      const custom = h('input', { type: 'color', value: p.look.color, style: { marginTop: '14px', width: '100%', height: '44px', border: '0', background: 'transparent' } }) as HTMLInputElement;
      custom.addEventListener('change', () => equip('color', custom.value.toUpperCase()));
      grid.append(h('div', { class: 'muted', style: { marginTop: '14px' } }, 'Свой цвет:'), custom);
      return;
    }
    const slot = tab;
    const items = COSMETIC_SLOTS[slot];
    const cur = p.look[slot];
    grid.appendChild(
      h('div', { class: 'item-grid' }, ...items.map((it) => {
        const own = owns(p, slot, it.id);
        const locked = it.unlock === 'champion' && !own;
        return h(
          'div',
          { class: `item${cur === it.id ? ' sel' : ''}${own ? '' : ' locked'}`, onclick: () => (own ? equip(slot, it.id) : buy(slot, it.id)) },
          h('div', { style: { fontSize: '30px' } }, slot === 'title' ? '🏷️' : COS_ICONS[it.id] || '❔'),
          h('div', null, it.name),
          h('div', { class: `rar-${it.rarity}`, style: { fontSize: '11px' } }, RARITY_NAME[it.rarity]),
          h('div', { class: 'price' }, cur === it.id ? '✔ надето' : own ? 'надеть' : locked ? '🔒 чемпионам' : `◆ ${it.price}`),
        );
      })),
    );
  };
  render();
}
