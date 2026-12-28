import React, { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { OrbAgentState } from "@/types/voice";

export type { OrbAgentState };

/**
 * Prism Veil (Thin-Film Iridescence) — "Oil Slick Reverie" preset
 * Ported from @lumaform/orb (https://orb.lumaform.xyz) and extended with
 * real-time voice-reactive audio feature extraction (volume, bass/mid/treble
 * vocal bands, spectral centroid tone, and syllable onset ripples).
 *
 * MIT License — Copyright (c) 2026 Ahmet Bektes
 * Source: packages/orb/src/engines/prism-veil-engine.js,
 *         packages/orb/src/core/halo-shell.js,
 *         packages/studio/src/presets/flow.js ("Oil Slick Reverie")
 */

export const OIL_SLICK_REVERIE_DEFAULTS = {
  color1: "#2dd4bf",
  color2: "#7c3aed",
  rimColor: "#eef2ff",
  radius: 2.12,
  edgeFade: 0.18,
  octaves: 5,
  filmThickness: 1.6,
  filmFrequency: 1.0,
  iridStrength: 0.75,
  sheen: 0.6,
  contrast: 1.1,
  glow: 1.0,
  haloStrength: 0.24,
  warpDepth: 1.35,
  driftSpin: 0.18,
  counterSpin: -0.11,
  breatheRate: 0.4,
  breatheAmp: 0.055,
  exposure: 1.05,
} as const;

export interface OrbProps {
  colors?: [string, string];
  colorsRef?: React.MutableRefObject<[string, string]>;
  rimColor?: string;
  seed?: number;
  agentState?: OrbAgentState;
  volumeMode?: "auto" | "manual";
  manualInput?: number;
  manualOutput?: number;
  getInputVolume?: () => number;
  getOutputVolume?: () => number;
  getInputByteFrequencyData?: () => Uint8Array | undefined;
  getOutputByteFrequencyData?: () => Uint8Array | undefined;
  vadScore?: number;
  isMuted?: boolean;
  isTextOnly?: boolean;
  interrupted?: boolean;
  className?: string;
}

interface SpectralFeatures {
  energy: number;
  bass: number;
  mid: number;
  treble: number;
  centroid: number;
  hasSignal: boolean;
}

const ZERO_FEATURES: SpectralFeatures = {
  energy: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  centroid: 0.45,
  hasSignal: false,
};

/**
 * Extracts perceptual vocal energy, bass/mid/treble bands, and spectral
 * centroid (tone brightness) from a byte FFT spectrum (typically 1024 bins).
 */
function extractSpectralFeatures(
  freqData: Uint8Array | undefined
): SpectralFeatures {
  if (!freqData || freqData.length < 16) return ZERO_FEATURES;
  const n = freqData.length;

  // Approximate voice bands for typical WebRTC 48kHz Nyquist (24kHz across N bins)
  const bassStart = Math.max(1, Math.floor(n * 0.003)); // ~70 Hz
  const bassEnd = Math.max(bassStart + 3, Math.floor(n * 0.018)); // ~430 Hz
  const midStart = bassEnd;
  const midEnd = Math.max(midStart + 8, Math.floor(n * 0.11)); // ~2.6 kHz
  const trebleStart = midEnd;
  const trebleEnd = Math.max(trebleStart + 12, Math.floor(n * 0.34)); // ~8.2 kHz

  let bassSum = 0;
  let midSum = 0;
  let trebleSum = 0;
  let weightedSum = 0;
  let totalWeight = 0;

  for (let i = bassStart; i < trebleEnd && i < n; i++) {
    const v = freqData[i] / 255;
    if (i < bassEnd) bassSum += v;
    else if (i < midEnd) midSum += v;
    else trebleSum += v;

    if (v > 0.03) {
      const freqNorm = (i - bassStart) / Math.max(1, trebleEnd - bassStart);
      weightedSum += freqNorm * v;
      totalWeight += v;
    }
  }

  const bassCount = Math.max(1, bassEnd - bassStart);
  const midCount = Math.max(1, midEnd - midStart);
  const trebleCount = Math.max(1, Math.min(trebleEnd, n) - trebleStart);

  const rawBass = bassSum / bassCount;
  const rawMid = midSum / midCount;
  const rawTreble = trebleSum / trebleCount;

  // Perceptual soft-gain curve so normal speaking volume feels vividly reactive
  const gain = (v: number, mult: number) =>
    Math.min(1, Math.pow(Math.max(0, v - 0.02), 0.62) * mult);

  const bass = gain(rawBass, 1.45);
  const mid = gain(rawMid, 1.9);
  const treble = gain(rawTreble, 2.5);
  const energy = Math.min(1, bass * 0.42 + mid * 0.43 + treble * 0.25);

  const rawCentroid = totalWeight > 0.05 ? weightedSum / totalWeight : 0.42;
  // Map typical vocal centroid range [0.06..0.58] onto [0..1]
  const centroid = Math.min(1, Math.max(0, (rawCentroid - 0.05) / 0.52));

  return {
    energy,
    bass,
    mid,
    treble,
    centroid,
    hasSignal: energy > 0.03 || totalWeight > 0.25,
  };
}

function splitmix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return ((t = t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexToLinearRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return [
      srgbChannelToLinear(0x2d / 255),
      srgbChannelToLinear(0xd4 / 255),
      srgbChannelToLinear(0xbf / 255),
    ];
  }
  return [
    srgbChannelToLinear(((num >> 16) & 255) / 255),
    srgbChannelToLinear(((num >> 8) & 255) / 255),
    srgbChannelToLinear((num & 255) / 255),
  ];
}

function smoothFollow(
  cur: number,
  target: number,
  dt: number,
  attackRate: number,
  releaseRate: number
): number {
  const rate = target > cur ? attackRate : releaseRate;
  return cur + (target - cur) * Math.min(1, dt * rate);
}

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// Voice-reactive Prism Veil fragment shader with harmonic silhouette warping,
// traveling surface ripples, tone-shifted iridescence, and reactive halo shell.
const FRAGMENT_SHADER = `
precision highp float;

varying vec2 v_uv;

uniform float u_drift_phase;
uniform float u_counter_phase;
uniform float u_shift_phase;
uniform float u_dither_phase;
uniform float u_ripple_phase;
uniform float u_pulse;
uniform float u_bass;
uniform float u_mid;
uniform float u_treble;
uniform float u_tone;
uniform float u_onset;
uniform float u_user_speaking;
uniform float u_agent_speaking;
uniform float u_interrupted;
uniform vec3 u_color1;
uniform vec3 u_color2;
uniform vec3 u_rim_color;
uniform float u_radius;
uniform float u_edge_fade;
uniform float u_octaves;
uniform float u_thickness;
uniform float u_frequency;
uniform float u_irid;
uniform float u_sheen;
uniform float u_contrast;
uniform float u_glow;
uniform float u_halo_strength;
uniform float u_warp_depth;
uniform float u_exposure;
uniform vec2 u_pointer;
uniform vec2 u_resolution;
uniform float u_opacity;

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1131);
  p3 += dot(p3, p3.zyx + 19.19);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(
      mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
      mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x),
      u.y),
    mix(
      mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
      mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x),
      u.y),
    u.z) * 2.0 - 1.0;
}

mat3 octaveTwist() {
  return mat3(
    0.36, 0.48, -0.8,
    -0.8, 0.60, 0.0,
    0.48, 0.64, 0.6);
}

float fbm(vec3 p, float octaves) {
  float sum = 0.0;
  float amp = 0.5;
  mat3 twist = octaveTwist();
  for (int i = 0; i < 6; i++) {
    if (float(i) >= octaves) break;
    sum += amp * vnoise(p);
    p = twist * p * 2.03;
    amp *= 0.52;
  }
  return sum;
}

vec3 toOklab(vec3 c) {
  c = max(c, vec3(0.0));
  float l = pow(max(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), 0.0), 1.0 / 3.0);
  float m = pow(max(dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), 0.0), 1.0 / 3.0);
  float s = pow(max(dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)), 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}

vec3 fromOklab(vec3 lab) {
  float l3 = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m3 = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s3 = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  float L = l3 * l3 * l3;
  float M = m3 * m3 * m3;
  float S = s3 * s3 * s3;
  return vec3(
    dot(vec3(L, M, S), vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(vec3(L, M, S), vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(vec3(L, M, S), vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}

vec3 oklabMix(vec3 a, vec3 b, float t) {
  return fromOklab(mix(toOklab(a), toOklab(b), clamp(t, 0.0, 1.0)));
}

vec2 intersectSphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(0.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec2 ndc = (v_uv - 0.5) * 2.0;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  if (aspect > 1.0) ndc.x *= aspect;
  else ndc.y /= max(aspect, 0.001);

  float energy = max(u_pulse, max(u_bass, max(u_mid, u_treble * 0.85)));
  float theta = atan(ndc.y, ndc.x);
  float screenR = length(ndc);

  // Subtle organic liquid silhouette deformation driven by voice bands & tone.
  float lobeLow = sin(theta * 3.0 + u_drift_phase * 2.6 + u_ripple_phase * 0.9) * u_bass * 0.068;
  float lobeMid = sin(theta * 5.0 - u_counter_phase * 3.4 + u_tone * 3.14159) * u_mid * 0.052;
  float lobeHigh = cos(theta * 8.0 + u_ripple_phase * 2.8) * u_treble * 0.028;
  float onsetWave = sin(theta * 2.0 - u_ripple_phase * 4.5) * u_onset * 0.045;
  float silhouetteWarp = (lobeLow + lobeMid + lobeHigh + onsetWave) * smoothstep(0.18, 0.95, screenR);

  // Camera slightly pulled back so loud vocal swells + halo never clip.
  vec3 ro = vec3(0.0, 0.0, 6.95);
  vec3 rd = normalize(vec3(ndc.x, ndc.y, -2.22));

  float radius = u_radius * (1.0 + u_bass * 0.085 + u_onset * 0.065 + silhouetteWarp);

  // Closest ray distance to origin in sphere radii (matches Lumaform halo-shell.js).
  float b = length(cross(-ro, rd)) / max(radius, 0.001);

  vec3 lin1 = max(u_color1, vec3(0.0));
  vec3 lin2 = max(u_color2, vec3(0.0));

  // Shift halo hue gently between emerald-aqua (user voice) and teal-violet (agent voice).
  vec3 userHaloTint = vec3(0.04, 0.82, 0.56);
  vec3 agentHaloTint = vec3(0.24, 0.55, 0.98);
  vec3 haloColor = oklabMix(lin1, userHaloTint, u_user_speaking * 0.65);
  haloColor = oklabMix(haloColor, agentHaloTint, u_agent_speaking * 0.35);
  // Tone brightness softly warms/cools the halo edge.
  haloColor = oklabMix(haloColor, vec3(0.62, 0.95, 1.0), u_tone * energy * 0.25);

  // Halo shell + reactive acoustic aura & onset shockwave ring outside sphere.
  float facing = sqrt(max(1.0 - pow(min(b, 1.0) / 1.03, 2.0), 0.0));
  float haloRim = pow(max(1.0 - facing, 0.0), 3.0) * (1.0 - smoothstep(0.82, 1.0, facing));
  float haloReach = 0.14 + u_bass * 0.08 + u_onset * 0.06;
  float out01 = clamp((b - 1.0) / haloReach, 0.0, 1.0);
  float haloFalloff = (1.0 - out01) * (1.0 - out01);
  float bloomOut = clamp((b - 0.98) / (0.24 + u_bass * 0.14), 0.0, 1.0);
  float bloomTail = pow(max(1.0 - bloomOut, 0.0), 2.6) * (0.22 + energy * 0.34);

  // Expanding outer soundwave pulse when user starts speaking or hits a loud syllable.
  float ringRadius = 1.0 + fract(u_ripple_phase * 0.42) * 0.26;
  float outerRing = exp(-pow((b - ringRadius) / 0.045, 2.0)) * (1.0 - smoothstep(1.0, 1.28, b)) * (u_onset * 0.65 + u_user_speaking * u_bass * 0.35);

  float haloAlpha = clamp(
    haloRim * haloFalloff * (u_halo_strength * (2.35 + energy * 1.45)) +
    bloomTail +
    outerRing,
    0.0,
    1.0
  );

  vec3 sphereCol = vec3(0.0);
  float edge = 0.0;

  vec2 hit = intersectSphere(ro, rd, radius);
  if (hit.y > 0.0) {
    vec3 p = normalize(ro + rd * hit.x);
    vec3 pole = normalize(vec3(
      u_pointer.x * 0.35 + sin(u_drift_phase * 1.4) * u_mid * 0.18,
      u_pointer.y * 0.35 + cos(u_counter_phase * 1.2) * u_bass * 0.14,
      1.0
    ));

    vec3 tX = normalize(cross(pole, vec3(0.0, 1.0, 0.0) + vec3(0.001)));
    vec3 tY = cross(pole, tX);
    vec3 domain = vec3(dot(p, tX), dot(p, tY), dot(p, pole)) * (2.1 - u_bass * 0.22);

    float ca = cos(u_drift_phase), sa = sin(u_drift_phase);
    vec3 layerA = vec3(
      domain.x * ca - domain.y * sa,
      domain.x * sa + domain.y * ca,
      domain.z);
    float cb = cos(u_counter_phase), sb = sin(u_counter_phase);
    vec3 layerB = vec3(
      domain.x * cb + domain.z * sb,
      domain.y,
      -domain.x * sb + domain.z * cb);

    float octaves = clamp(u_octaves, 2.0, 6.0);
    vec3 q = vec3(
      fbm(layerA, octaves),
      fbm(layerA + vec3(5.2, 1.3, 8.4), octaves),
      fbm(layerA + vec3(9.1, 4.7, 2.6), octaves));

    // Mid-band vowel energy & onsets deepen the oil-film swirling turbulence.
    float dynamicWarp = u_warp_depth + u_mid * 0.85 + u_onset * 0.42;
    vec3 filmDomain = layerB + dynamicWarp * q;

    // Traveling radial vocal ripple waves across the sphere surface.
    float radialDist = length(p.xy);
    float wavePhase = radialDist * (10.0 + u_tone * 6.0) - u_ripple_phase * 5.2;
    float rippleAmp = u_mid * 0.12 + u_onset * 0.22 + u_bass * 0.06;
    float ripple = sin(wavePhase) * rippleAmp;
    float rippleDx = cos(wavePhase) * (p.x / max(radialDist, 0.05)) * rippleAmp * 1.4;
    float rippleDy = cos(wavePhase) * (p.y / max(radialDist, 0.05)) * rippleAmp * 1.4;

    // Fine treble shimmer along the film heightfield.
    float shimmer = sin(dot(p.xy, vec2(19.0, -15.0)) + u_ripple_phase * 9.0) * u_treble * 0.065;

    // Film thickness field plus tangent-space gradient (first-order bump).
    float h0 = fbm(filmDomain, octaves) + ripple + shimmer;
    float eps = 0.09;
    float hx = fbm(filmDomain + tX * eps, octaves) + ripple + rippleDx + shimmer;
    float hy = fbm(filmDomain + tY * eps, octaves) + ripple + rippleDy + shimmer;

    float v = clamp((h0 * 0.75 + 0.5 - 0.5) * (u_contrast + energy * 0.35) + 0.5, 0.0, 1.0);

    // Thin-film cosine spectral sweep shifted live by vocal tone (pitch brightness).
    float toneThickness = u_thickness * (0.35 + 0.65 * v) + (u_tone - 0.5) * 0.75 * (0.3 + energy * 0.9);
    float toneFreq = u_frequency + u_tone * 0.32 * energy + u_onset * 0.18;
    vec3 irid = 0.5 + 0.5 * cos(
      6.2831853 * ((toneThickness * toneFreq + u_shift_phase) * vec3(1.0, 0.85, 0.7) + vec3(0.0, 0.33, 0.67))
    );
    irid = pow(max(irid, vec3(0.0)), vec3(1.25));

    // Blend vivid emerald-aqua highlight into base color when user speaks.
    vec3 activeC1 = oklabMix(lin1, vec3(0.05, 0.86, 0.62), u_user_speaking * 0.55);
    vec3 activeC2 = oklabMix(lin2, vec3(0.32, 0.18, 0.98), u_tone * energy * 0.35);
    vec3 base = oklabMix(activeC1, activeC2, v);

    float iridStrength = clamp(u_irid + energy * 0.28 + u_treble * 0.2, 0.0, 1.35);
    vec3 body = base * (1.0 - iridStrength * 0.45) + irid * base * (0.9 + iridStrength * 1.85);

    // Wet specular glint perturbed by both oil heightfield and live vocal ripples.
    float bump = 0.85 + u_mid * 0.55 + u_treble * 0.45 + u_onset * 0.35;
    vec3 n = normalize(p - (tX * (hx - h0) + tY * (hy - h0)) * bump * 2.25);

    // Key light drifts subtly with vocal tone so highlights glide as you speak.
    vec3 lightDir = normalize(vec3(
      0.55 - (u_tone - 0.5) * 0.35 * energy,
      0.65 + u_bass * 0.22,
      0.55
    ));
    float lambert = clamp(dot(n, lightDir), 0.0, 1.0);
    vec3 halfV = normalize(lightDir - rd);
    float specPow = mix(64.0, 34.0, clamp(u_treble * 0.9, 0.0, 1.0));
    float spec = pow(max(dot(n, halfV), 0.0), specPow) * (u_sheen + u_treble * 0.75 + u_onset * 0.45);
    float fresnel = pow(max(1.0 - clamp(dot(p, -rd), 0.0, 1.0), 0.0), 2.45 - energy * 0.4);
    float terminator = 0.3 + 0.7 * lambert;

    float lum = (0.22 + 0.78 * smoothstep(0.12, 0.88, v)) * (1.0 + energy * 0.32 + u_onset * 0.22);
    sphereCol = body * terminator * lum * u_glow * 0.64;
    sphereCol += vec3(1.0, 0.97, 0.94) * spec * 0.82;

    // Inner bright concentric pulse band when user hits a stressed syllable / onset.
    float innerRippleBand = exp(-pow((radialDist - (0.35 + fract(u_ripple_phase * 0.5) * 0.55)) / 0.14, 2.0));
    sphereCol += oklabMix(activeC1, vec3(0.95, 1.0, 1.0), 0.45) * innerRippleBand * (u_onset * 0.48 + u_user_speaking * u_mid * 0.22);

    vec3 reactiveRim = oklabMix(u_rim_color, haloColor, energy * 0.48);
    sphereCol += reactiveRim * fresnel * (0.34 + energy * 0.32);
    sphereCol += oklabMix(activeC1, activeC2, 0.5) * (u_pulse * 0.18 + u_user_speaking * u_bass * 0.14);

    if (u_interrupted > 0.001) {
      vec3 interruptTint = vec3(1.0, 0.22, 0.05);
      sphereCol = mix(sphereCol, interruptTint, u_interrupted * 0.42 * (0.45 + 0.55 * fresnel));
      haloColor = mix(haloColor, interruptTint, u_interrupted * 0.68);
    }

    float dither = hash13(vec3(gl_FragCoord.xy, u_dither_phase * 371.0));
    sphereCol += (dither - 0.5) * (1.0 / 255.0) * 3.0;

    float rimDist = 1.0 - fresnel;
    edge = smoothstep(0.0, max(u_edge_fade, 0.001), rimDist);
  }

  // Soft additive halo over the sphere edge and exact Porter-Duff compositing outside.
  vec3 linearSphere = max(sphereCol, vec3(0.0)) + haloColor * haloAlpha * 0.85;
  linearSphere += max(sphereCol - vec3(0.15), vec3(0.0)) * (0.28 + energy * 0.18);

  vec3 srgbSphere = linearToSrgb(acesToneMap(linearSphere * u_exposure * 1.18));
  vec3 srgbHalo = linearToSrgb(acesToneMap(haloColor * u_exposure * 1.28));

  float outAlpha = clamp(edge + haloAlpha * (1.0 - edge), 0.0, 1.0) * u_opacity;
  vec3 premul = (srgbSphere * edge + srgbHalo * haloAlpha * (1.0 - edge)) * u_opacity;
  gl_FragColor = vec4(clamp(premul, 0.0, outAlpha), outAlpha);
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function Orb({
  colors = [
    OIL_SLICK_REVERIE_DEFAULTS.color1,
    OIL_SLICK_REVERIE_DEFAULTS.color2,
  ],
  colorsRef,
  rimColor = OIL_SLICK_REVERIE_DEFAULTS.rimColor,
  seed,
  agentState = null,
  volumeMode = "auto",
  manualInput,
  manualOutput,
  getInputVolume,
  getOutputVolume,
  getInputByteFrequencyData,
  getOutputByteFrequencyData,
  vadScore = 0,
  isMuted = false,
  isTextOnly = false,
  interrupted = false,
  className,
}: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const stateRef = useRef<OrbAgentState>(agentState);
  const interruptedRef = useRef<boolean>(interrupted);
  const volumeModeRef = useRef(volumeMode);
  const manualInputRef = useRef(manualInput);
  const manualOutputRef = useRef(manualOutput);
  const getInputVolumeRef = useRef(getInputVolume);
  const getOutputVolumeRef = useRef(getOutputVolume);
  const getInputFreqRef = useRef(getInputByteFrequencyData);
  const getOutputFreqRef = useRef(getOutputByteFrequencyData);
  const vadScoreRef = useRef(vadScore);
  const isMutedRef = useRef(isMuted);
  const isTextOnlyRef = useRef(isTextOnly);
  const fallbackColorsRef = useRef<[string, string]>(colors);
  const rimColorRef = useRef<string>(rimColor);
  const pointerRef = useRef<[number, number]>([0, 0]);
  const targetPointerRef = useRef<[number, number]>([0, 0]);

  stateRef.current = agentState;
  interruptedRef.current = interrupted;
  volumeModeRef.current = volumeMode;
  manualInputRef.current = manualInput;
  manualOutputRef.current = manualOutput;
  getInputVolumeRef.current = getInputVolume;
  getOutputVolumeRef.current = getOutputVolume;
  getInputFreqRef.current = getInputByteFrequencyData;
  getOutputFreqRef.current = getOutputByteFrequencyData;
  vadScoreRef.current = vadScore;
  isMutedRef.current = isMuted;
  isTextOnlyRef.current = isTextOnly;
  fallbackColorsRef.current = colors;
  rimColorRef.current = rimColor;

  const phaseOffset = useMemo<number>(() => {
    const rng = splitmix32(seed ?? Math.floor(Math.random() * 100000));
    return rng() * Math.PI * 2;
  }, [seed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
    });

    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const vert = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vert || !frag) {
      setWebglFailed(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setWebglFailed(true);
      return;
    }

    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setWebglFailed(true);
      return;
    }

    gl.useProgram(program);

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uDriftPhase = gl.getUniformLocation(program, "u_drift_phase");
    const uCounterPhase = gl.getUniformLocation(program, "u_counter_phase");
    const uShiftPhase = gl.getUniformLocation(program, "u_shift_phase");
    const uDitherPhase = gl.getUniformLocation(program, "u_dither_phase");
    const uRipplePhase = gl.getUniformLocation(program, "u_ripple_phase");
    const uPulse = gl.getUniformLocation(program, "u_pulse");
    const uBass = gl.getUniformLocation(program, "u_bass");
    const uMid = gl.getUniformLocation(program, "u_mid");
    const uTreble = gl.getUniformLocation(program, "u_treble");
    const uTone = gl.getUniformLocation(program, "u_tone");
    const uOnset = gl.getUniformLocation(program, "u_onset");
    const uUserSpeaking = gl.getUniformLocation(program, "u_user_speaking");
    const uAgentSpeaking = gl.getUniformLocation(program, "u_agent_speaking");
    const uInterrupted = gl.getUniformLocation(program, "u_interrupted");
    const uColor1 = gl.getUniformLocation(program, "u_color1");
    const uColor2 = gl.getUniformLocation(program, "u_color2");
    const uRimColor = gl.getUniformLocation(program, "u_rim_color");
    const uRadius = gl.getUniformLocation(program, "u_radius");
    const uEdgeFade = gl.getUniformLocation(program, "u_edge_fade");
    const uOctaves = gl.getUniformLocation(program, "u_octaves");
    const uThickness = gl.getUniformLocation(program, "u_thickness");
    const uFrequency = gl.getUniformLocation(program, "u_frequency");
    const uIrid = gl.getUniformLocation(program, "u_irid");
    const uSheen = gl.getUniformLocation(program, "u_sheen");
    const uContrast = gl.getUniformLocation(program, "u_contrast");
    const uGlow = gl.getUniformLocation(program, "u_glow");
    const uHaloStrength = gl.getUniformLocation(program, "u_halo_strength");
    const uWarpDepth = gl.getUniformLocation(program, "u_warp_depth");
    const uExposure = gl.getUniformLocation(program, "u_exposure");
    const uPointer = gl.getUniformLocation(program, "u_pointer");
    const uResolution = gl.getUniformLocation(program, "u_resolution");
    const uOpacity = gl.getUniformLocation(program, "u_opacity");

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let animId = 0;
    let lastTs = performance.now();
    let driftPhase = phaseOffset;
    let counterPhase = -phaseOffset * 0.6;
    let shiftPhase = 0;
    let breathePhase = 0;
    let ditherPhase = 0;
    let ripplePhase = 0;

    let curInput = 0;
    let curOutput = 0;
    let curPulse = 0;
    let curBass = 0;
    let curMid = 0;
    let curTreble = 0;
    let curTone = 0.45;
    let curOnset = 0;
    let prevEnergy = 0;
    let curUserSpeaking = 0;
    let curAgentSpeaking = 0;
    let curOpacity = 0;
    let curInterrupt = 0;

    const initialColors = colorsRef?.current ?? fallbackColorsRef.current;
    let curC1 = hexToLinearRgb(initialColors[0]);
    let curC2 = hexToLinearRgb(initialColors[1]);
    let curRim = hexToLinearRgb(rimColorRef.current);

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : canvas.clientWidth;
      const h = parent ? parent.clientHeight : canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        canvas.width !== Math.round(w * dpr) ||
        canvas.height !== Math.round(h * dpr)
      ) {
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    resize();

    const TWO_PI = Math.PI * 2;
    const wrap = (v: number, period: number) => ((v % period) + period) % period;

    const frame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const activeState = stateRef.current;
      const muted = isMutedRef.current;
      const textOnly = isTextOnlyRef.current;

      let targetInput = 0;
      let targetOutput = 0;
      let targetBass = 0;
      let targetMid = 0;
      let targetTreble = 0;
      let targetTone = 0.45;
      let targetUserActive = 0;
      let targetAgentActive = 0;

      if (volumeModeRef.current === "manual") {
        targetInput = Math.min(1, Math.max(0, manualInputRef.current ?? 0));
        targetOutput = Math.min(1, Math.max(0, manualOutputRef.current ?? 0));
        targetBass = Math.max(targetInput, targetOutput) * 0.8;
        targetMid = Math.max(targetInput, targetOutput) * 0.9;
        targetTreble = Math.max(targetInput, targetOutput) * 0.5;
        targetUserActive = targetInput > 0.08 ? 1 : 0;
        targetAgentActive = targetOutput > 0.08 ? 1 : 0;
      } else if (!textOnly) {
        const rawInVol = muted ? 0 : Math.min(1, Math.max(0, getInputVolumeRef.current?.() ?? 0));
        const rawOutVol = Math.min(1, Math.max(0, getOutputVolumeRef.current?.() ?? 0));
        const vad = muted ? 0 : Math.min(1, Math.max(0, vadScoreRef.current ?? 0));

        // Real-time FFT spectral features (tone, bass, mid, treble, brightness)
        const inSpec = muted
          ? ZERO_FEATURES
          : extractSpectralFeatures(getInputFreqRef.current?.());
        const outSpec = extractSpectralFeatures(getOutputFreqRef.current?.());

        // Boost raw RMS volume with perceptual curve so quiet speech is clearly visible
        const boostedInVol = Math.min(1, Math.pow(Math.max(0, rawInVol), 0.6) * 1.45);
        const boostedOutVol = Math.min(1, Math.pow(Math.max(0, rawOutVol), 0.6) * 1.35);

        targetInput = Math.max(boostedInVol, inSpec.energy, vad > 0.35 ? vad * 0.65 : 0);
        targetOutput = Math.max(boostedOutVol, outSpec.energy);

        // Distinguish user vs agent speaker cleanly
        const agentSpeakingNow =
          activeState === "talking" || outSpec.hasSignal || boostedOutVol > 0.08;
        const userSpeakingNow =
          !muted &&
          (inSpec.hasSignal ||
            boostedInVol > 0.08 ||
            (vad > 0.38 && !agentSpeakingNow));

        if (userSpeakingNow && (!agentSpeakingNow || targetInput >= targetOutput * 0.85)) {
          targetUserActive = 1;
          targetAgentActive = agentSpeakingNow ? 0.35 : 0;
          targetBass = Math.max(inSpec.bass, targetInput * 0.72);
          targetMid = Math.max(inSpec.mid, targetInput * 0.82);
          targetTreble = Math.max(inSpec.treble, targetInput * 0.48);
          targetTone = inSpec.hasSignal ? inSpec.centroid : 0.48;
        } else if (agentSpeakingNow) {
          targetAgentActive = 1;
          targetUserActive = userSpeakingNow ? 0.35 : 0;
          if (outSpec.hasSignal || boostedOutVol > 0.05) {
            targetBass = Math.max(outSpec.bass, targetOutput * 0.7);
            targetMid = Math.max(outSpec.mid, targetOutput * 0.82);
            targetTreble = Math.max(outSpec.treble, targetOutput * 0.48);
            targetTone = outSpec.hasSignal ? outSpec.centroid : 0.56;
          } else {
            // Minimal fallback only if agent is talking with no live audio buffer yet
            targetOutput = 0.28 + 0.16 * Math.sin(now * 0.008);
            targetBass = targetOutput * 0.65;
            targetMid = targetOutput * 0.8;
            targetTreble = targetOutput * 0.4;
            targetTone = 0.5 + 0.2 * Math.sin(now * 0.003);
          }
        } else if (activeState === "thinking") {
          targetMid = 0.18 + 0.09 * Math.sin(now * 0.005);
          targetBass = 0.14 + 0.07 * Math.cos(now * 0.0042);
          targetTreble = 0.12;
          targetTone = 0.5 + 0.22 * Math.sin(now * 0.0022);
        }
      } else if (activeState === "thinking") {
        targetMid = 0.16 + 0.08 * Math.sin(now * 0.005);
        targetBass = 0.12;
        targetTone = 0.5 + 0.18 * Math.sin(now * 0.0024);
      }

      // Fast attack, graceful release for expressive syllable-synced motion
      curInput = smoothFollow(curInput, targetInput, dt, 18, 6.0);
      curOutput = smoothFollow(curOutput, targetOutput, dt, 18, 6.0);
      curBass = smoothFollow(curBass, targetBass, dt, 16, 5.2);
      curMid = smoothFollow(curMid, targetMid, dt, 15, 6.2);
      curTreble = smoothFollow(curTreble, targetTreble, dt, 20, 8.5);
      curTone = smoothFollow(curTone, targetTone, dt, 7.0, 4.0);
      curUserSpeaking = smoothFollow(curUserSpeaking, targetUserActive, dt, 12, 4.0);
      curAgentSpeaking = smoothFollow(curAgentSpeaking, targetAgentActive, dt, 12, 4.0);

      const curEnergy = Math.max(curInput, curOutput, curBass * 0.9, curMid * 0.9);
      const energyDelta = Math.max(0, curEnergy - prevEnergy);
      prevEnergy = curEnergy * 0.85 + prevEnergy * 0.15;

      // Trigger onset impulse on sudden syllable/voice energy spikes or barge-in
      const onsetImpulse = Math.min(
        1,
        Math.max(
          energyDelta > 0.04 ? (energyDelta - 0.03) * 5.2 : 0,
          interruptedRef.current ? 0.95 : 0
        )
      );
      curOnset = smoothFollow(curOnset, onsetImpulse, dt, 26, 4.2);

      const targetPulse = Math.min(1, curEnergy + curOnset * 0.45);
      curPulse = smoothFollow(curPulse, targetPulse, dt, 14, 5.5);

      curOpacity += (1 - curOpacity) * Math.min(1, dt * 3.5);
      curInterrupt +=
        ((interruptedRef.current ? 1 : 0) - curInterrupt) * Math.min(1, dt * 10);

      // Voice-driven motion speed: calm when quiet, lively and swirling as you speak
      const speedMult =
        1.0 +
        curMid * 2.8 +
        curBass * 1.1 +
        curOnset * 1.8 +
        (activeState === "thinking" ? 0.7 : 0);

      // Smooth pointer tilt
      const pLerp = Math.min(1, dt * 5);
      pointerRef.current = [
        pointerRef.current[0] +
          (targetPointerRef.current[0] - pointerRef.current[0]) * pLerp,
        pointerRef.current[1] +
          (targetPointerRef.current[1] - pointerRef.current[1]) * pLerp,
      ];

      // Smooth linear RGB transitions
      const targetPair = colorsRef?.current ?? fallbackColorsRef.current;
      const tC1 = hexToLinearRgb(targetPair[0]);
      const tC2 = hexToLinearRgb(targetPair[1]);
      const tRim = hexToLinearRgb(rimColorRef.current);
      const cLerp = Math.min(1, dt * 3.8);
      curC1 = [
        curC1[0] + (tC1[0] - curC1[0]) * cLerp,
        curC1[1] + (tC1[1] - curC1[1]) * cLerp,
        curC1[2] + (tC1[2] - curC1[2]) * cLerp,
      ];
      curC2 = [
        curC2[0] + (tC2[0] - curC2[0]) * cLerp,
        curC2[1] + (tC2[1] - curC2[1]) * cLerp,
        curC2[2] + (tC2[2] - curC2[2]) * cLerp,
      ];
      curRim = [
        curRim[0] + (tRim[0] - curRim[0]) * cLerp,
        curRim[1] + (tRim[1] - curRim[1]) * cLerp,
        curRim[2] + (tRim[2] - curRim[2]) * cLerp,
      ];

      // Wrapped phase clocks (mirrors Lumaform's createPhaseTracker discipline)
      driftPhase = wrap(
        driftPhase + dt * OIL_SLICK_REVERIE_DEFAULTS.driftSpin * speedMult,
        TWO_PI
      );
      counterPhase = wrap(
        counterPhase + dt * OIL_SLICK_REVERIE_DEFAULTS.counterSpin * speedMult,
        TWO_PI
      );
      breathePhase = wrap(
        breathePhase +
          dt *
            OIL_SLICK_REVERIE_DEFAULTS.breatheRate *
            (1.0 + curBass * 1.4 + curUserSpeaking * 0.4),
        TWO_PI
      );
      // Spectral sweep advances faster with louder mids & bright tones
      shiftPhase = wrap(
        shiftPhase +
          dt *
            0.05 *
            OIL_SLICK_REVERIE_DEFAULTS.filmFrequency *
            (1.0 + curMid * 3.2 + curTone * curEnergy * 2.1),
        100.0
      );
      ripplePhase = wrap(
        ripplePhase + dt * (1.2 + curMid * 2.8 + curTreble * 1.8 + curOnset * 2.4),
        100.0
      );
      ditherPhase = wrap(ditherPhase + dt * 9.7, TWO_PI);

      const radius =
        OIL_SLICK_REVERIE_DEFAULTS.radius *
        (1 +
          OIL_SLICK_REVERIE_DEFAULTS.breatheAmp * Math.cos(breathePhase) * 0.5 +
          curPulse * 0.045);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.uniform1f(uDriftPhase, driftPhase);
      gl.uniform1f(uCounterPhase, counterPhase);
      gl.uniform1f(uShiftPhase, shiftPhase);
      gl.uniform1f(uDitherPhase, ditherPhase);
      gl.uniform1f(uRipplePhase, ripplePhase);
      gl.uniform1f(uPulse, curPulse);
      gl.uniform1f(uBass, curBass);
      gl.uniform1f(uMid, curMid);
      gl.uniform1f(uTreble, curTreble);
      gl.uniform1f(uTone, curTone);
      gl.uniform1f(uOnset, curOnset);
      gl.uniform1f(uUserSpeaking, curUserSpeaking);
      gl.uniform1f(uAgentSpeaking, curAgentSpeaking);
      gl.uniform1f(uInterrupted, curInterrupt);
      gl.uniform3f(uColor1, curC1[0], curC1[1], curC1[2]);
      gl.uniform3f(uColor2, curC2[0], curC2[1], curC2[2]);
      gl.uniform3f(uRimColor, curRim[0], curRim[1], curRim[2]);
      gl.uniform1f(uRadius, radius);
      gl.uniform1f(uEdgeFade, OIL_SLICK_REVERIE_DEFAULTS.edgeFade);
      gl.uniform1f(uOctaves, OIL_SLICK_REVERIE_DEFAULTS.octaves);
      gl.uniform1f(uThickness, OIL_SLICK_REVERIE_DEFAULTS.filmThickness);
      gl.uniform1f(uFrequency, OIL_SLICK_REVERIE_DEFAULTS.filmFrequency);
      gl.uniform1f(uIrid, OIL_SLICK_REVERIE_DEFAULTS.iridStrength);
      gl.uniform1f(uSheen, OIL_SLICK_REVERIE_DEFAULTS.sheen);
      gl.uniform1f(uContrast, OIL_SLICK_REVERIE_DEFAULTS.contrast);
      gl.uniform1f(uGlow, OIL_SLICK_REVERIE_DEFAULTS.glow);
      gl.uniform1f(uHaloStrength, OIL_SLICK_REVERIE_DEFAULTS.haloStrength);
      gl.uniform1f(uWarpDepth, OIL_SLICK_REVERIE_DEFAULTS.warpDepth);
      gl.uniform1f(uExposure, OIL_SLICK_REVERIE_DEFAULTS.exposure);
      gl.uniform2f(uPointer, pointerRef.current[0], pointerRef.current[1]);
      gl.uniform2f(uResolution, canvas.width, canvas.height);
      gl.uniform1f(uOpacity, curOpacity);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      animId = requestAnimationFrame(frame);
    };

    animId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
      gl.deleteBuffer(posBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
    };
  }, [colorsRef, phaseOffset]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    targetPointerRef.current = [x, y];
  };

  const handlePointerLeave = () => {
    targetPointerRef.current = [0, 0];
  };

  if (webglFailed) {
    return (
      <div
        className={cn(
          "relative h-full w-full rounded-full transition-transform duration-300",
          agentState === "talking" && "scale-105",
          className
        )}
        style={{
          background: `radial-gradient(circle at 65% 28%, ${rimColor} 0%, ${colors[0]} 28%, ${colors[1]} 68%, #0b1026 100%)`,
          boxShadow: `0 0 42px ${colors[0]}66, inset 0 0 24px ${colors[0]}44`,
        }}
      />
    );
  }

  return (
    <div
      className={cn("relative h-full w-full", className)}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-label="Voice agent audio-reactive Prism Veil orb"
      />
    </div>
  );
}
