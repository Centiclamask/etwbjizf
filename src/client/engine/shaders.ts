// GLSL for the sky dome, stars, gas giant «Жвачка» and its rings.

export const PLANET_VS = /* glsl */ `
varying vec3 vN; varying vec2 vUv;
void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

export const PLANET_FS = /* glsl */ `
uniform float time; varying vec3 vN; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
void main(){
  float lat = vUv.y;
  float w = noise(vec2(vUv.x*8.0 + time*0.01, lat*30.0))*0.9 + noise(vec2(vUv.x*22.0, lat*70.0))*0.35;
  float b = sin(lat*46.0 + w*2.6 + sin(vUv.x*6.2831*2.0 + time*0.03)*0.6)*0.5+0.5;
  vec3 c1 = vec3(1.0,0.55,0.85), c2 = vec3(0.78,0.36,1.0), c3 = vec3(1.0,0.78,0.92), c4 = vec3(0.55,0.2,0.75);
  vec3 col = mix(c1, c2, b);
  col = mix(col, c3, smoothstep(0.55, 1.0, sin(lat*13.0 + w)*0.5+0.5)*0.6);
  col = mix(col, c4, smoothstep(0.75, 1.0, noise(vec2(vUv.x*5.0, lat*9.0)))*0.5);
  vec2 spot = vec2(0.62, 0.42); float sd = length((vUv - spot) * vec2(2.0, 1.0));
  col = mix(col, vec3(1.0,0.35,0.55), smoothstep(0.08, 0.02, sd) * 0.8);
  float ndl = clamp(dot(vN, normalize(vec3(0.55, 0.35, 0.75))), 0.0, 1.0);
  float rim = pow(1.0 - clamp(dot(vN, vec3(0.0,0.0,1.0)), 0.0, 1.0), 2.5);
  gl_FragColor = vec4((col * (0.12 + 0.62*ndl) + vec3(1.0,0.45,0.95)*rim*0.45) * 0.8, 1.0);
}`;

export const RING_VS = /* glsl */ `
varying vec3 vP;
void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

export const RING_FS = /* glsl */ `
uniform float inner; uniform float outer; varying vec3 vP;
void main(){
  float r = length(vP.xy); float t = (r - inner) / (outer - inner);
  float bands = sin(t*90.0)*0.5+0.5; float bands2 = sin(t*23.0+1.3)*0.5+0.5;
  float a = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.85, t) * (0.25 + 0.55*bands*bands2);
  vec3 col = mix(vec3(1.0,0.75,0.9), vec3(0.6,0.95,1.0), bands2);
  gl_FragColor = vec4(col, a*0.85);
}`;

export const DOME_VS = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;

export const DOME_FS = /* glsl */ `
varying vec3 vDir; uniform float time;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 top = vec3(0.03,0.015,0.10), hor = vec3(0.22,0.07,0.38), bot = vec3(0.06,0.02,0.14);
  vec3 col = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, bot, pow(-h, 0.5));
  float n = fbm(d*2.2 + vec3(0.0, 0.0, time*0.004));
  float n2 = fbm(d*4.0 + 7.3);
  col += vec3(0.75,0.12,0.6) * smoothstep(0.5, 0.85, n) * 0.55;
  col += vec3(0.1,0.6,0.8) * smoothstep(0.55, 0.9, n2) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`;

export const STAR_VS = /* glsl */ `
attribute float size; attribute float phase; uniform float time; uniform float scale; varying float vB;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vB = 0.55 + 0.45*sin(time*2.0 + phase); gl_PointSize = size * scale; gl_Position = projectionMatrix * mv; }`;

export const STAR_FS = /* glsl */ `
varying float vB;
void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vec3(1.0, 0.95, 1.0) * vB * 1.6, a); }`;

export const PARTICLE_VS = /* glsl */ `
attribute float size; attribute float alpha; attribute vec3 pcolor; uniform float scale;
varying float vA; varying vec3 vC;
void main(){ vA = alpha; vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;

export const PARTICLE_FS = /* glsl */ `
uniform sampler2D map; varying float vA; varying vec3 vC;
void main(){ vec4 t = texture2D(map, gl_PointCoord); float a = t.a * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC * t.rgb, a); }`;
