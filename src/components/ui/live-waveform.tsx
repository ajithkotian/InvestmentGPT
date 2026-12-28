import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export interface LiveWaveformProps {
  active?: boolean;
  processing?: boolean;
  mode?: "scrolling" | "static";
  height?: number;
  barWidth?: number;
  barGap?: number;
  barColor?: string;
  getVolume?: () => number;
  fadeEdges?: boolean;
  className?: string;
}

export function LiveWaveform({
  active = false,
  processing = false,
  mode = "scrolling",
  height = 44,
  barWidth = 3,
  barGap = 2.5,
  barColor = "#38bdf8",
  getVolume,
  fadeEdges = true,
  className,
}: LiveWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<number[]>([]);
  const activeRef = useRef(active);
  const processingRef = useRef(processing);
  const getVolumeRef = useRef(getVolume);

  activeRef.current = active;
  processingRef.current = processing;
  getVolumeRef.current = getVolume;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastSample = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : 280;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    resize();

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.width / dpr;
      const step = barWidth + barGap;
      const maxBars = Math.max(8, Math.floor(width / step));

      if (historyRef.current.length !== maxBars && mode === "scrolling") {
        historyRef.current = Array.from({ length: maxBars }, () => 0.06);
      }

      if (mode === "scrolling" && now - lastSample >= 42) {
        lastSample = now;
        let sample = 0.05;
        if (activeRef.current) {
          const live = getVolumeRef.current?.() ?? 0;
          sample = Math.max(
            0.08,
            Math.min(1, live > 0.01 ? live * 1.35 : 0.14 + Math.random() * 0.12)
          );
        } else if (processingRef.current) {
          sample = 0.18 + 0.25 * (0.5 + 0.5 * Math.sin(now * 0.008));
        }
        historyRef.current.push(sample);
        if (historyRef.current.length > maxBars) {
          historyRef.current.shift();
        }
      }

      ctx.clearRect(0, 0, width, height);
      const centerY = height / 2;
      const totalWidth = maxBars * step - barGap;
      const offsetX = (width - totalWidth) / 2;

      for (let i = 0; i < maxBars; i++) {
        let level = 0.06;
        if (mode === "scrolling") {
          level = historyRef.current[i] ?? 0.06;
        } else {
          const t = i / Math.max(maxBars - 1, 1);
          const bell = Math.sin(t * Math.PI);
          if (activeRef.current) {
            const live = getVolumeRef.current?.() ?? 0;
            const wave =
              0.5 +
              0.5 * Math.sin(now * 0.01 + i * 0.55) * Math.cos(now * 0.004 - i * 0.25);
            level = Math.max(0.08, (live * 1.15 + 0.12) * wave * (0.35 + bell * 0.65));
          } else if (processingRef.current) {
            level =
              0.12 +
              0.38 *
                bell *
                (0.5 + 0.5 * Math.sin(now * 0.006 - i * 0.4));
          } else {
            level = 0.06 + bell * 0.04;
          }
        }

        const barH = Math.max(3, Math.min(height - 4, level * (height - 4)));
        const x = offsetX + i * step;
        const y = centerY - barH / 2;

        let edgeAlpha = 1;
        if (fadeEdges) {
          const edgeRatio = Math.min(i / 6, (maxBars - 1 - i) / 6, 1);
          edgeAlpha = 0.18 + 0.82 * Math.max(0, edgeRatio);
        }

        ctx.globalAlpha =
          (activeRef.current || processingRef.current ? 0.92 : 0.32) *
          edgeAlpha;
        ctx.fillStyle = barColor;
        const radius = Math.min(barWidth / 2, barH / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + barWidth - radius, y);
        ctx.quadraticCurveTo(x + barWidth, y, x + barWidth, y + radius);
        ctx.lineTo(x + barWidth, y + barH - radius);
        ctx.quadraticCurveTo(
          x + barWidth,
          y + barH,
          x + barWidth - radius,
          y + barH
        );
        ctx.lineTo(x + radius, y + barH);
        ctx.quadraticCurveTo(x, y + barH, x, y + barH - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [barColor, barGap, barWidth, fadeEdges, height, mode]);

  return (
    <div className={cn("w-full overflow-hidden", className)} style={{ height }}>
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
