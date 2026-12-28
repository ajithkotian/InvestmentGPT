import React, { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { OrbAgentState } from "@/types/voice";

export type { OrbAgentState };

export interface OrbProps {
  colors?: [string, string];
  colorsRef?: React.MutableRefObject<[string, string]>;
  seed?: number;
  agentState?: OrbAgentState;
  volumeMode?: "auto" | "manual";
  manualInput?: number;
  manualOutput?: number;
  getInputVolume?: () => number;
  getOutputVolume?: () => number;
  interrupted?: boolean;
  className?: string;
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.79, 0.86, 0.99];
  return [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255,
  ];
}

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// Fluid procedural GLSL sphere shader inspired by ElevenLabs UI Orb
const FRAGMENT_SHADER = `
precision highp float;

varying vec2 v_uv;

uniform float u_time;
uniform float u_speed;
uniform float u_input_volume;
uniform float u_output_volume;
uniform float u_opacity;
uniform float u_interrupted;
uniform vec2 u_offsets;
uniform vec3 u_color1;
uniform vec3 u_color2;
uniform vec2 u_resolution;

const float PI = 3.14159265359;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p = rot * p * 2.05 + vec2(1.7, 9.2);
    amplitude *= 0.5;
  }
  return value;
}

float drawRing(vec2 uv, float r, float w, float blur) {
  return smoothstep(w + blur, w - blur, abs(length(uv) - r));
}

void main() {
  vec2 uv = (v_uv - 0.5) * 2.0;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  if (aspect > 1.0) uv.x *= aspect;
  else uv.y /= max(aspect, 0.001);

  float dist = length(uv);
  float radius = 0.90;

  if (dist > radius + 0.08) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float energy = max(u_input_volume * 0.95, u_output_volume * 1.15);
  float angle = atan(uv.y, uv.x);

  // Subtle organic edge warp driven by audio volume
  float wobble = sin(angle * 3.0 + u_time * 1.6) * 0.014 * (0.35 + energy)
               + sin(angle * 5.0 - u_time * 2.3) * 0.009 * (0.2 + energy * 1.2);
  float warpedDist = dist - wobble;

  // Sphere surface projection
  float sphereMask = smoothstep(radius + 0.015, radius - 0.025, warpedDist);
  float innerDist = clamp(warpedDist / radius, 0.0, 1.0);
  float z = sqrt(max(1.0 - innerDist * innerDist, 0.0));
  vec3 normal = normalize(vec3(uv.x, uv.y, z + 0.001));

  // Layered swirling noise inside sphere
  float t = u_time * 0.32 + u_offsets.x;
  vec2 p = uv * (1.55 - energy * 0.14) + vec2(u_offsets.x * 0.1, u_offsets.y * 0.1);
  vec2 q = vec2(
    fbm(p + vec2(t * 0.6, -t * 0.45)),
    fbm(p + vec2(-t * 0.5, t * 0.65) + vec2(5.2, 1.3))
  );
  vec2 r = vec2(
    fbm(p + 2.3 * q + vec2(1.7, 9.2) + t * 0.4),
    fbm(p + 2.1 * q + vec2(8.3, 2.8) - t * 0.35)
  );
  float flow = fbm(p + 2.4 * r);

  // Oval swirling ribbon rings (ElevenLabs signature aesthetic)
  float ringAngle1 = angle + u_time * 0.65 + flow * 2.2;
  float ringAngle2 = angle - u_time * 0.52 + q.x * 2.4;
  float oval1 = 0.5 + 0.5 * sin(ringAngle1 * 2.0 + innerDist * 4.5);
  float oval2 = 0.5 + 0.5 * cos(ringAngle2 * 3.0 - innerDist * 3.8);

  float band1 = smoothstep(0.28, 0.85, flow * 0.72 + oval1 * 0.36);
  float band2 = smoothstep(0.35, 0.92, (1.0 - flow) * 0.55 + oval2 * 0.45);

  vec3 deepBase = mix(u_color1 * 0.28, u_color2 * 0.24, innerDist);
  vec3 midTone = mix(u_color1, u_color2, smoothstep(0.15, 0.85, flow + uv.y * 0.22));
  vec3 highlight = mix(vec3(0.98, 0.99, 1.0), u_color1, 0.28);

  vec3 col = mix(deepBase, midTone, band1 * 0.92);
  col = mix(col, highlight, band2 * (0.42 + energy * 0.32));

  // Crisp luminous internal ring ribbons
  float arcA = drawRing(uv * vec2(1.0, 1.05 + 0.1 * sin(u_time)), 0.54 + 0.05 * sin(angle * 2.0 + u_time) + energy * 0.06, 0.015, 0.09);
  float arcB = drawRing(uv * vec2(1.08, 0.96), 0.66 - 0.04 * cos(angle * 3.0 - u_time * 1.1) + energy * 0.05, 0.012, 0.08);
  col += highlight * (arcA * 0.22 + arcB * 0.18) * (0.65 + energy * 0.7);

  // Specular rim & soft glassy 3D shading
  float fresnel = pow(1.0 - z, 2.35);
  col = mix(col, mix(u_color1, vec3(1.0), 0.55), fresnel * 0.65);

  vec3 lightDir = normalize(vec3(-0.35, 0.45, 0.82));
  float diff = clamp(dot(normal, lightDir), 0.0, 1.0);
  col *= (0.72 + 0.36 * diff);

  vec3 halfDir = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(normal, halfDir), 0.0), 42.0);
  col += vec3(1.0) * spec * 0.28;

  // Brief warm amber/coral tint when user interrupts agent
  if (u_interrupted > 0.001) {
    vec3 interruptTint = vec3(1.0, 0.52, 0.28);
    col = mix(col, interruptTint, u_interrupted * 0.42 * (0.5 + 0.5 * fresnel));
  }

  // Gentle outer atmospheric halo
  float halo = smoothstep(radius + 0.09, radius - 0.01, warpedDist) * (1.0 - sphereMask) * (0.28 + energy * 0.25);
  vec3 outColor = col * sphereMask + midTone * halo;
  float outAlpha = clamp(sphereMask + halo, 0.0, 1.0) * u_opacity;

  gl_FragColor = vec4(outColor * outAlpha, outAlpha);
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
  colors = ["#CADCFC", "#A0B9D1"],
  colorsRef,
  seed,
  agentState = null,
  volumeMode = "auto",
  manualInput,
  manualOutput,
  getInputVolume,
  getOutputVolume,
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
  const fallbackColorsRef = useRef<[string, string]>(colors);

  stateRef.current = agentState;
  interruptedRef.current = interrupted;
  volumeModeRef.current = volumeMode;
  manualInputRef.current = manualInput;
  manualOutputRef.current = manualOutput;
  getInputVolumeRef.current = getInputVolume;
  getOutputVolumeRef.current = getOutputVolume;
  fallbackColorsRef.current = colors;

  const offsets = useMemo<[number, number]>(() => {
    const rng = splitmix32(seed ?? Math.floor(Math.random() * 100000));
    return [rng() * Math.PI * 2, rng() * Math.PI * 2];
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

    const uTime = gl.getUniformLocation(program, "u_time");
    const uSpeed = gl.getUniformLocation(program, "u_speed");
    const uInput = gl.getUniformLocation(program, "u_input_volume");
    const uOutput = gl.getUniformLocation(program, "u_output_volume");
    const uOpacity = gl.getUniformLocation(program, "u_opacity");
    const uInterrupted = gl.getUniformLocation(program, "u_interrupted");
    const uOffsets = gl.getUniformLocation(program, "u_offsets");
    const uColor1 = gl.getUniformLocation(program, "u_color1");
    const uColor2 = gl.getUniformLocation(program, "u_color2");
    const uResolution = gl.getUniformLocation(program, "u_resolution");

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let animId = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let curInput = 0;
    let curOutput = 0;
    let curSpeed = 0.4;
    let curOpacity = 0;
    let curInterrupt = 0;

    const initialColors = colorsRef?.current ?? fallbackColorsRef.current;
    let curC1 = hexToRgb(initialColors[0]);
    let curC2 = hexToRgb(initialColors[1]);

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : canvas.clientWidth;
      const h = parent ? parent.clientHeight : canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    resize();

    const frame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const activeState = stateRef.current;
      let targetInput = 0;
      let targetOutput = 0;

      if (volumeModeRef.current === "manual") {
        targetInput = Math.min(1, Math.max(0, manualInputRef.current ?? 0));
        targetOutput = Math.min(1, Math.max(0, manualOutputRef.current ?? 0));
      } else {
        const rawIn = getInputVolumeRef.current?.() ?? 0;
        const rawOut = getOutputVolumeRef.current?.() ?? 0;
        targetInput = Math.min(1, Math.max(0, rawIn));
        targetOutput = Math.min(1, Math.max(0, rawOut));

        if (activeState === null) {
          targetInput = 0.06;
          targetOutput = 0.04;
        } else if (activeState === "listening") {
          targetInput = Math.max(targetInput, 0.24 + 0.14 * Math.sin(now * 0.0028));
          targetOutput = Math.max(targetOutput, 0.14);
        } else if (activeState === "talking") {
          targetOutput = Math.max(
            targetOutput,
            0.42 + 0.24 * Math.sin(now * 0.0075) + 0.12 * Math.sin(now * 0.013)
          );
          targetInput = Math.max(targetInput, 0.1);
        } else if (activeState === "thinking") {
          targetInput = 0.22 + 0.08 * Math.sin(now * 0.005);
          targetOutput = 0.3 + 0.14 * Math.cos(now * 0.0042);
        }
      }

      const targetSpeed =
        activeState === "talking"
          ? 1.15 + targetOutput * 1.1
          : activeState === "thinking"
          ? 0.95
          : activeState === "listening"
          ? 0.55 + targetInput * 0.65
          : 0.28;

      curInput += (targetInput - curInput) * Math.min(1, dt * 8.5);
      curOutput += (targetOutput - curOutput) * Math.min(1, dt * 9.5);
      curSpeed += (targetSpeed - curSpeed) * Math.min(1, dt * 5);
      curOpacity += (1 - curOpacity) * Math.min(1, dt * 3.5);
      curInterrupt += ((interruptedRef.current ? 1 : 0) - curInterrupt) * Math.min(1, dt * 8);

      const targetPair = colorsRef?.current ?? fallbackColorsRef.current;
      const tC1 = hexToRgb(targetPair[0]);
      const tC2 = hexToRgb(targetPair[1]);
      const colorLerp = Math.min(1, dt * 3.2);
      curC1 = [
        curC1[0] + (tC1[0] - curC1[0]) * colorLerp,
        curC1[1] + (tC1[1] - curC1[1]) * colorLerp,
        curC1[2] + (tC1[2] - curC1[2]) * colorLerp,
      ];
      curC2 = [
        curC2[0] + (tC2[0] - curC2[0]) * colorLerp,
        curC2[1] + (tC2[1] - curC2[1]) * colorLerp,
        curC2[2] + (tC2[2] - curC2[2]) * colorLerp,
      ];

      elapsed += dt * curSpeed;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uSpeed, curSpeed);
      gl.uniform1f(uInput, curInput);
      gl.uniform1f(uOutput, curOutput);
      gl.uniform1f(uOpacity, curOpacity);
      gl.uniform1f(uInterrupted, curInterrupt);
      gl.uniform2f(uOffsets, offsets[0], offsets[1]);
      gl.uniform3f(uColor1, curC1[0], curC1[1], curC1[2]);
      gl.uniform3f(uColor2, curC2[0], curC2[1], curC2[2]);
      gl.uniform2f(uResolution, canvas.width, canvas.height);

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
  }, [colorsRef, offsets]);

  if (webglFailed) {
    return (
      <div
        className={cn(
          "relative h-full w-full rounded-full transition-transform duration-300",
          agentState === "talking" && "scale-105",
          className
        )}
        style={{
          background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${colors[0]} 32%, ${colors[1]} 75%, #1e293b 100%)`,
          boxShadow: `0 0 60px ${colors[0]}55`,
        }}
      />
    );
  }

  return (
    <div className={cn("relative h-full w-full", className)}>
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-label="Voice agent audio-reactive orb"
      />
    </div>
  );
}
