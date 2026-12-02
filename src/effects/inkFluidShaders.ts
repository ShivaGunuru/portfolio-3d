/**
 * GLSL for the Contact ink fluid (`InkFluid.tsx`): a stable-fluids solver
 * (vorticity confinement, Jacobi pressure, semi-Lagrangian velocity and
 * MacCormack dye advection) plus a display pass. GLSL ES 1.0, so one source
 * runs on WebGL 1 and 2. Targets are half-float, never packed bytes: without
 * half-float render targets the component draws nothing.
 *
 * No colour lives here: the display pass takes its ink colours as uniforms
 * read from the CSS custom properties at runtime.
 */

export const VERTEX = `
attribute vec2 aPos;
uniform vec2 uTexel;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
void main(){
  vUv = aPos * 0.5 + 0.5;
  vL = vUv - vec2(uTexel.x, 0.0); vR = vUv + vec2(uTexel.x, 0.0);
  vT = vUv + vec2(0.0, uTexel.y); vB = vUv - vec2(0.0, uTexel.y);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

/**
 * Shared fragment prelude. `manual` swaps in hand-rolled bilinear sampling
 * for WebGL 1 devices that can render half floats but not filter them.
 */
export function fragmentPrefix(manual: boolean): string {
  return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
precision mediump sampler2D;
#define MANUAL ${manual ? 1 : 0}
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
vec4 samp(sampler2D s, vec2 uv, vec2 ts){
#if MANUAL
  vec2 st = uv / ts - 0.5; vec2 i = floor(st); vec2 f = fract(st);
  vec4 a = texture2D(s, (i + vec2(0.5, 0.5)) * ts);
  vec4 b = texture2D(s, (i + vec2(1.5, 0.5)) * ts);
  vec4 c = texture2D(s, (i + vec2(0.5, 1.5)) * ts);
  vec4 d = texture2D(s, (i + vec2(1.5, 1.5)) * ts);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
#else
  return texture2D(s, uv);
#endif
}
`
}

