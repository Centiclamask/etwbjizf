// Splash (intro video), main menu, «Как играть», video player modal.

import { XP_FOR_LEVEL } from '../../shared/constants';
import { GAMES, PLAYABLE } from '../../shared/games';
import { MUTATORS } from '../../shared/mutators';
import type { App } from '../app';
import { saveProfile } from '../meta/profile';
import { bgImage, clear, gradFor, h } from './dom';
import { openModal } from './modal';

const TIPS = [
  'Толчок в спину сильнее, если перед ним сделать рывок. Шутка. Но попробуй.',
  'Выбыл? Стань призраком и кидай космо-помидоры в выживших!',
  'Хост может добавить ботов, если друзья опаздывают.',
  'Мутаторы складываются: «Лёд» + «Турбо» = праздник для всех, кроме тебя.',
  'Жми 1–0, чтобы показать эмоцию. Сальто — лучший ответ на поражение.',
  'Z, X, C, V — саундборд. Эйрхорн никогда не бывает лишним.',
  'Кварки ◆ тратятся в гардеробе на шапки, глаза, узоры и шлейфы.',
  'Звёзды над головой — это оглушение. Подожди секунду.',
  'Чемпион эпизода получает корону — сними её с него в следующем!',
  'Пушка на жёлтом лифте в хабе отправляет в полёт через всю станцию.',
];

export function showSplash(app: App, onStart: () => void): void {
  const ui = document.getElementById('ui')!;
  const intro = app.assets.intro();
  const logo = app.assets.ui('logo');
  const vid = intro ? (h('video', { src: intro, autoplay: true, muted: true, loop: true, playsInline: true }) as HTMLVideoElement) : null;
  if (vid) vid.muted = true;
  const root = h(
    'div',
    { class: 'splash' },
    vid || h('div', { class: 'splash-bg' }),
    h('div', { class: 'shade' }),
    h('div', { style: { position: 'relative', textAlign: 'center' } }, logo ? h('img', { class: 'logo-img', src: logo, alt: 'КОСМОБАЛАГАН' }) : h('div', { class: 'logo-text' }, 'КОСМО', h('br'), 'БАЛАГАН'), h('div', { class: 'title', style: { color: 'var(--cyan)', letterSpacing: '4px', marginTop: '10px', textShadow: '0 0 14px rgba(25,240,255,.7)' } }, logo ? 'ОНЛАЙН-ШОУ ДЛЯ ДРУЗЕЙ · 14 МИНИ-ИГР' : 'ГАЛАКТИЧЕСКОЕ ШОУ ХАОСА')),
    h('div', { class: 'press' }, 'НАЖМИТЕ, ЧТОБЫ НАЧАТЬ'),
  );
  vid?.play().catch(() => {});
  const go = () => {
    root.removeEventListener('click', go);
    window.removeEventListener('keydown', go);
    app.audio.unlock();
    app.audio.sfx('ui_open');
    root.style.transition = 'opacity .5s';
    root.style.opacity = '0';
    setTimeout(() => root.remove(), 520);
    onStart();
  };
  root.addEventListener('click', go);
  window.addEventListener('keydown', go);
  ui.appendChild(root);
}

export class MainMenu {
  root: HTMLElement;
  private tipBox = h('div', { class: 'tip panel cyan' });
  private tipTimer = 0;

  constructor(private app: App) {
    this.root = h('div', { class: 'menu' });
  }

