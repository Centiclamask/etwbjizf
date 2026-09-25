// Headless simulation of rounds with bots — fast, deterministic-ish regression test for game logic.
// Usage: npm run sim -- --game=sumo --bots=8 [--mutators=lowgrav,ice] [--seed=1] [--rounds=1]   (--game=all for every ready game)

import { GAMES, PLAYABLE } from '../shared/games';
import { Room } from './room';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);

const gameArg = String(args.game || 'sumo');
const games = gameArg === 'all' ? PLAYABLE.filter((g) => GAMES[g].ready) : gameArg.split(',');
const bots = Number(args.bots || 8);
const mutators = args.mutators ? String(args.mutators).split(',').filter(Boolean) : [];
let failed = 0;

for (const game of games) {
  if (!GAMES[game]) {
    console.error(`unknown game ${game}`);
    failed++;
    continue;
  }
  let t = 1_000_000;
  const room = new Room('SIM', { headless: true, clock: () => t, seed: Number(args.seed || 1234) });
  room.settings.rounds = Number(args.rounds || 1);
  room.settings.chaos = true;
  for (let i = 0; i < bots; i++) room.addBot();
  room.hostCommand('start', { games: Array(room.settings.rounds).fill(game), mutators });
  const phases: string[] = [];
  let playMs = 0;
  const started = Date.now();
  let results = room.show.lastResults;
  const maxSteps = ((GAMES[game].duration + 60) * 1000 * room.settings.rounds) / 33;
  for (let i = 0; i < maxSteps; i++) {
    t += 33;
    room.tick();
    const ph = room.show.phase;
    if (phases[phases.length - 1] !== ph) phases.push(ph);
    if (ph === 'play') playMs += 33;
    if (room.show.lastResults) results = room.show.lastResults;
    if (ph === 'podium' || (ph === 'hub' && phases.length > 2)) break;
  }
  const name = (id: string) => room.players.get(id)?.name || id;
  const ok = !!results && room.errors.length === 0;
  if (!ok) failed++;
  console.log(`\n=== ${game} (${GAMES[game].name}) ${ok ? 'OK' : 'FAIL'} — play ${(playMs / 1000).toFixed(1)}s, wall ${Date.now() - started}ms`);
  console.log(`phases: ${phases.join(' → ')}`);
  if (results) {
    results.ranking.forEach((g, i) => console.log(`  #${i + 1} ${g.map((id) => `${name(id)} (+${results!.points[id]})`).join(', ')}`));
  } else console.log('  no results produced');
  for (const e of room.errors.slice(0, 5)) console.log(`  ERROR ${e}`);
}
process.exit(failed ? 1 : 0);
