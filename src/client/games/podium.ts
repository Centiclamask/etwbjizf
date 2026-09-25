import * as THREE from 'three';
import type { ClientGameFactory } from './types';

export const podium: ClientGameFactory = (ctx) => {
  const crown = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.9, roughness: 0.2, emissive: 0xffa000, emissiveIntensity: 0.5 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 24, 1, true), gold);
  band.material.side = THREE.DoubleSide;
  crown.add(band);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 8), gold);
    spike.position.set(Math.cos(a) * 0.42, 0.28, Math.sin(a) * 0.42);
    crown.add(spike);
  }
  crown.scale.setScalar(1.4);
  ctx.root.add(crown);
  const spot = new THREE.SpotLight(0xfff0c0, 60, 30, 0.35, 0.5, 1.2);
  spot.position.set(0, 14, 4);
  spot.target.position.set(0, 3, 0);
  ctx.root.add(spot, spot.target);
  let dropT = 0;
  return {
    update(dt) {
      dropT += dt;
      const champ = ctx.show().champion;
      const p = champ ? ctx.players.get(champ) : undefined;
      if (!p) {
        crown.visible = false;
        return;
      }
      crown.visible = true;
      const fall = Math.max(0, 6 - dropT * 2.2);
      crown.position.set(p.pos.x, p.pos.y + 1.55 + fall, p.pos.z);
      crown.rotation.y += dt * 1.5;
    },
    playerIcon(id) {
      const pod = ctx.show().podium || [];
      return ['🥇', '🥈', '🥉'][pod.indexOf(id)];
    },
  };
};
