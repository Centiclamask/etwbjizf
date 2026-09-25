// In-game HUD: timer, round info, mutators, mini scoreboard, feed, toasts, cooldowns, big announcements,
// host subtitles, chat and host controls.

import { TEAM_COLORS } from '../../shared/constants';
import { GAMES, PLAYABLE } from '../../shared/games';
import { MUTATOR_BY_ID } from '../../shared/mutators';
import type { App } from '../app';
import { clear, fmtTime, h } from './dom';

export class Hud {
  root = h('div', { class: 'hud passthru' });
  private gameLine = h('div', { class: 'row' });
  private timer = h('div', { class: 'hud-timer' });
  private round = h('div', { class: 'hud-round' });
  private muts = h('div', { class: 'mut-chips' });
  private roomChip = h('div', { class: 'room-chip panel interactive' });
  private scoreMini = h('div', { class: 'score-mini panel' });
  private side = h('div', { class: 'side-lines panel' });
  private feedBox = h('div', { class: 'col', style: { gap: '6px', alignItems: 'flex-end' } });
  private toastBox = h('div', { class: 'col', style: { gap: '6px', alignItems: 'flex-end' } });
  private bottom = h('div', { class: 'hud-bottom' });
  private cdDash = this.cd('💨', 'SHIFT');
  private cdPunch = this.cd('🥊', 'ЛКМ');
  private cdSpecial = this.cd('✨', 'R');
  private hint = h('div', { class: 'hint' });
  private bigBox = h('div');
  private subBox: HTMLElement | null = null;
  private subUntil = 0;
  private ghostBanner = h('div', { class: 'ghost-banner hidden' }, '👻 Ты призрак: лети (WASD, Пробел/Shift) и кидай помидоры (ЛКМ)!');
  private fps = h('div', { class: 'fps hidden' });
  private fpsAcc = { n: 0, t: 0 };
  private lastSec = -1;
  private scoreKey = '';
  host: HostPanel;
  chat: Chat;

  constructor(private app: App) {
    const top = h('div', { class: 'hud-top' }, h('div', { class: 'hud-game panel' }, this.gameLine, this.timer), this.round, this.muts);
    const left = h('div', { class: 'hud-left' }, this.roomChip, this.scoreMini, this.side);
    const right = h('div', { class: 'hud-right' }, this.toastBox, this.feedBox);
    this.bottom.append(this.cdDash.el, this.cdPunch.el, this.cdSpecial.el, this.hint);
    this.host = new HostPanel(app);
    this.chat = new Chat(app);
    this.root.append(top, left, right, this.bottom, this.bigBox, this.ghostBanner, this.fps, this.host.root, this.chat.root);
  }