  show(): void {
    const app = this.app;
    const p = app.profile;
    clear(this.root);
    const urlRoom = app.params.get('room');
    const logo = app.assets.ui('logo');
    const name = h('input', { class: 'field', maxLength: 16, placeholder: 'Твоё имя', value: p.name }) as HTMLInputElement;
    name.addEventListener('input', () => {
      p.name = name.value.trim().slice(0, 16);
      saveProfile(p);
    });
    const code = h('input', { class: 'field', maxLength: 8, placeholder: 'КОД', value: urlRoom || '', style: { textTransform: 'uppercase', letterSpacing: '4px', fontFamily: 'var(--display)', width: '140px' } }) as HTMLInputElement;
    const play = (room?: string) => {
      if (!name.value.trim()) {
        name.focus();
        name.style.borderColor = 'var(--danger)';
        app.audio.sfx('error');
        return;
      }
      app.audio.sfx('ui_click');
      app.enterGame(room);
    };
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') play(code.value.trim().toUpperCase() || undefined);
    });
    const btn = (text: string, cls: string, on: () => void) => {
      const b = h('button', { class: `btn ${cls}`, onclick: () => on() }, text);
      b.addEventListener('mouseenter', () => app.audio.sfx('ui_hover', { vol: 0.4 }));
      return b;
    };
    const card = h(
      'div',
      { class: 'card panel' },
      h('div', { class: 'title', style: { fontSize: '14px', color: 'var(--muted)' } }, 'ИМЯ В ЭФИРЕ'),
      name,
      urlRoom ? btn(`🚀 Войти в комнату ${urlRoom.toUpperCase()}`, 'big', () => play(urlRoom.toUpperCase())) : btn('🚀 Создать комнату', 'big', () => play()),
      h('div', { class: 'row' }, code, btn('Войти по коду', 'cyan grow', () => play(code.value.trim().toUpperCase() || undefined))),
      h('div', { class: 'grid-btns' }, btn('👕 Гардероб', 'ghost', () => app.openPanel('wardrobe')), btn('🏆 Достижения', 'ghost', () => app.openPanel('achievements')), btn('⚙️ Настройки', 'ghost', () => app.openPanel('settings')), btn('❓ Как играть', 'ghost', () => app.openPanel('help')), btn('🎬 Интро', 'ghost', () => app.openPanel('intro')), btn('📺 Трейлер', 'ghost', () => app.openPanel('trailer'))),
    );
    const left = h('div', { class: 'left' }, h('div', { class: 'logo-wrap' }, logo ? h('img', { class: 'logo-img', src: logo, alt: 'КОСМОБАЛАГАН' }) : h('div', { class: 'logo-text', style: { fontSize: '64px' } }, 'КОСМОБАЛАГАН'), h('div', { class: 'subtitle' }, '14 МИНИ-ИГР · 22 МУТАТОРА · ∞ ЭПИЗОДОВ')), card);
    this.root.append(left, h('div'), this.profileChip(), this.tipBox);
    this.rotateTip();
    clearInterval(this.tipTimer);
    this.tipTimer = window.setInterval(() => this.rotateTip(), 7000);
    document.getElementById('ui')!.appendChild(this.root);
    app.audio.music('menu');
  }

  private profileChip(): HTMLElement {
    const p = this.app.profile;
    const need = XP_FOR_LEVEL(p.level);
    return h('div', { class: 'profile-chip panel' }, h('div', null, `⭐ Ур. ${p.level}`), h('div', { class: 'xpbar' }, h('div', { style: { width: `${Math.round((p.xp / need) * 100)}%` } })), h('div', { class: 'quarks' }, `◆ ${p.quarks}`), h('div', { class: 'muted', style: { fontFamily: 'var(--body)', fontSize: '13px' } }, `🏆 ${p.achievements.length}/30`));
  }

  refreshChip(): void {
    const old = this.root.querySelector('.profile-chip');
    if (old) old.replaceWith(this.profileChip());
  }

  private rotateTip(): void {
    const concepts = this.app.assets.concepts();
    const c = concepts.length ? concepts[Math.floor(Math.random() * concepts.length)] : null;
    clear(this.tipBox);
    if (c) this.tipBox.appendChild(h('div', { style: { height: '150px', borderRadius: '12px', marginBottom: '8px', backgroundImage: `url("${c.url}")`, backgroundSize: 'cover', backgroundPosition: 'center' } }));
    this.tipBox.append(h('div', { class: 'title', style: { color: 'var(--gold)', fontSize: '13px', marginBottom: '4px' } }, c ? c.caption : '💡 СОВЕТ'), h('div', null, TIPS[Math.floor(Math.random() * TIPS.length)]));
  }

  hide(): void {
    clearInterval(this.tipTimer);
    this.root.remove();
  }
}

export function openHelp(app: App): void {
  const m = openModal('❓ Как играть', { wide: true });
  const keys: [string, string][] = [
    ['WASD / стрелки', 'бег'], ['Мышь', 'камера (клик — захват курсора, колесо — зум)'], ['Пробел', 'прыжок'], ['Shift', 'рывок / нырок'], ['ЛКМ / F', 'толчок'], ['R / ПКМ', 'особое действие'], ['E', 'взаимодействие'],
    ['1–0', 'эмоции'], ['Q', 'колесо эмоций'], ['Z X C V', 'саундборд'], ['T / Enter', 'чат'], ['Tab', 'таблица'], ['Esc', 'меню'],
  ];
  m.body.append(
    h('p', { class: 'muted' }, 'Создай комнату, отправь друзьям ссылку «🔗 Позвать» и жми «Начать шоу» на пульте ведущего. Каждый эпизод — 5 раундов мини-игр (последний — финал с двойными очками), потом коронация чемпиона. Выбывшие становятся призраками и кидают помидоры!'),
    h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px', margin: '10px 0 16px' } }, ...keys.map(([k, v]) => h('span', { class: 'badge', style: { fontSize: '13px' } }, h('kbd', null, k), ` ${v}`))),
    h('h3', { class: 'title', style: { fontWeight: 400 } }, '🎮 Мини-игры'),
    h('div', { class: 'help-grid' }, ...PLAYABLE.map((id) => {
      const d = GAMES[id];
      const img = app.assets.cover(id);
      return h('div', { class: 'help-game' }, h('div', { class: 'img', style: { backgroundImage: bgImage(img, gradFor(id)) } }, img ? '' : d.icon), h('div', null, h('div', { class: 'title' }, `${d.icon} ${d.name}${d.ready ? '' : ' (скоро)'}`), h('div', { class: 'muted', style: { fontSize: '13px' } }, d.rules.join(' · '))));
    })),
    h('h3', { class: 'title', style: { fontWeight: 400, marginTop: '18px' } }, '🧬 Мутаторы'),
    h('div', { class: 'help-grid' }, ...MUTATORS.map((mu) => {
      const img = app.assets.mutator(mu.id);
      return h('div', { class: 'help-game' }, h('div', { class: 'img', style: img ? { backgroundImage: `url("${img}")` } : undefined }, img ? '' : mu.icon), h('div', null, h('div', { class: 'title' }, `${mu.icon} ${mu.name}`), h('div', { class: 'muted', style: { fontSize: '13px' } }, mu.desc)));
    })),
  );
}

export function openVideo(app: App, title: string, url: string | undefined): void {
  let v: HTMLVideoElement | null = null;
  const m = openModal(title, { wide: true, onClose: () => v?.pause() });
  m.el.classList.add('video-modal');
  if (!url) {
    m.body.appendChild(h('p', { class: 'muted' }, 'Видео ещё монтируется в студии Балагана. Загляни позже!'));
    return;
  }
  v = h('video', { src: url, controls: true, autoplay: true, playsInline: true }) as HTMLVideoElement;
  v.volume = Math.min(1, app.profile.settings.master);
  m.body.appendChild(v);
  v.play().catch(() => {});
}
