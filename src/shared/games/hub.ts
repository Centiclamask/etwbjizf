import { ArenaBuilder } from '../arena';
import type { GameDef } from './types';

export const hub: GameDef = {
  id: 'hub',
  name: 'Закулисье Балагана',
  icon: '🛸',
  desc: 'Тусовка перед шоу: батуты, пушка, карусель и джамботроны',
  rules: ['Разминайтесь, пока хост не начнёт шоу', 'Пушка на жёлтом лифте запускает через всю станцию'],
  mode: 'free',
  duration: 0,
  minPlayers: 1,
  music: 'hub',
  ready: true,
  createArena() {
    const A = new ArenaBuilder('hub');
    A.sky = 'nebula_purple';
    A.killY = -25;
    A.radius = 26;

    A.floorCyl(0, 0, 0, 24, 1, { style: 'floor', color: 0x2a1f5c, tag: 'floor' });
    // outer glowing rim ring (decorative low wall segments)
    for (let i = 0; i < 24; i++) {
      if (i % 6 === 0) continue; // gaps to jump off
      const a = (i / 24) * Math.PI * 2;
      A.box(Math.sin(a) * 24.2, 0.25, Math.cos(a) * 24.2, 3.1, 0.25, 0.3, { yaw: a, style: 'rim', color: 0xff2bd6 });
    }

    // Stage with steps
    A.floorCyl(0, 1.2, -14, 5.5, 0.6, { style: 'stage', color: 0x3b1f7a, tag: 'stage' });
    A.floorBox(0, 0.6, -8.2, 2.6, 0.9, 0.3, { style: 'platform', color: 0x3b1f7a });
    A.deco('host', 0, 1.2, -15.5, 0, 1);
    A.cyl(0, 1.9, -14, 1.3, 0.7, { trigger: true, tag: 'portal', style: 'zone', color: 0xff2bd6 });

    // Trampolines
    const pads: [number, number, number][] = [[10, 5, 17], [-10, 5, 19], [13, -5, 21], [-13, -5, 23]];
    for (const [x, z, p] of pads) A.floorCyl(x, 0.35, z, 1.6, 0.35, { pad: p, style: 'pad', color: 0xb6ff3b, tag: 'pad' });

    // Bumper mushrooms
    const bumps: [number, number][] = [[5, 13], [-5, 13], [0, 18], [19, 2], [-19, 2]];
    for (const [x, z] of bumps) A.sphere(x, 0.1, z, 1.1, { bounce: 13, style: 'bumper', color: 0xff2bd6 });

    // Carousel
    const car = A.floorCyl(0, 0.45, 7, 3.6, 0.25, { style: 'carousel', color: 0x19f0ff });
    A.move(car, (t) => ({ yaw: t * 0.7 }));
    A.sphere(0, 0.9, 7, 0.6, { style: 'neon', color: 0xffd23f });

    // Elevator → high platform → cannon
    const el = A.floorBox(17, 0.35, 11, 1.8, 1.8, 0.3, { style: 'lift', color: 0xffd23f });
    A.move(el, (t) => ({ y: 0.05 + (0.5 - 0.5 * Math.cos(t * 0.7)) * 7.2 }));
    A.floorBox(17, 7.6, 16.2, 3, 2.4, 0.4, { style: 'platform', color: 0x8a5bff });
    A.floorCyl(17, 7.9, 17.4, 1.05, 0.3, { launch: { x: -13, y: 17, z: -13 }, style: 'cannon', color: 0xff8a00, tag: 'cannon' });

    // Ramp → ledge with a sweeper bar for fun
    A.box(-16, 2, 4.2, 2.2, 0.3, 5, { pitch: 0.4, style: 'platform', color: 0x3b8bff });
    A.floorBox(-16, 4.1, -3.2, 3.2, 3.2, 0.4, { style: 'platform', color: 0x3b8bff });
    const bar = A.box(-16, 4.7, -3.2, 3, 0.25, 0.25, { style: 'hazard', color: 0xff4d3d });
    A.move(bar, (t) => ({ yaw: t * 1.6 }));

    // Zones (META agent adds interactions)
    A.cyl(-7, 1, -11.5, 1.3, 1, { trigger: true, tag: 'wardrobe', style: 'zone', color: 0x19f0ff });
    A.cyl(7, 1, -11.5, 1.3, 1, { trigger: true, tag: 'jukebox', style: 'zone', color: 0xffd23f });
    A.deco('wardrobe', -7, 0, -11.5, 0);
    A.deco('jukebox', 7, 0, -11.5, 0);

    // Jumbotrons and billboards around
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      A.deco('screen', Math.sin(a) * 31, 10, Math.cos(a) * 31, a + Math.PI, 1.2, { slot: i });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      A.deco('billboard', Math.sin(a) * 36, 4, Math.cos(a) * 36, a + Math.PI, 1, { slot: i });
    }
    A.deco('stands', 0, 0, 0, 0, 1, { radius: 40 });

    A.spawnCircle(12, 4, 1.5, 0, 1);
    A.center = { x: 0, y: 0, z: 0 };
    A.camIntro = { from: { x: 0, y: 22, z: 34 }, to: { x: 0, y: 8, z: 18 }, look: { x: 0, y: 0, z: 0 } };
    return A.build();
  },
};