  private cd(icon: string, key: string) {
    const fill = h('div', { class: 'fill' });
    const el = h('div', { class: 'cd' }, fill, h('div', null, icon), h('div', { class: 'k' }, key));
    return { el, fill };
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.root);
  }
  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }

  big(text: string, color?: string, ms = 1400): void {
    clear(this.bigBox);
    const el = h('div', { class: 'big-msg', style: color ? { textShadow: `0 0 30px ${color}, 0 6px 0 rgba(0,0,0,.4)`, color } : undefined }, text);
    this.bigBox.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  toast(text: string, ms = 3500): void {
    const el = h('div', { class: 'toast' }, text);
    this.toastBox.appendChild(el);
    while (this.toastBox.children.length > 4) this.toastBox.firstChild?.remove();
    setTimeout(() => el.remove(), ms);
  }

  feed(text: string): void {
    const el = h('div', { class: 'feed-item' }, text);
    this.feedBox.appendChild(el);
    while (this.feedBox.children.length > 5) this.feedBox.firstChild?.remove();
    setTimeout(() => el.remove(), 6000);
  }

  subtitle(text: string, ms: number): void {
    if (!this.app.profile.settings.subtitles || !text) return;
    this.subBox?.remove();
    const img = this.app.assets.host(['happy', 'excited', 'laughing', 'thinking'][Math.floor(Math.random() * 4)]);
    this.subBox = h('div', { class: 'subtitle-box panel cyan' }, img ? h('img', { src: img, alt: 'Квазар' }) : h('div', { class: 'portrait' }, '📺'), h('div', null, h('div', { class: 'who' }, 'КВАЗАР'), h('div', null, text)));
    this.root.appendChild(this.subBox);
    this.subUntil = performance.now() + ms;
  }

  hitFlash(): void {
    const el = h('div', { class: 'vignette-hit' });
    this.root.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }

  tomatoSplat(): void {
    const el = h('div', { class: 'splat', style: { left: `${15 + Math.random() * 55}%`, top: `${10 + Math.random() * 50}%` } });
    this.root.appendChild(el);
    setTimeout(() => el.remove(), 2300);
  }

  update(dt: number): void {
    const app = this.app;
    const s = app.show;
    if (!s) return;
    const def = GAMES[s.game];
    const now = app.net.now();
    const inRound = s.phase === 'play' || s.phase === 'countdown' || s.phase === 'intro' || s.phase === 'results';
    // top line
    const title = s.phase === 'hub' || s.phase === 'vote' ? (s.phase === 'vote' ? '🗳️ Голосование' : '🛸 Закулисье') : `${def?.icon || ''} ${def?.name || ''}`;
    if (this.gameLine.textContent !== title) this.gameLine.textContent = title;
    const left = s.endsAt ? s.endsAt - now : 0;
    this.timer.textContent = s.endsAt ? fmtTime(left) : '∞';
    this.timer.classList.toggle('warn', s.phase === 'play' && left < 10000);
    const sec = Math.ceil(left / 1000);
    if (s.phase === 'play' && left < 10000 && left > 0 && sec !== this.lastSec) {
      this.lastSec = sec;
      app.audio.sfx('tick', { vol: 0.6 });
    }
    const roundTxt = s.round && s.phase !== 'hub' ? `Раунд ${s.round}/${s.rounds}` : s.episode ? `Эпизод ${s.episode} завершён` : 'Ждём начала шоу';
    const hubTxt = s.phase === 'hub' && s.endsAt ? ` · следующий эпизод через ${fmtTime(left)}` : '';
    const r = `${roundTxt}${s.finale && s.phase !== 'hub' ? ' · ' : ''}${hubTxt}`;
    if (this.round.dataset.v !== r + s.finale) {
      this.round.dataset.v = r + s.finale;
      clear(this.round);
      this.round.append(r);
      if (s.finale && s.phase !== 'hub' && s.phase !== 'podium') this.round.append(h('span', { class: 'badge finale' }, '🔥 ФИНАЛ ×2'));
    }
    const mk = inRound ? s.mutators.join(',') : '';
    if (this.muts.dataset.v !== mk) {
      this.muts.dataset.v = mk;
      clear(this.muts);
      if (inRound) for (const m of s.mutators) {
        const md = MUTATOR_BY_ID[m];
        if (md) this.muts.appendChild(h('div', { class: 'mut-chip', title: md.desc }, `${md.icon} ${md.name}`));
      }
    }
    // room chip
    const rk = `${app.room}|${app.roster.length}`;
    if (this.roomChip.dataset.v !== rk) {
      this.roomChip.dataset.v = rk;
      clear(this.roomChip);
      this.roomChip.append(
        h('span', null, 'Комната'),
        h('span', { class: 'code' }, app.room),
        h('span', { class: 'muted' }, `👥 ${app.roster.filter((p) => !p.bot).length}${app.roster.some((p) => p.bot) ? ` +🤖${app.roster.filter((p) => p.bot).length}` : ''}`),
        h('button', { class: 'btn small ghost', onclick: () => app.copyInvite() }, '🔗 Позвать'),
      );
    }
    this.updateScores();
    // side lines
    const lines = inRound ? app.game?.hudLines?.() : undefined;
    const lk = (lines || []).join('\n');
    if (this.side.dataset.v !== lk) {
      this.side.dataset.v = lk;
      clear(this.side);
      for (const l of lines || []) this.side.appendChild(h('div', null, l));
      this.side.classList.toggle('hidden', !lines || !lines.length);
    }
    // cooldowns
    const ghost = app.local.ghost;
    const cds = app.local.cooldowns();
    const setCd = (c: { el: HTMLElement; fill: HTMLElement }, v: number) => {
      c.fill.style.height = `${Math.round(v * 100)}%`;
      c.el.classList.toggle('ready', v <= 0.001);
    };
    setCd(this.cdDash, ghost ? 0 : cds.dash);
    setCd(this.cdPunch, ghost ? app.local.tomatoCooldown() : cds.punch);
    setCd(this.cdSpecial, cds.special);
    this.cdPunch.el.children[1].textContent = ghost ? '🍅' : '🥊';
    this.cdSpecial.el.classList.toggle('hidden', !def?.controls?.some((c) => c.includes('R') || c.includes('ПКМ')));
    const hint = ghost
      ? 'Призрак: WASD — полёт, Пробел/Shift — вверх/вниз, ЛКМ — помидор'
      : s.phase === 'hub'
        ? 'WASD — бег · Пробел — прыжок · Shift — рывок · ЛКМ — толчок · 1–0 — эмоции · T — чат · Tab — таблица · Esc — меню'
        : def?.controls?.join(' · ') || 'ЛКМ — толчок · Shift — рывок · Пробел — прыжок';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.ghostBanner.classList.toggle('hidden', !ghost || s.phase !== 'play');
    if (this.subBox && performance.now() > this.subUntil) {
      this.subBox.remove();
      this.subBox = null;
    }
    // fps
    this.fps.classList.toggle('hidden', !app.profile.settings.fps);
    this.fpsAcc.n++;
    this.fpsAcc.t += dt;
    if (this.fpsAcc.t > 0.5) {
      this.fps.textContent = `${Math.round(this.fpsAcc.n / this.fpsAcc.t)} FPS · ${Math.round(app.net.rtt)} мс`;
      this.fpsAcc = { n: 0, t: 0 };
    }
    this.host.update();
    this.chat.update();
  }

  private updateScores(): void {
    const app = this.app;
    const s = app.show!;
    const g = app.gstate;
    const inPlay = s.phase === 'play' || s.phase === 'countdown';
    const def = GAMES[s.game];
    let rows: { id: string; name: string; color: string; pts: string; dead: boolean }[] = [];
    const info = (id: string) => app.roster.find((p) => p.id === id);
    if (inPlay && def && def.mode !== 'free') {
      const sc: Record<string, number> | undefined = g.sc;
      rows = s.participants
        .filter((id) => info(id))
        .map((id) => {
          const pv = app.players.map.get(id);
          const team = g.tm?.[id];
          return {
            id,
            name: info(id)!.name,
            color: team !== undefined ? TEAM_COLORS[team] : info(id)!.look.color,
            pts: sc ? String(Math.floor(sc[id] || 0)) : pv?.ghost ? '✖' : '✔',
            dead: !!pv?.ghost,
          };
        })
        .sort((a, b) => (a.dead === b.dead ? Number(b.pts) - Number(a.pts) || 0 : a.dead ? 1 : -1));
    } else if (s.phase !== 'hub' || s.episode) {
      rows = Object.entries(s.scores)
        .filter(([id]) => info(id))
        .map(([id, v]) => ({ id, name: info(id)!.name, color: info(id)!.look.color, pts: String(v), dead: false }))
        .sort((a, b) => Number(b.pts) - Number(a.pts));
    }
    const top = rows.slice(0, 6);
    const mine = rows.find((r) => r.id === app.meId);
    if (mine && !top.includes(mine)) top.push(mine);
    const key = JSON.stringify(top);
    if (key === this.scoreKey) return;
    this.scoreKey = key;
    clear(this.scoreMini);
    this.scoreMini.classList.toggle('hidden', !top.length);
    top.forEach((r, i) =>
      this.scoreMini.appendChild(
        h('div', { class: `score-row${r.id === app.meId ? ' me' : ''}${r.dead ? ' dead' : ''}` }, h('span', { class: 'muted' }, `${i + 1}`), h('span', { class: 'dot', style: { background: r.color, color: r.color } }), h('span', { class: 'nm' }, r.name), h('span', { class: 'pts' }, r.pts)),
      ),
    );
  }
}

