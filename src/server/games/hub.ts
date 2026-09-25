import { MUSIC_TRACKS } from '../../shared/constants';
import type { ServerGameFactory } from '../types';

export const hub: ServerGameFactory = (ctx) => {
  let jukeboxAt = 0;
  return {
    onAction(p, a, _dir, x) {
      if (a === 'jukebox') {
        const track = String(x || '');
        if (MUSIC_TRACKS.includes(track) && ctx.now() > jukeboxAt) {
          jukeboxAt = ctx.now() + 4000;
          ctx.raw({ k: 'music', m: track, by: p.id });
          ctx.toast(`${p.name} включил трек «${track}»`);
        }
        return true;
      }
      return false;
    },
  };
};
