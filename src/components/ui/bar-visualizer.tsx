import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type VisualizerState =
  | "connecting"
  | "initializing"
  | "listening"
  | "speaking"
  | "thinking"
  | "interrupted"
  | "disconnected";

export interface BarVisualizerProps {
  state: VisualizerState;
  barCount?: number;
  minHeight?: number;
  maxHeight?: number;
  getFrequencyData?: () => Uint8Array | undefined;
  centerAlign?: boolean;
  className?: string;
  barClassName?: string;
}

export function BarVisualizer({
  state,
  barCount = 24,
  minHeight = 14,
  maxHeight = 96,
  getFrequencyData,
  centerAlign = true,
  className,
  barClassName,
}: BarVisualizerProps) {
  const [levels, setLevels] = useState<number[]>(() =>
    Array.from({ length: barCount }, () => minHeight)
  );

  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const tick = (now: number) => {
      frameCount += 1;
      // Throttle React bar updates to ~30fps for smooth CPU efficiency
      if (frameCount % 2 === 0) {
        const freqData = getFrequencyData?.();
        const hasRealSignal =
          freqData &&
          freqData.length > 0 &&
          freqData.some((v) => v > 4);

        const next: number[] = [];
        for (let i = 0; i < barCount; i++) {
          const normPos = i / Math.max(barCount - 1, 1);
          const centerBell = Math.sin(normPos * Math.PI); // 0..1..0

          let value = minHeight;

          if (hasRealSignal && freqData) {
            const startBin = Math.floor(freqData.length * 0.04);
            const usableBins = Math.max(1, Math.floor(freqData.length * 0.62));
            const binIdx = Math.min(
              freqData.length - 1,
              startBin + Math.floor(normPos * usableBins)
            );
            const raw = freqData[binIdx] / 255;
            const weighted = raw * (0.45 + centerBell * 0.72);
            value = minHeight + weighted * (maxHeight - minHeight);
          } else if (state === "speaking") {
            const wave =
              0.5 +
              0.32 * Math.sin(now * 0.0085 + i * 0.55) +
              0.18 * Math.cos(now * 0.014 - i * 0.8);
            value =
              minHeight + wave * centerBell * (maxHeight - minHeight) * 0.78;
          } else if (state === "listening") {
            const breath =
              0.24 + 0.14 * Math.sin(now * 0.003 + i * 0.35);
            value = minHeight + breath * centerBell * (maxHeight - minHeight) * 0.45;
          } else if (state === "thinking" || state === "connecting" || state === "initializing") {
            const scanner =
              Math.exp(-Math.pow((normPos - ((now * 0.0008) % 1.4 - 0.2)) * 4.5, 2));
            value = minHeight + scanner * (maxHeight - minHeight) * 0.65;
          } else if (state === "interrupted") {
            const burst =
              0.55 + 0.45 * Math.sin(now * 0.025 + i * 1.1);
            value = minHeight + burst * centerBell * (maxHeight - minHeight) * 0.7;
          } else {
            // disconnected subtle baseline
            value = minHeight + centerBell * 6;
          }

          next.push(Math.max(minHeight, Math.min(maxHeight, value)));
        }

        setLevels(next);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [barCount, getFrequencyData, maxHeight, minHeight, state]);

  const colorClass =
    state === "speaking"
      ? "bg-sky-400"
      : state === "listening"
      ? "bg-emerald-400"
      : state === "interrupted"
      ? "bg-amber-400"
      : state === "thinking" || state === "connecting" || state === "initializing"
      ? "bg-indigo-400"
      : "bg-muted-foreground/30";

  return (
    <div
      className={cn(
        "flex h-14 w-full items-center justify-center gap-[3px]",
        centerAlign ? "items-center" : "items-end",
        className
      )}
      role="img"
      aria-label={`Audio visualizer (${state})`}
    >
      {levels.map((height, idx) => (
        <div
          key={idx}
          className={cn(
            "w-[3px] flex-1 max-w-[5px] rounded-full transition-[height,background-color] duration-75 ease-out",
            colorClass,
            barClassName
          )}
          style={{
            height: `${height}%`,
            opacity:
              state === "disconnected"
                ? 0.45
                : 0.45 + (height / Math.max(maxHeight, 1)) * 0.55,
          }}
        />
      ))}
    </div>
  );
}
