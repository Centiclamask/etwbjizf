import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../../shared/math';
import type { Input } from './input';

export type CamMode = 'follow' | 'path' | 'orbit' | 'fixed';

export class CameraRig {
  yaw = 0;
  pitch = 0.38;
  dist = 9.5;
  mode: CamMode = 'orbit';
  target = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private look = new THREE.Vector3();
  private shakeAmt = 0;
  shakeEnabled = true;
  path: { from: THREE.Vector3; to: THREE.Vector3; look: THREE.Vector3; start: number; dur: number } | null = null;
  orbitCenter = new THREE.Vector3();
  orbitRadius = 20;
  orbitHeight = 10;
  fixedPos = new THREE.Vector3();
  fixedLook = new THREE.Vector3();
  private orbitA = 0;
  mirror = false;

  constructor(public cam: THREE.PerspectiveCamera) {}

  shake(a: number): void {
    if (this.shakeEnabled) this.shakeAmt = Math.min(1.2, this.shakeAmt + a);
  }

  setPath(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }, dur: number): void {
    this.mode = 'path';
    this.path = { from: new THREE.Vector3(from.x, from.y, from.z), to: new THREE.Vector3(to.x, to.y, to.z), look: new THREE.Vector3(look.x, look.y, look.z), start: performance.now(), dur };
  }
  setOrbit(center: { x: number; y: number; z: number }, radius: number, height: number): void {
    if (this.mode !== 'orbit') this.orbitA = Math.atan2(this.cam.position.x - center.x, this.cam.position.z - center.z);
    this.mode = 'orbit';
    this.orbitCenter.set(center.x, center.y, center.z);
    this.orbitRadius = radius;
    this.orbitHeight = height;
  }
  setFixed(pos: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }): void {
    this.mode = 'fixed';
    this.fixedPos.set(pos.x, pos.y, pos.z);
    this.fixedLook.set(look.x, look.y, look.z);
  }
  follow(): void {
    if (this.mode !== 'follow') {
      this.mode = 'follow';
      this.cur.copy(this.cam.position);
    }
  }

  handleInput(input: Input): void {
    const { dx, dy } = input.look();
    this.yaw -= this.mirror ? -dx : dx;
    this.pitch = clamp(this.pitch + dy, -0.35, 1.35);
    const w = input.wheelDelta();
    if (w) this.dist = clamp(this.dist + w * 0.9, 3.5, 20);
  }

  /** Camera-forward direction on XZ. */
  forward(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }

  update(dt: number, targetPos?: THREE.Vector3): void {
    const c = this.cam;
    if (this.mode === 'follow' && targetPos) {
      this.target.set(targetPos.x, targetPos.y + 1.1, targetPos.z);
      const cp = Math.cos(this.pitch);
      const wx = this.target.x + Math.sin(this.yaw) * cp * this.dist;
      const wy = this.target.y + Math.sin(this.pitch) * this.dist;
      const wz = this.target.z + Math.cos(this.yaw) * cp * this.dist;
      this.cur.set(damp(this.cur.x, wx, 18, dt), damp(this.cur.y, wy, 12, dt), damp(this.cur.z, wz, 18, dt));
      c.position.copy(this.cur);
      this.look.lerp(this.target, 1 - Math.exp(-20 * dt));
      c.lookAt(this.look);
    } else if (this.mode === 'path' && this.path) {
      const k = clamp((performance.now() - this.path.start) / this.path.dur, 0, 1);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      c.position.lerpVectors(this.path.from, this.path.to, e);
      c.lookAt(this.path.look);
      this.cur.copy(c.position);
      this.look.copy(this.path.look);
    } else if (this.mode === 'orbit') {
      this.orbitA += dt * 0.18;
      const want = new THREE.Vector3(
        this.orbitCenter.x + Math.sin(this.orbitA) * this.orbitRadius,
        this.orbitCenter.y + this.orbitHeight,
        this.orbitCenter.z + Math.cos(this.orbitA) * this.orbitRadius,
      );
      c.position.lerp(want, 1 - Math.exp(-3 * dt));
      this.look.lerp(this.orbitCenter, 1 - Math.exp(-4 * dt));
      c.lookAt(this.look);
      this.cur.copy(c.position);
      this.yaw = dampAngle(this.yaw, this.orbitA, 2, dt);
    } else if (this.mode === 'fixed') {
      c.position.lerp(this.fixedPos, 1 - Math.exp(-3 * dt));
      this.look.lerp(this.fixedLook, 1 - Math.exp(-4 * dt));
      c.lookAt(this.look);
      this.cur.copy(c.position);
    }
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt * 0.35;
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
      c.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt *= Math.exp(-7 * dt);
    }
  }
}
