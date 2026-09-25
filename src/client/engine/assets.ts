// Asset manifests (produced by ART/SOUND/VIDEO pipelines) + cached texture loading with graceful fallbacks.

import * as THREE from 'three';

export interface ImgManifest {
  covers?: Record<string, string>;
  mutators?: Record<string, string>;
  host?: Record<string, string>;
  posters?: { id: string; file: string; brand: string; slogan: string }[];
  bg?: Record<string, string>;
  stickers?: Record<string, string>;
  achievements?: Record<string, string>;
  concept?: { file: string; caption: string }[];
  plyuh?: string[];
  ui?: Record<string, string>;
  sky?: Record<string, string>;
  tex?: Record<string, string>;
  patterns?: Record<string, string>;
}
export interface AudioManifest {
  music?: Record<string, { file: string; bpm?: number; loop?: boolean; duration?: number }>;
  sfx?: Record<string, string>;
  voice?: Record<string, { file: string; duration?: number } | string>;
}
export interface VideoEntry {
  id: string;
  file: string;
  poster?: string;
  tags?: string[];
  duration?: number;
}
export interface VideoManifest {
  intro?: string;
  trailer?: string;
  jumbotron?: VideoEntry[];
  cutscenes?: Record<string, { file: string; poster?: string; duration?: number } | string>;
}

const IMG = '/assets/img/';
const AUD = '/assets/audio/';
const VID = '/assets/video/';

async function fetchJson<T>(url: string): Promise<T> {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return {} as T;
    return (await r.json()) as T;
  } catch {
    return {} as T;
  }
}

export class Assets {
  img: ImgManifest = {};
  audio: AudioManifest = {};
  video: VideoManifest = {};
  private tex = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();

  async load(): Promise<void> {
    const [img, audio, video] = await Promise.all([
      fetchJson<ImgManifest>(`${IMG}manifest.json`),
      fetchJson<AudioManifest>(`${AUD}manifest.json`),
      fetchJson<VideoManifest>(`${VID}manifest.json`),
    ]);
    this.img = img || {};
    this.audio = audio || {};
    this.video = video || {};
  }

  private i(p?: string): string | undefined {
    return p ? IMG + p : undefined;
  }
  cover(id: string) {
    return this.i(this.img.covers?.[id]);
  }
  mutator(id: string) {
    return this.i(this.img.mutators?.[id]);
  }
  sticker(id: string) {
    return this.i(this.img.stickers?.[id]);
  }
  host(mood: string) {
    return this.i(this.img.host?.[mood] || this.img.host?.happy);
  }
  bg(id?: string) {
    const bgs = this.img.bg || {};
    if (id && bgs[id]) return this.i(bgs[id]);
    const all = Object.values(bgs);
    return all.length ? this.i(all[Math.floor(Math.random() * all.length)]) : undefined;
  }
  ui(id: string) {
    return this.i(this.img.ui?.[id]);
  }
  sky(id: string) {
    return this.i(this.img.sky?.[id] || Object.values(this.img.sky || {})[0]);
  }
  texUrl(id: string) {
    return this.i(this.img.tex?.[id]);
  }
  pattern(id: string) {
    return this.i(this.img.patterns?.[id]);
  }
  achievement(id: string) {
    return this.i(this.img.achievements?.[id]);
  }
  posters() {
    return (this.img.posters || []).map((p) => ({ ...p, url: IMG + p.file }));
  }
  concepts() {
    return (this.img.concept || []).map((c) => ({ ...c, url: IMG + c.file }));
  }
  plyuhs() {
    return (this.img.plyuh || []).map((f) => IMG + f);
  }

  music(id: string) {
    const m = this.audio.music?.[id];
    return m ? AUD + m.file : undefined;
  }
  sfx(id: string) {
    const s = this.audio.sfx?.[id];
    return s ? AUD + s : undefined;
  }
  voice(id: string) {
    const v = this.audio.voice?.[id];
    if (!v) return undefined;
    return AUD + (typeof v === 'string' ? v : v.file);
  }

  videoUrl(p?: string) {
    return p ? VID + p : undefined;
  }
  intro() {
    return this.videoUrl(this.video.intro);
  }
  trailer() {
    return this.videoUrl(this.video.trailer);
  }
  jumbotron(tag?: string): VideoEntry[] {
    const all = this.video.jumbotron || [];
    const list = tag ? all.filter((v) => v.tags?.includes(tag)) : all;
    return list.map((v) => ({ ...v, file: VID + v.file, poster: v.poster ? VID + v.poster : undefined }));
  }
  cutscene(id: string) {
    const c = this.video.cutscenes?.[id];
    if (!c) return undefined;
    return VID + (typeof c === 'string' ? c : c.file);
  }

  /** Cached texture; returns a texture immediately (image fills in when loaded). */
  texture(url: string | undefined, o: { srgb?: boolean; repeat?: number } = {}): THREE.Texture | null {
    if (!url) return null;
    const key = `${url}|${o.srgb !== false}|${o.repeat || 0}`;
    let t = this.tex.get(key);
    if (!t) {
      t = this.loader.load(url, undefined, undefined, () => {});
      if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
      if (o.repeat) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(o.repeat, o.repeat);
      }
      t.anisotropy = 4;
      this.tex.set(key, t);
    }
    return t;
  }
}

export const assets = new Assets();