export class Chat {
  root = h('div', { class: 'chat' });
  private log = h('div', { class: 'chat-log' });
  private input = h('input', { class: 'field', maxLength: 140, placeholder: 'Сообщение… (Enter — отправить, Esc — закрыть)' }) as HTMLInputElement;
  open = false;
  private quick = ['ГГ!', 'Ха-ха!', 'Держись!', 'Это было нечестно!'];

  constructor(private app: App) {
    const wrap = h('div', { class: 'chat-input' }, this.input);
    this.root.append(this.log, wrap);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const m = this.input.value.trim();
        if (m) app.net.send({ t: 'chat', m });
        this.input.value = '';
        this.close();
        e.preventDefault();
      } else if (e.key === 'Escape') {
        this.close();
        e.preventDefault();
      }
      e.stopPropagation();
    });
  }

  toggle(): void {
    if (this.open) this.close();
    else {
      this.open = true;
      this.root.classList.add('open');
      this.app.input.enabled = false;
      this.app.input.exitLock();
      setTimeout(() => this.input.focus(), 0);
    }
  }
  close(): void {
    this.open = false;
    this.root.classList.remove('open');
    this.input.blur();
    this.app.input.enabled = !this.app.modalOpen();
  }

  quickPhrase(i: number): void {
    const m = this.quick[i];
    if (m) this.app.net.send({ t: 'chat', m });
  }

  add(name: string, m: string, sys = false, color?: string): void {
    const el = h('div', { class: `chat-msg${sys ? ' sys' : ''}` }, sys ? '' : h('b', { style: color ? { color } : undefined }, `${name}: `), m);
    this.log.appendChild(el);
    while (this.log.children.length > 40) this.log.firstChild?.remove();
    setTimeout(() => el.classList.add('fade'), 10000);
    this.app.audio.sfx('chat', { vol: 0.5 });
  }

  update(): void {}
}

