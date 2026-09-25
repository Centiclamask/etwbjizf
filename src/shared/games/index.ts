// Registry of all game definitions (shared). Adding a game = add its file + one line here.
import type { GameDef } from './types';
import { hub } from './hub';
import { podium } from './podium';
import { sumo } from './sumo';
import { race } from './race';
import { hexfall } from './hexfall';
import { bomb } from './bomb';
import { koth } from './koth';
import { paint } from './paint';
import { stars } from './stars';
import { colors } from './colors';
import { meteor } from './meteor';
import { zombie } from './zombie';
import { soccer } from './soccer';
import { blaster } from './blaster';
import { simon } from './simon';
import { tower } from './tower';

export const GAMES: Record<string, GameDef> = { hub, podium, sumo, race, hexfall, bomb, koth, paint, stars, colors, meteor, zombie, soccer, blaster, simon, tower };

/** Competitive mini-games in vote pool order. */
export const PLAYABLE = ['race', 'hexfall', 'sumo', 'bomb', 'koth', 'paint', 'stars', 'colors', 'meteor', 'zombie', 'soccer', 'blaster', 'simon', 'tower'];

export function readyGames(): string[] {
  return PLAYABLE.filter((id) => GAMES[id]?.ready);
}
