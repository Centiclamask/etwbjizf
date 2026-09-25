// Phase overlays: vote cards, round intro card, results, Tab scoreboard, podium banner, TV cutscene PIP.

import { TEAM_COLORS, TEAM_NAMES } from '../../shared/constants';
import { titleName } from '../../shared/cosmetics';
import { GAMES } from '../../shared/games';
import { MUTATOR_BY_ID } from '../../shared/mutators';
import type { ShowState } from '../../shared/protocol';
import type { App } from '../app';
import { bgImage, clear, fmtTime, gradFor, h } from './dom';

const MODE_NAMES: Record<string, string> = { ffa: 'Каждый сам за себя', elim: 'На выбывание', race: 'Гонка', teams: 'Команды', free: 'Свободно' };

export class Overlays {
  root = h('div', { class: 'overlay passthru' });
  private board = h('div', { class: 'overlay hidden', style: { zIndex: '30' } });
  private pip: HTMLElement | null = null;
  private shownKey = '';
  private voteTimer: HTMLElement | null = null;
  private introBar: HTMLElement | null = null;
  private voteCards = new Map<string, HTMLElement>();
  lastReward: { xp: number; q: number; levelUps: number } | null = null;

  constructor(private app: App) {}

  mount(parent: HTMLElement): void {
    parent.append(this.root, this.board);
  }

