// Registry of server-side game logic. Each file exports a factory named after the game id.
import type { ServerGameFactory } from '../types';
import { genericGame } from './generic';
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

export const SERVER_GAMES: Record<string, ServerGameFactory> = {
  generic: genericGame,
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
