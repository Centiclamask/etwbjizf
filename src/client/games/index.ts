// Registry of client-side game modules. Each file exports a factory named after the game id.
import type { ClientGameFactory } from './types';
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

export const CLIENT_GAMES: Record<string, ClientGameFactory> = {
  hub,
  podium,
  sumo,
  race,
  hexfall,
  bomb,
  koth,
  paint,
  stars,
  colors,
  meteor,
  zombie,
  soccer,
  blaster,
  simon,
  tower,
};
