// WebAudio engine: music (streamed, crossfaded), SFX (decoded buffers, optional 3D), host voice with ducking.

import type * as THREE from 'three';
import { hashStr } from '../../shared/rng';
import { VOICE_BY_ID } from '../../shared/voiceLines';
import type { Assets } from './assets';

export interface Volumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
}

export class AudioEngine {
  ctx: AudioContext;
  master: GainNode;
  musicBus: GainNode;
  duck: GainNode;
  sfxBus: GainNode;
  voiceBus: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private musicEls: { el: HTMLAudioElement; gain: GainNode }[] = [];
  private musicIdx = 0;
  musicId = '';
  private voiceQueue: string[] = [];
  private voiceBusy = false;
  private voiceSrc: AudioBufferSourceNode | null = null;
  onSubtitle?: (text: string, lineId: string, durMs: number) => void;
  onVoiceLevel?: (level: number) => void;
  private analyser: AnalyserNode;
  private anaBuf: Uint8Array<ArrayBuffer>;
  private lastSfx = new Map<string, number>();
  vol: Volumes = { master: 0.8, music: 0.55, sfx: 0.8, voice: 0.9 };

  constructor(private assets: Assets) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.musicBus = this.ctx.createGain();
    this.duck = this.ctx.createGain();
    this.musicBus.connect(this.duck).connect(this.master);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.voiceBus = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.anaBuf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    this.voiceBus.connect(this.analyser);
    this.voiceBus.connect(this.master);
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      const src = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.musicBus);
      this.musicEls.push({ el, gain });
    }
    this.applyVolumes();
  }

  unlock(): void {
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  setVolumes(v: Partial<Volumes>): void {
    Object.assign(this.vol, v);
    this.applyVolumes();
  }
  private applyVolumes(): void {
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.voiceBus.gain.setTargetAtTime(this.vol.voice, t, 0.05);
  }

  private buffer(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((ab) => this.ctx.decodeAudioData(ab))
        .catch(() => null);
      this.buffers.set(url, p);
    }
    return p;
  }

  preload(ids: string[]): void {
    for (const id of ids) {
      const u = this.assets.sfx(id);
      if (u) this.buffer(u);
    }
  }

  updateListener(cam: THREE.Camera): void {
    const l = this.ctx.listener;
    const p = cam.position;
    const m = cam.matrixWorld.elements;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(-m[8], t, 0.02);
      l.forwardY.setTargetAtTime(-m[9], t, 0.02);
      l.forwardZ.setTargetAtTime(-m[10], t, 0.02);
      l.upX.setTargetAtTime(m[4], t, 0.02);
      l.upY.setTargetAtTime(m[5], t, 0.02);
      l.upZ.setTargetAtTime(m[6], t, 0.02);
    } else {
      l.setPosition(p.x, p.y, p.z);
    }
  }

  /** Play a sound effect by id. pos → spatialized. */
  sfx(id: string, o: { pos?: { x: number; y: number; z: number }; vol?: number; rate?: number; detune?: number; minGap?: number } = {}): void {
    if (this.ctx.state !== 'running') return;
    const now = performance.now();
    const gap = o.minGap ?? 40;
    if (now - (this.lastSfx.get(id) || 0) < gap) return;
    this.lastSfx.set(id, now);
    const url = this.assets.sfx(id);
    const out = this.spatial(o.pos, o.vol ?? 1);
    if (!url) {
      this.synth(id, out);
      return;
    }
    this.buffer(url).then((buf) => {
      if (!buf) return this.synth(id, out);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * 0.06);
      if (o.detune) src.detune.value = o.detune;
      src.connect(out);
      src.start();
    });
  }

  private spatial(pos: { x: number; y: number; z: number } | undefined, vol: number): AudioNode {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 5;
      p.maxDistance = 80;
      p.rolloffFactor = 1.1;
      if (p.positionX) {
        p.positionX.value = pos.x;
        p.positionY.value = pos.y;
        p.positionZ.value = pos.z;
      } else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(p).connect(this.sfxBus);
    } else g.connect(this.sfxBus);
    return g;
  }

  /** Fallback blip so every action still has feedback without assets. */
  private synth(id: string, out: AudioNode): void {
    const h = hashStr(id);
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = (['sine', 'triangle', 'square', 'sawtooth'] as OscillatorType[])[h % 4];
    const f = 220 + (h % 600);
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * (h & 1 ? 1.8 : 0.5), t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.2);
  }

  music(id: string, fade = 1.2): void {
    if (id === this.musicId) return;
    const url = this.assets.music(id);
    this.musicId = id;
    const t = this.ctx.currentTime;
    const cur = this.musicEls[this.musicIdx];
    cur.gain.gain.cancelScheduledValues(t);
    cur.gain.gain.setTargetAtTime(0, t, fade / 3);
    const old = cur.el;
    setTimeout(() => {
      if (this.musicEls[this.musicIdx].el !== old) old.pause();
    }, fade * 1000 + 200);
    if (!url) return;
    this.musicIdx = 1 - this.musicIdx;
    const nxt = this.musicEls[this.musicIdx];
    nxt.el.src = url;
    nxt.el.currentTime = 0;
    nxt.el.play().catch(() => {});
    nxt.gain.gain.cancelScheduledValues(t);
    nxt.gain.gain.setValueAtTime(0, t);
    nxt.gain.gain.setTargetAtTime(1, t, fade / 3);
  }

  stopMusic(): void {
    this.music('__none__');
  }

  /** Short non-looping music sting (jingles) over the current music. */
  jingle(id: string, vol = 0.9): void {
    const url = this.assets.music(id);
    if (!url || this.ctx.state !== 'running') return;
    this.buffer(url).then((buf) => {
      if (!buf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(this.musicBus);
      this.duckFor(buf.duration * 1000, 0.3);
      src.start();
    });
  }

  private duckFor(ms: number, level: number): void {
    const t = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(level, t, 0.08);
    this.duck.gain.setTargetAtTime(1, t + ms / 1000, 0.35);
  }

  /** Host voice line (queued, ducks music, subtitles). */
  voice(lineId: string, priority = false): void {
    if (priority) {
      this.voiceQueue = [lineId];
      this.voiceSrc?.stop();
    } else if (this.voiceQueue.length < 3) this.voiceQueue.push(lineId);
    if (!this.voiceBusy) this.nextVoice();
  }

  private nextVoice(): void {
    const id = this.voiceQueue.shift();
    if (!id) {
      this.voiceBusy = false;
      return;
    }
    this.voiceBusy = true;
    const text = VOICE_BY_ID[id]?.text || '';
    const url = this.assets.voice(id);
    const done = () => {
      this.voiceSrc = null;
      setTimeout(() => this.nextVoice(), 120);
    };
    if (url && this.ctx.state === 'running') {
      this.buffer(url).then((buf) => {
        if (!buf) return this.speakFallback(text, id, done);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.voiceBus);
        src.onended = done;
        this.voiceSrc = src;
        this.duckFor(buf.duration * 1000, 0.4);
        this.onSubtitle?.(text, id, buf.duration * 1000 + 600);
        src.start();
      });
    } else this.speakFallback(text, id, done);
  }

  private speakFallback(text: string, id: string, done: () => void): void {
    const dur = 900 + text.length * 55;
    this.onSubtitle?.(text, id, dur + 400);
    const synth = window.speechSynthesis;
    if (!synth || !text || this.vol.voice <= 0.01) {
      setTimeout(done, dur);
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ru-RU';
      u.rate = 1.08;
      u.pitch = 0.75;
      u.volume = this.vol.voice * this.vol.master;
      const ru = synth.getVoices().find((v) => v.lang?.startsWith('ru'));
      if (ru) u.voice = ru;
      let finished = false;
      const fin = () => {
        if (!finished) {
          finished = true;
          done();
        }
      };
      u.onend = fin;
      u.onerror = fin;
      setTimeout(fin, dur + 2500);
      synth.speak(u);
    } catch {
      setTimeout(done, dur);
    }
  }

  /** 0..1 loudness of the current voice line (for talking-head animation). */
  voiceLevel(): number {
    if (!this.voiceSrc) return 0;
    this.analyser.getByteTimeDomainData(this.anaBuf);
    let sum = 0;
    for (let i = 0; i < this.anaBuf.length; i++) {
      const v = (this.anaBuf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.anaBuf.length) * 4);
  }

  get speaking(): boolean {
    return this.voiceBusy;
  }
}
