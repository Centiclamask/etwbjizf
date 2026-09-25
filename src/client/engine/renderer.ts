import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Assets } from './assets';
import { DOME_FS, DOME_VS, PLANET_FS, PLANET_VS, RING_FS, RING_VS, STAR_FS, STAR_VS } from './shaders';

export type Quality = 'low' | 'medium' | 'high';

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  skyGroup = new THREE.Group();
  planet: THREE.Mesh;
  private dome: THREE.Mesh;
  private starMat: THREE.ShaderMaterial;
  private planetMat: THREE.ShaderMaterial;
  private domeMat: THREE.ShaderMaterial;
  private pmrem: THREE.PMREMGenerator;
  private skyTex: THREE.Texture | null = null;
  private skyId = '';
  quality: Quality;
  time = 0;
  width = 1;
  height = 1;
  darkness = 0;
  onResize?: () => void;

  constructor(
    public canvas: HTMLCanvasElement,
    quality: Quality,
  ) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    this.camera.position.set(0, 8, 16);
    this.scene.add(this.camera);

    this.hemi = new THREE.HemisphereLight(0xb9a8ff, 0x2a0e5c, 1.1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0f8, 1.9);
    this.sun.position.set(30, 60, 25);
    this.sun.castShadow = quality === 'high';
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -40;
    sc.right = 40;
    sc.top = 40;
    sc.bottom = -40;
    sc.near = 1;
    sc.far = 160;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;

    this.domeMat = new THREE.ShaderMaterial({ vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, uniforms: { time: { value: 0 } } });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), this.domeMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.skyGroup.add(this.dome);

    const N = 2600;
    const pos = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 800;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(th) * s * r;
      pos[i * 3 + 1] = u * r;
      pos[i * 3 + 2] = Math.sin(th) * s * r;
      size[i] = Math.random() < 0.06 ? 3.2 + Math.random() * 2.5 : 1 + Math.random() * 1.6;
      phase[i] = Math.random() * 20;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    sg.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.starMat = new THREE.ShaderMaterial({ vertexShader: STAR_VS, fragmentShader: STAR_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: { value: 0 }, scale: { value: 1 } } });
    const stars = new THREE.Points(sg, this.starMat);
    stars.frustumCulled = false;
    this.skyGroup.add(stars);

    this.planetMat = new THREE.ShaderMaterial({ vertexShader: PLANET_VS, fragmentShader: PLANET_FS, uniforms: { time: { value: 0 } } });
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(170, 64, 48), this.planetMat);
    this.planet.position.set(-330, 70, -560);
    this.planet.rotation.z = 0.35;
    const ringMat = new THREE.ShaderMaterial({ vertexShader: RING_VS, fragmentShader: RING_FS, transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { inner: { value: 215 }, outer: { value: 330 } } });
    const ring = new THREE.Mesh(new THREE.RingGeometry(215, 330, 160, 1), ringMat);
    ring.rotation.x = -Math.PI / 2 + 0.32;
    this.planet.add(ring);
    this.skyGroup.add(this.planet);
    this.scene.add(this.skyGroup);

    this.scene.fog = new THREE.FogExp2(0x1a0840, 0.0055);
    this.setupComposer();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private setupComposer(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.quality === 'low') return;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.quality === 'high' ? 4 : 2 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // High threshold: only emissive neon (>1 in linear HDR) blooms, not the bright sky or lit surfaces.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.quality === 'high' ? 0.8 : 0.7, 0.5, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.renderer.shadowMap.enabled = q === 'high';
    this.sun.castShadow = q === 'high';
    this.setupComposer();
    this.resize();
  }

  setSky(id: string, assets: Assets): void {
    if (id === this.skyId) return;
    this.skyId = id;
    const url = assets.sky(id);
    if (!url) return;
    new THREE.TextureLoader().load(
      url,
      (tex) => {
        if (this.skyId !== id) return tex.dispose();
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        this.skyTex?.dispose();
        this.skyTex = tex;
        this.scene.background = tex;
        this.scene.backgroundIntensity = 0.42;
        this.dome.visible = false;
      },
      undefined,
      () => {},
    );
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w;
    this.height = h;
    const pr = Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 1.75 : this.quality === 'medium' ? 1.25 : 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
    this.starMat.uniforms.scale.value = pr * (h / 900);
    this.onResize?.();
  }

  /** Pixel scale for world-size point sprites. */
  pointScale(): number {
    return (this.height * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  setFog(density: number, color = 0x1a0840): void {
    const f = this.scene.fog as THREE.FogExp2;
    f.density = density;
    f.color.setHex(color);
  }

  render(dt: number): void {
    this.time += dt;
    this.domeMat.uniforms.time.value = this.time;
    this.starMat.uniforms.time.value = this.time;
    this.planetMat.uniforms.time.value = this.time;
    this.planet.rotation.y += dt * 0.01;
    this.skyGroup.position.copy(this.camera.position);
    const k = 1 - this.darkness * 0.85;
    this.hemi.intensity = 1.1 * k;
    this.sun.intensity = 1.9 * k;
    this.scene.environmentIntensity = 0.35 * k;
    this.scene.backgroundIntensity = (this.skyTex ? 0.42 : 1) * (1 - this.darkness * 0.7);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Keep the shadow camera around the action. */
  focusShadow(x: number, z: number): void {
    this.sun.position.set(x + 30, 60, z + 25);
    this.sun.target.position.set(x, 0, z);
  }
}

export function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) if (!x.userData?.shared) x.dispose();
  });
  obj.removeFromParent();
}