export class HostPanel {
  root = h('div', { class: 'host-panel panel interactive hidden' });
  private key = '';
  constructor(private app: App) {}

  update(): void {
    const app = this.app;
    const s = app.show;
    const me = app.roster.find((p) => p.id === app.meId);
    const isHost = !!me?.host;
    const visible = isHost && !!s && (s.phase === 'hub' || s.phase === 'vote' || app.hostPanelOpen);
    this.root.classList.toggle('hidden', !visible);
    if (!visible || !s || !app.settings) return;
    const st = app.settings;
    const key = JSON.stringify([s.phase, st, app.roster.length, s.endsAt > 0]);
    if (key === this.key) return;
    this.key = key;
    clear(this.root);
    const host = (c: 'start' | 'skip' | 'stop' | 'settings' | 'addbot' | 'rmbot', x?: unknown) => app.net.send({ t: 'host', c, x });
    const sel = (label: string, val: number | string, opts: [string, number | string][], on: (v: string) => void) =>
      h('label', null, label, h('select', { onchange: (e: Event) => on((e.target as HTMLSelectElement).value) }, ...opts.map(([t, v]) => h('option', { value: String(v), selected: String(v) === String(val) }, t))));
    this.root.append(h('div', { class: 'ttl' }, '🎛️ Пульт ведущего'));
    if (s.phase === 'hub') this.root.append(h('button', { class: 'btn lime', onclick: () => host('start') }, '▶ Начать шоу'));
    else this.root.append(h('div', { class: 'row' }, h('button', { class: 'btn small ghost grow', onclick: () => host('skip') }, '⏭ Пропустить'), h('button', { class: 'btn small ghost grow', onclick: () => host('stop') }, '⏹ В хаб')));
    this.root.append(
      h('div', { class: 'row' }, h('button', { class: 'btn small cyan grow', onclick: () => host('addbot') }, '+ 🤖 бот'), h('button', { class: 'btn small ghost grow', onclick: () => host('rmbot') }, '− бот')),
      sel('Раундов', st.rounds, [['3', 3], ['5', 5], ['7', 7], ['10', 10]], (v) => host('settings', { rounds: Number(v) })),
      sel('Мутаторы', st.mutatorChance, [['нет', 0], ['иногда', 0.35], ['часто', 0.6], ['всегда', 1]], (v) => host('settings', { mutatorChance: Number(v) })),
      sel('Добивать ботами до', st.fillBots, [['выкл', 0], ['4', 4], ['6', 6], ['8', 8], ['10', 10], ['12', 12]], (v) => host('settings', { fillBots: Number(v) })),
      sel('Хаос-события', st.chaos ? 1 : 0, [['вкл', 1], ['выкл', 0]], (v) => host('settings', { chaos: v === '1' })),
      sel('Автостарт', st.autostart ? 1 : 0, [['вкл', 1], ['выкл', 0]], (v) => host('settings', { autostart: v === '1' })),
      h('div', { class: 'muted', style: { fontSize: '12px' } }, `Игр в пуле: ${st.pool.filter((g) => GAMES[g]?.ready).length}/${PLAYABLE.length}`),
    );
  }
}