  onShow(s: ShowState): void {
    const key = `${s.phase}|${s.round}|${s.game}|${s.seed}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      clear(this.root);
      this.voteCards.clear();
      this.voteTimer = null;
      this.introBar = null;
      if (s.phase === 'vote') this.renderVote(s);
      else if (s.phase === 'intro') this.renderIntro(s);
      else if (s.phase === 'results') this.renderResults(s);
      else if (s.phase === 'podium') this.renderPodium(s);
    } else if (s.phase === 'vote') this.updateVotes(s);
  }

  private renderVote(s: ShowState): void {
    const title = s.finale ? '🔥 Финал! Выбирайте последнее испытание' : `Раунд ${s.round}: выбирайте игру!`;
    this.voteTimer = h('div', { class: 'vote-timer' });
    const cards = h('div', { class: 'vote-cards' });
    s.voteOptions.forEach((g, i) => {
      const def = GAMES[g];
      if (!def) return;
      const cover = this.app.assets.cover(g);
      const card = h(
        'div',
        { class: 'vote-card', style: { animationDelay: `${i * 0.08}s` }, onclick: () => this.app.vote(g) },
        h('div', { class: 'cover', style: { backgroundImage: bgImage(cover, gradFor(g)) } }, h('div', { class: 'ic' }, def.icon), h('div', { class: 'mode badge' }, MODE_NAMES[def.mode] || def.mode)),
        h('div', { class: 'body' }, h('div', { class: 'nm' }, def.name), h('div', { class: 'ds' }, def.desc), h('div', { class: 'voters' })),
      );
      this.voteCards.set(g, card);
      cards.appendChild(card);
    });
    this.root.append(h('h1', null, title), cards, this.voteTimer, h('div', { class: 'hint' }, 'Кликни по карточке, чтобы проголосовать. Ничья — решает рулетка!'));
    this.updateVotes(s);
  }

  private updateVotes(s: ShowState): void {
    for (const [g, card] of this.voteCards) {
      card.classList.toggle('voted', s.votes[this.app.meId] === g);
      const voters = card.querySelector('.voters') as HTMLElement;
      clear(voters);
      for (const [pid, v] of Object.entries(s.votes))
        if (v === g) {
          const p = this.app.roster.find((r) => r.id === pid);
          if (p) voters.appendChild(h('span', { title: p.name, style: { background: p.look.color } }));
        }
    }
  }

  private renderIntro(s: ShowState): void {
    const def = GAMES[s.game];
    if (!def) return;
    const muts = h('div', { class: 'muts' });
    s.mutators.forEach((m, i) => {
      const md = MUTATOR_BY_ID[m];
      if (!md) return;
      const img = this.app.assets.mutator(m);
      muts.appendChild(h('div', { class: 'mut-card', style: { animationDelay: `${1 + i * 0.5}s` } }, h('div', { class: 'img', style: img ? { backgroundImage: `url("${img}")` } : undefined }, img ? '' : md.icon), h('div', null, h('div', { class: 't' }, `${md.icon} ${md.name}`), h('div', { class: 'd' }, md.desc))));
    });
    this.introBar = h('div');
    const cover = this.app.assets.cover(s.game);
    const card = h(
      'div',
      { class: 'intro-card panel' },
      h('div', { class: 'cover', style: { backgroundImage: bgImage(cover, gradFor(s.game)) } }, h('div', { class: 'ic' }, def.icon)),
      h(
        'div',
        { class: 'info' },
        h('div', { class: 'row' }, h('span', { class: 'badge' }, MODE_NAMES[def.mode] || ''), s.finale ? h('span', { class: 'badge finale' }, '🔥 ФИНАЛ ×2') : null, h('span', { class: 'badge' }, `⏱ ${fmtTime(def.duration * 1000)}`)),
        h('div', { class: 'nm title' }, def.name),
        h('ul', null, ...def.rules.map((r) => h('li', null, r))),
        def.controls?.length ? h('div', { class: 'muted', style: { fontSize: '13px' } }, `🎮 ${def.controls.join(' · ')}`) : null,
        s.mutators.length ? h('div', { class: 'title', style: { color: 'var(--lime)', marginTop: '6px' } }, '🧬 Мутаторы раунда') : null,
        muts,
        h('div', { class: 'bar' }, this.introBar),
      ),
    );
    this.root.appendChild(card);
  }

  private renderResults(s: ShowState): void {
    const r = s.lastResults;
    if (!r) return;
    const def = GAMES[r.game];
    const box = h('div', { class: 'results panel' }, h('h1', { style: { fontSize: '30px', marginBottom: '10px' } }, `${def?.icon || ''} Итоги: ${def?.name || ''}`));
    let place = 1;
    let delay = 0;
    const team = this.app.gstate?.tm as Record<string, number> | undefined;
    r.ranking.forEach((grp) => {
      for (const id of grp) {
        const p = this.app.roster.find((x) => x.id === id);
        if (!p) continue;
        const pc = place <= 3 ? ` p${place}` : '';
        const tm = team?.[id];
        box.appendChild(
          h(
            'div',
            { class: `res-row${id === this.app.meId ? ' me' : ''}`, style: { animationDelay: `${(delay += 0.07)}s` } },
            h('div', { class: `place${pc}` }, place === 1 ? '👑' : `#${place}`),
            h('div', { class: 'row' }, h('span', { class: 'dot', style: { width: '14px', height: '14px', borderRadius: '50%', background: p.look.color, display: 'inline-block' } }), h('b', null, p.name), p.bot ? h('span', { class: 'muted' }, '🤖') : null, tm !== undefined ? h('span', { class: 'badge', style: { borderColor: TEAM_COLORS[tm] } }, TEAM_NAMES[tm]) : null, h('span', { class: 'muted', style: { fontSize: '12px' } }, titleName(p.look.title))),
            h('div', { class: 'gain' }, `+${r.points[id] || 0}`),
            h('div', { class: 'total' }, String(s.scores[id] || 0)),
          ),
        );
      }
      place += grp.length;
    });
    if (this.lastReward) {
      const rw = this.lastReward;
      box.appendChild(h('div', { class: 'reward-line' }, `+${rw.xp} XP · +${rw.q} ◆${rw.levelUps ? ` · 🎉 Новый уровень ${this.app.profile.level}!` : ''}`));
    }
    box.appendChild(h('div', { class: 'muted', style: { textAlign: 'center', marginTop: '8px', fontSize: '13px' } }, s.round >= s.rounds ? 'Дальше — церемония коронации!' : 'Следующий раунд уже скоро…'));
    this.root.appendChild(box);
  }

  private renderPodium(s: ShowState): void {
    const champ = this.app.roster.find((p) => p.id === s.champion);
    this.root.appendChild(h('div', { class: 'podium-banner' }, h('div', { class: 'title', style: { fontSize: '22px', color: 'var(--cyan)' } }, `Эпизод ${s.episode} завершён`), h('div', { class: 'champ' }, champ ? `👑 ${champ.name} — Чемпион Балагана!` : '👑 Чемпион Балагана!')));
  }

  update(): void {
    const s = this.app.show;
    if (!s) return;
    const left = s.endsAt - this.app.net.now();
    if (this.voteTimer) this.voteTimer.textContent = `⏳ ${fmtTime(left)}`;
    if (this.introBar) this.introBar.style.width = `${Math.min(100, Math.max(0, 100 - (left / 6500) * 100))}%`;
  }

  showBoard(on: boolean): void {
    this.board.classList.toggle('hidden', !on);
    if (!on) return;
    const app = this.app;
    const s = app.show;
    clear(this.board);
    const rows = [...app.roster].sort((a, b) => (s?.scores[b.id] || 0) - (s?.scores[a.id] || 0));
    const table = h('table', null, h('tr', null, h('th', null, '#'), h('th', null, 'Игрок'), h('th', null, 'Ур.'), h('th', null, 'Очки'), h('th', null, 'Пинг')));
    rows.forEach((p, i) =>
      table.appendChild(
        h('tr', { class: p.id === app.meId ? 'me' : '' }, h('td', null, String(i + 1)), h('td', null, h('span', { style: { color: p.look.color } }, '● '), `${p.host ? '🎛️ ' : ''}${p.bot ? '🤖 ' : ''}${p.name}`, h('div', { class: 'muted', style: { fontSize: '11px' } }, titleName(p.look.title))), h('td', null, String(p.level)), h('td', null, String(s?.scores[p.id] || 0)), h('td', null, p.bot ? '—' : `${p.ping || Math.round(app.net.rtt)}`)),
      ),
    );
    this.board.appendChild(h('div', { class: 'scoreboard panel' }, h('h2', { class: 'title', style: { margin: '0 0 10px', fontWeight: 400 } }, `Комната ${app.room} · Эпизод ${s?.episode || 0}`), table));
  }

  /** Picture-in-picture «TV» cutscene (does not block gameplay/voting). */
  cutscene(id: string): void {
    const url = this.app.assets.cutscene(id);
    if (!url) return;
    this.pip?.remove();
    const v = h('video', { src: url, autoplay: true, playsInline: true }) as HTMLVideoElement;
    v.volume = Math.min(1, this.app.profile.settings.master * this.app.profile.settings.music * 1.6);
    const close = () => {
      box.remove();
      if (this.pip === box) this.pip = null;
    };
    const box = h('div', { class: 'panel', style: { position: 'absolute', right: '16px', bottom: '170px', width: 'min(380px, 40vw)', padding: '6px', zIndex: '20', animation: 'popin .3s' } }, h('div', { class: 'row', style: { justifyContent: 'space-between', fontFamily: 'var(--display)', fontSize: '12px', padding: '2px 4px 6px' } }, h('span', null, '🔴 ПРЯМОЙ ЭФИР'), h('button', { class: 'btn small ghost', onclick: close }, '✕')), v);
    v.style.width = '100%';
    v.style.borderRadius = '10px';
    v.onended = close;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(close);
    });
    setTimeout(close, 15000);
    this.pip = box;
    document.getElementById('ui')!.appendChild(box);
  }
}
