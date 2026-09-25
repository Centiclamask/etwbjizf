import * as THREE from 'three';
import { SUMO_SCHEDULE, SUMO_TIERS } from '../../shared/games/sumo';
import type { ClientGameFactory } from './types';

/** Reference client module: a pulsing danger ring shows where the platform will crumble next. */
export const sumo: ClientGameFactory = (ctx) => {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(SUMO_TIERS.mid, SUMO_TIERS.outer, 96),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4d3d').multiplyScalar(2), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ctx.root.add(ring);
  const glow = new THREE.PointLight(0xff2bd6, 8, 40, 1.5);
  glow.position.set(0, 6, 0);
  ctx.root.add(glow);
  return {
    update(_dt, t) {
      const S = SUMO_SCHEDULE;
      const mat = ring.material as THREE.MeshBasicMaterial;
      if (t > S.outerWarn - 4 && t < S.outerDrop) {
        mat.opacity = 0.25 + Math.abs(Math.sin(t * 8)) * 0.35;
      } else if (t > S.midWarn - 4 && t < S.midDrop) {
        if (ring.userData.stage !== 2) {
          ring.geometry.dispose();
          ring.geometry = new THREE.RingGeometry(SUMO_TIERS.core, SUMO_TIERS.mid, 96);
          ring.userData.stage = 2;
        }
        ring.position.y = 0.2;
        mat.opacity = 0.25 + Math.abs(Math.sin(t * 8)) * 0.35;
      } else mat.opacity = 0;
      glow.intensity = 6 + Math.sin(t * 2) * 2;
    },
    hudLines() {
      const alive = [...ctx.players.values()].filter((p) => ctx.show().participants.includes(p.id) && !p.ghost).length;
      return [`Осталось на арене: ${alive}`];
    },
  };
};