export const FRAGMENTS = {
  /** Gaussian splat: mixes toward a velocity (uBlend > 0) or adds dye. */
  splat: `
uniform sampler2D uTarget; uniform float uAspect; uniform float uRadius; uniform float uBlend;
uniform vec2 uPoint; uniform vec3 uValue;
void main(){
  vec3 b = texture2D(uTarget, vUv).xyz;
  vec2 p = vUv - uPoint; p.x *= uAspect;
  float w = exp(-dot(p, p) / uRadius);
  vec3 r = uBlend > 0.0 ? mix(b, uValue, clamp(w * uBlend, 0.0, 1.0)) : min(b + uValue * w, vec3(6.0));
  gl_FragColor = vec4(r, 1.0);
}`,
  curl: `
uniform sampler2D uVelocity;
void main(){
  float L = texture2D(uVelocity, vL).y; float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x; float B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`,
  vorticity: `
uniform sampler2D uVelocity; uniform sampler2D uCurl; uniform float uCurlK; uniform float uDt;
void main(){
  float L = texture2D(uCurl, vL).x; float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x; float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 f = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  f /= length(f) + 0.0001; f *= uCurlK * C; f.y *= -1.0;
  vec2 v = texture2D(uVelocity, vUv).xy + f * uDt;
  gl_FragColor = vec4(clamp(v, -900.0, 900.0), 0.0, 1.0);
}`,
  /** Dense ink sinks; scroll drives a current up the middle and back down the sides. */
  forces: `
uniform sampler2D uVelocity; uniform sampler2D uDye; uniform float uDt; uniform float uScroll; uniform float uTime; uniform float uBuoy;
void main(){
  vec2 v = texture2D(uVelocity, vUv).xy;
  float d = min(0.2 * (texture2D(uDye, vUv).r + texture2D(uDye, vL).r + texture2D(uDye, vR).r + texture2D(uDye, vT).r + texture2D(uDye, vB).r), 2.0);
  v.y -= uBuoy * d * smoothstep(0.0, 0.35, vUv.y) * uDt;
  float x = vUv.x + 0.07 * sin(uTime * 0.35 + vUv.y * 4.0);
  float lane = cos(6.2831853 * (x - 0.5));
  float band = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
  v.y += uScroll * lane * band * uDt;
  gl_FragColor = vec4(v, 0.0, 1.0);
}`,
  divergence: `
uniform sampler2D uVelocity;
void main(){
  float L = texture2D(uVelocity, vL).x; float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y; float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) L = -C.x; if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y; if (vB.y < 0.0) B = -C.y;
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`,
  scale: `
uniform sampler2D uTex; uniform float uValue;
void main(){ gl_FragColor = texture2D(uTex, vUv) * uValue; }`,
  pressure: `
uniform sampler2D uPressure; uniform sampler2D uDivergence;
void main(){
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  float d = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - d) * 0.25, 0.0, 0.0, 1.0);
}`,
  gradient: `
uniform sampler2D uPressure; uniform sampler2D uVelocity;
void main(){
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  vec2 v = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(v, 0.0, 1.0);
}`,
  advect: `
uniform sampler2D uVelocity; uniform sampler2D uSource;
uniform vec2 uVelTexel; uniform vec2 uSrcTexel; uniform float uDt; uniform float uDiss;
void main(){
  vec2 vel = samp(uVelocity, vUv, uVelTexel).xy;
  vec2 coord = vUv - uDt * vel * uVelTexel;
  gl_FragColor = samp(uSource, coord, uSrcTexel) / (1.0 + uDiss * uDt);
}`,
  /** MacCormack correction, clamped to the source neighbourhood so it adds no new extremes. */
  maccormack: `
uniform sampler2D uVelocity; uniform sampler2D uSource; uniform sampler2D uHat; uniform sampler2D uBar;
uniform vec2 uVelTexel; uniform vec2 uSrcTexel; uniform float uDt; uniform float uDiss;
void main(){
  vec2 vel = samp(uVelocity, vUv, uVelTexel).xy;
  vec2 coord = vUv - uDt * vel * uVelTexel;
  vec2 i = floor(coord / uSrcTexel - 0.5);
  vec4 a = texture2D(uSource, (i + vec2(0.5, 0.5)) * uSrcTexel);
  vec4 b = texture2D(uSource, (i + vec2(1.5, 0.5)) * uSrcTexel);
  vec4 c = texture2D(uSource, (i + vec2(0.5, 1.5)) * uSrcTexel);
  vec4 d = texture2D(uSource, (i + vec2(1.5, 1.5)) * uSrcTexel);
  vec4 mn = min(min(a, b), min(c, d)); vec4 mx = max(max(a, b), max(c, d));
  vec4 r = texture2D(uHat, vUv) + 0.5 * (texture2D(uSource, vUv) - texture2D(uBar, vUv));
  r = clamp(r, mn, mx) / (1.0 + uDiss * uDt);
  gl_FragColor = max(r, vec4(0.0));
}`,
  /**
   * Ink for a `mix-blend-mode: difference` canvas: black where there is no
   * ink (difference with black changes nothing), the ink colour where there
   * is. uInk is the complement of the text colour, so on the white section
   * dense ink reads as that colour and text over it inverts to light.
   */
  display: `
uniform sampler2D uDye; uniform vec2 uDyeTexel; uniform float uClear; uniform float uPx;
uniform vec3 uInk; uniform vec3 uWisp;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float dye(vec2 uv){ return max(samp(uDye, uv, uDyeTexel).r, 0.0); }
void main(){
  float d = dye(vUv);
  vec2 o = uDyeTexel * 1.5;
  float gx = dye(vUv + vec2(o.x, 0.0)) - dye(vUv - vec2(o.x, 0.0));
  float gy = dye(vUv + vec2(0.0, o.y)) - dye(vUv - vec2(0.0, o.y));
  d *= 1.0 - 0.3 * uClear;
  float ink = 1.0 - exp(-3.0 * d);
  ink = mix(ink, ink * ink * (3.0 - 2.0 * ink), 0.45);
  float edge = clamp(length(vec2(gx, gy)) * 0.9, 0.0, 0.14) * smoothstep(0.02, 0.22, d);
  ink += (1.0 - ink) * edge;
  vec2 px = gl_FragCoord.xy / uPx;
  float paper = vnoise(px * 0.11) * 0.6 + vnoise(px * 0.37 + 17.0) * 0.4;
  float fine = hash(floor(px));
  float mid = ink * (1.0 - ink) * 4.0;
  ink = clamp(ink + (paper - 0.5) * 0.12 * mid + (fine - 0.5) * 0.045 * ink, 0.0, 1.0);
  float wisp = smoothstep(0.003, 0.03, d) * (1.0 - smoothstep(0.03, 0.16, d));
  vec3 col = mix(uInk, uWisp, wisp * (0.45 + 0.35 * uClear));
  vec2 e = min(vUv, 1.0 - vUv);
  float m = smoothstep(0.0, 0.03, e.x) * smoothstep(0.0, 0.04, e.y);
  gl_FragColor = vec4(col * ink * m, 1.0);
}`,
} as const

export type ProgramName = keyof typeof FRAGMENTS

export const UNIFORMS: Record<ProgramName, readonly string[]> = {
  splat: ['uTarget', 'uAspect', 'uRadius', 'uBlend', 'uPoint', 'uValue'],
  curl: ['uTexel', 'uVelocity'],
  vorticity: ['uTexel', 'uVelocity', 'uCurl', 'uCurlK', 'uDt'],
  forces: ['uTexel', 'uVelocity', 'uDye', 'uDt', 'uScroll', 'uTime', 'uBuoy'],
  divergence: ['uTexel', 'uVelocity'],
  scale: ['uTex', 'uValue'],
  pressure: ['uTexel', 'uPressure', 'uDivergence'],
  gradient: ['uTexel', 'uPressure', 'uVelocity'],
  advect: ['uVelocity', 'uSource', 'uVelTexel', 'uSrcTexel', 'uDt', 'uDiss'],
  maccormack: ['uVelocity', 'uSource', 'uHat', 'uBar', 'uVelTexel', 'uSrcTexel', 'uDt', 'uDiss'],
  display: ['uDye', 'uDyeTexel', 'uClear', 'uPx', 'uInk', 'uWisp'],
}
