import { MUSIC_TRACKS } from '../../shared/constants';
import { pointInCollider } from '../../shared/physics';
import type { ClientGameFactory } from './types';

const TRACK_NAMES: Record<string, string> = { menu: 'Закат', hub: 'Хаб', race: 'Гонка', battle: 'Битва', tension: 'Напряжение', funk: 'Фанк', disco: 'Диско', finale: 'Финал', podium: 'Гимн' };

export const hub: ClientGameFactory = (ctx) => {
  const zones = ['wardrobe', 'jukebox', 'portal'].map((tag) => ({ tag, col: ctx.arena.byTag(tag)[0] })).filter((z) => z.col);
  let track = 0;
  let near = '';
  return {
    update() {
      const me = ctx.me();
      near = '';
      if (me && !me.ghost) for (const z of zones) if (pointInCollider(z.col, me.pos, 0.8)) near = z.tag;
      for (const z of zones) {
        const p = { x: z.col.pos.x, y: z.col.pos.y + 2.4, z: z.col.pos.z };
        const isHost = ctx.show().phase === 'hub';
        const text =
          z.tag === 'wardrobe' ? (near === z.tag ? '[E] Гардероб' : 'Гардероб') :
          z.tag === 'jukebox' ? (near === z.tag ? `[E] Трек: ${TRACK_NAMES[MUSIC_TRACKS[track]] || ''}` : 'Музыка') :
          isHost ? (near === z.tag ? '[E] Начать шоу' : 'Портал шоу') : null;
        ctx.labels.hint(`hub_${z.tag}`, text, p);
      }
      if (!near || !ctx.local.input.hit('KeyE')) return;
      if (near === 'wardrobe') ctx.openPanel('wardrobe');
      else if (near === 'jukebox') {
        track = (track + 1) % MUSIC_TRACKS.length;
        ctx.send('jukebox', undefined, MUSIC_TRACKS[track]);
      } else if (near === 'portal') ctx.sendRaw({ t: 'host', c: 'start' });
    },
    dispose() {
      for (const z of zones) ctx.labels.hint(`hub_${z.tag}`, null);
    },
  };
};
