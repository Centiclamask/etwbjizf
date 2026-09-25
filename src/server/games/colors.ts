// «Цветовой Хаос» — server: colour cycles (shuffle → call → search → drop → back), remix twist, colour-seeking bots.

import { COLOR_DEFS, COLOR_PALETTES, COLOR_STAGE, COLORS_GRID } from '../../shared/games/colors';
import { v3 } from '../../shared/math';
import type { BotIntent, ServerGameFactory, SPlayer } from '../types';

const DROP_TIME = 2;
const BACK_TIME = 0.7;

/** Search time for cycle k: 5 s → 2.2 s. */
export const colorsSearchTime = (k: number): number => Math.max(2.2, 5 - k * 0.4);
/** Number of safe tiles for cycle k. */
const safeCount = (k: number, alive: number): number => Math.max(alive <= 3 ? 1 : 2, Math.min(10, Math.round(10 - k * 0.75)));

export const colors: ServerGameFactory = (ctx) => {
  const A = ctx.arena;
  const tiles = A.byTag('tile');
  const N = tiles.length;
  const { n } = COLORS_GRID;
  const pal = COLOR_PALETTES[ctx.rng.int(0, COLOR_PALETTES.length - 1)];
  const grid = new Uint8Array(N);
  const off = new Set<number>();
  let stage: number = COLOR_STAGE.show;
  let stageEnd = 2.5;
  let cycle = 0;
  let target = -1;
  let lastTarget = -1;
  let remixAt = -1;
  let remixN = 0;
  let searchStart = 0;

  const ij = (k: number) => tiles[k].data as { i: number; j: number };

  /** Fill the grid: `safe` tiles of colour `tc` spread over the quadrants, the rest from the other palette colours. */
  function layout(tc: number, safe: number): void {
    const others = pal.filter((c) => c !== tc);
    const order = ctx.rng.shuffle([...Array(N).keys()]);
    const chosen: number[] = [];
    if (tc >= 0) {
      // One per quadrant first (then halves), so nobody is hopelessly far from every safe tile.
      const quad = (k: number) => (ij(k).i < n / 2 ? 0 : 1) + (ij(k).j < n / 2 ? 0 : 2);
      const used = new Set<number>();
      for (const k of order) {
        if (chosen.length >= Math.min(safe, 4)) break;
        const qd = quad(k);
        if (used.has(qd)) continue;
        if (safe === 2 && used.size === 1 && (used.has(3 - qd) === false)) continue; // opposite corners for two
        used.add(qd);
        chosen.push(k);
      }
      for (const k of order) {
        if (chosen.length >= safe) break;
        if (!chosen.includes(k)) chosen.push(k);
      }
    }
    // Balanced deck of the other colours so every colour has plenty of tiles.
    const deck: number[] = [];
    for (let k = 0; deck.length < N; k++) deck.push(others[k % others.length]);
    ctx.rng.shuffle(deck);
    let d = 0;
    for (let k = 0; k < N; k++) grid[k] = chosen.includes(k) ? tc : deck[d++];
  }

  function pickTarget(): number {
    const cands = pal.filter((c) => c !== lastTarget);
    return ctx.rng.pick(cands);
  }

  function setStage(s: number, until: number): void {
    stage = s;
    stageEnd = until;
  }

  function advance(t: number): void {
    if (stage === COLOR_STAGE.show) {
      // The layout was drawn with the upcoming target already; now name it.
      const cd = COLOR_DEFS[target];
      const st = colorsSearchTime(cycle);
      searchStart = t;
      setStage(COLOR_STAGE.search, t + st);
      remixAt = cycle >= 3 && ctx.rng.chance(0.3) ? t + st * 0.45 : -1;
      ctx.say(`colors_${cd.id}`);
      ctx.big(`${cd.name}!`, { color: cd.hex, ms: Math.round(st * 1000) });
      ctx.sfx('whistle');
      ctx.event({ e: 'call', c: target, n: cycle, d: st });
    } else if (stage === COLOR_STAGE.search) {
      for (let k = 0; k < N; k++) {
        if (grid[k] === target) continue;
        tiles[k].enabled = false;
        off.add(tiles[k].id);
      }
      setStage(COLOR_STAGE.drop, t + DROP_TIME);
      ctx.sfx('tile_fall');
      ctx.event({ e: 'drop', c: target });
    } else if (stage === COLOR_STAGE.drop) {
      for (const c of tiles) c.enabled = true;
      off.clear();
      setStage(COLOR_STAGE.back, t + BACK_TIME);
      ctx.sfx('spring');
      ctx.event({ e: 'back' });
      cycle++;
      const alive = ctx.alive().length;
      if (cycle === 4) ctx.toast('⚡ Темп растёт: времени всё меньше!');
      if (cycle > 2 && alive > 1 && ctx.rng.chance(0.25)) ctx.say(ctx.rng.chance(0.5) ? 'taunt' : 'praise');
    } else {
      lastTarget = target;
      target = pickTarget();
      layout(target, safeCount(cycle, ctx.alive().length));
      setStage(COLOR_STAGE.show, t + Math.max(0.9, 1.5 - cycle * 0.06));
      ctx.sfx('card_flip');
      ctx.event({ e: 'shuffle', n: cycle });
    }
  }

  // Initial layout is visible during the countdown.
  target = pickTarget();
  layout(target, safeCount(0, 16));

  // ------------------------------------------------------------------ bots

  function nearestOf(b: SPlayer, colour: number, skip = -1): number {
    let best = -1, bd = 1e9;
    for (let k = 0; k < N; k++) {
      if (grid[k] !== colour || k === skip) continue;
      const c = tiles[k];
      let d = Math.hypot(c.pos.x - b.pos.x, c.pos.z - b.pos.z);
      // Crowded (or already claimed) tiles are less attractive.
      for (const q of ctx.alive()) {
        if (q === b) continue;
        if (Math.abs(q.pos.x - c.pos.x) < 1.5 && Math.abs(q.pos.z - c.pos.z) < 1.5) d += 1.6;
        else if (q.bot && q.brain.tile === k && q.brain.key === b.brain.key) d += 1.2;
      }
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  function colorBot(b: SPlayer, dt: number): BotIntent {
    const br = b.brain;
    br.skill ??= ctx.rng.range(0.35, 1);
    br.aggro ??= ctx.rng.range(0.1, 1);
    br.ox ??= ctx.rng.range(-0.55, 0.55);
    br.oz ??= ctx.rng.range(-0.55, 0.55);
    const t = ctx.t();
    const body = b.body;
    if (stage === COLOR_STAGE.search || stage === COLOR_STAGE.drop) {
      const key = cycle * 10 + remixN;
      if (br.key !== key) {
        br.key = key;
        br.tile = -1;
        br.react = t + ctx.rng.range(0.2, 0.7) + (1 - br.skill) * 0.7;
        // Misheard the colour: heads for the wrong one until it notices (or not).
        br.wrong = stage === COLOR_STAGE.search && ctx.rng.chance(0.05 + 0.22 * (1 - br.skill) + cycle * 0.008) ? ctx.rng.pick(pal.filter((c) => c !== target)) : -1;
        br.noticeAt = t + ctx.rng.range(0.6, 1.8);
        br.noticeOk = ctx.rng.chance(0.3 + 0.6 * br.skill);
      }
      if (t < br.react) return { to: b.pos, speed: 0 };
      if (br.wrong >= 0 && t > br.noticeAt && br.noticeOk) {
        br.wrong = -1;
        br.tile = -1;
      }
      const want = br.wrong >= 0 ? br.wrong : target;
      if (br.tile < 0 || grid[br.tile] !== want || (stage === COLOR_STAGE.drop && !tiles[br.tile].enabled)) {
        br.tile = nearestOf(b, want);
        br.retarget = t;
      }
      if (br.tile < 0) return { to: b.pos, speed: 0 };
      const c = tiles[br.tile];
      const to = v3(c.pos.x + br.ox, 0, c.pos.z + br.oz);
      const d = Math.hypot(to.x - b.pos.x, to.z - b.pos.z);
      const left = stageEnd - t;
      const intent: BotIntent = { to, speed: d < 1.2 ? 0.45 : 0.78 + 0.22 * br.skill };
      if (stage === COLOR_STAGE.search && body.grounded && d > 6.5 && left < d / 7 && ctx.rng.chance(0.08 + 0.2 * br.skill)) intent.dash = true;
      // Too crowded where we stand: look for another tile of the colour.
      if (d < 1.4 && stage === COLOR_STAGE.search && left > 1.2 && t - br.retarget > 0.8) {
        let crowd = 0;
        for (const q of ctx.alive()) if (q !== b && Math.abs(q.pos.x - c.pos.x) < 1.5 && Math.abs(q.pos.z - c.pos.z) < 1.5) crowd++;
        if (crowd >= 4 && ctx.rng.chance(0.3)) {
          const alt = nearestOf(b, want, br.tile);
          if (alt >= 0) br.tile = alt;
          br.retarget = t;
        }
      }
      // On a safe tile with company: shove someone off (it's a party game).
      const rate = stage === COLOR_STAGE.search ? 0.06 + 0.25 * br.aggro : 0.02 + 0.08 * br.aggro;
      if (cycle >= 2 && d < 1.6 && ctx.rng.chance(dt * rate)) {
        for (const q of ctx.alive()) {
          if (q === b) continue;
          const qd = Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z);
          if (qd < 1.7 && Math.abs(q.pos.y - b.pos.y) < 1) {
            intent.punch = true;
            intent.face = q.pos;
            break;
          }
        }
      }
      return intent;
    }
    // Show / back: drift towards the middle, keep moving a bit.
    if (!br.idle || t > br.idleUntil) {
      const r = ctx.rng.range(0, 6);
      const a = ctx.rng.range(0, Math.PI * 2);
      br.idle = v3(Math.sin(a) * r, 0, Math.cos(a) * r);
      br.idleUntil = t + ctx.rng.range(0.8, 2);
    }
    return { to: br.idle, speed: 0.55, jump: ctx.rng.chance(0.004) };
  }

  return {
    start() {
      setStage(COLOR_STAGE.show, 2.2);
      ctx.event({ e: 'shuffle', n: 0 });
    },
    update(_dt, t) {
      if (t < 0) return;
      if (remixAt > 0 && stage === COLOR_STAGE.search && t >= remixAt) {
        remixAt = -1;
        remixN++;
        const safe = grid.reduce((s, c) => s + (c === target ? 1 : 0), 0);
        layout(target, safe);
        stageEnd += 1;
        ctx.big('🔀 ПЕРЕМЕШКА!', { color: '#FFD23F', ms: 1200 });
        ctx.sfx('teleport');
        ctx.event({ e: 'remix' });
      }
      if (t >= stageEnd) advance(t);
    },
    state() {
      let g = '';
      for (let k = 0; k < N; k++) g += String.fromCharCode(48 + grid[k]);
      return {
        st: stage,
        t1: Math.round(stageEnd * 100) / 100,
        t0: Math.round(searchStart * 100) / 100,
        c: stage === COLOR_STAGE.show ? -1 : target,
        g,
        n: cycle,
        off: [...off],
      };
    },
    bot: colorBot,
  };
};
