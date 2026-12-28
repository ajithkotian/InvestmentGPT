import { useState } from "react";
import {
  Headphones,
  Info,
  Mic,
  RefreshCw,
  Volume2,
  X,
} from "lucide-react";
import type { AudioDeviceOption } from "@/types/voice";
import { Button } from "@/components/ui/button";

interface AudioSettingsPanelProps {
  open: boolean;
  onClose: () => void;
  inputDevices: AudioDeviceOption[];
  outputDevices: AudioDeviceOption[];
  selectedInputId: string;
  selectedOutputId: string;
  onSelectInput: (deviceId: string) => Promise<void>;
  onSelectOutput: (deviceId: string) => Promise<void>;
  volume: number;
  onVolumeChange: (volume: number) => void;
  permissionState: "unknown" | "granted" | "denied";
  supportsOutputSelection: boolean;
  deviceError: string | null;
  onRefreshDevices: (requestPermission?: boolean) => Promise<void>;
  connected: boolean;
}

export function AudioSettingsPanel({
  open,
  onClose,
  inputDevices,
  outputDevices,
  selectedInputId,
  selectedOutputId,
  onSelectInput,
  onSelectOutput,
  volume,
  onVolumeChange,
  permissionState,
  supportsOutputSelection,
  deviceError,
  onRefreshDevices,
  connected,
}: AudioSettingsPanelProps) {
  const [refreshing, setRefreshing] = useState(false);

  if (!open) return null;

  const handleRefresh = async (requestPermission = false) => {
    setRefreshing(true);
    try {
      await onRefreshDevices(requestPermission);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-2xl animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold">Audio & Devices</h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close audio settings"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-5">
          {/* Permission banner */}
          {permissionState !== "granted" && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs">
              <p className="text-sky-200 leading-relaxed">
                Grant microphone access to view exact device names (headphones,
                USB mics, Bluetooth headsets) and switch seamlessly.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleRefresh(true)}
                disabled={refreshing}
                className="self-start"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Grant & detect devices</span>
              </Button>
            </div>
          )}

          {deviceError && (
            <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-300">
              {deviceError}
            </div>
          )}

          {/* Microphone selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Mic className="h-3.5 w-3.5 text-emerald-400" />
                <span>Microphone (Input)</span>
              </label>
              <button
                type="button"
                onClick={() => handleRefresh(false)}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <RefreshCw
                  className={refreshing ? "h-3 w-3 animate-spin" : "h-3 w-3"}
                />
                Refresh
              </button>
            </div>
            <select
              value={selectedInputId}
              onChange={(e) => onSelectInput(e.target.value)}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="default">System default microphone</option>
              {inputDevices
                .filter((d) => d.deviceId !== "default")
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              {connected
                ? "Changes apply live during your active call."
                : "Selected microphone will be used when your next call starts."}
            </p>
          </div>

          {/* Speaker / Headphones selector */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Headphones className="h-3.5 w-3.5 text-sky-400" />
              <span>Speaker / Headphones (Output)</span>
            </label>
            <select
              value={selectedOutputId}
              onChange={(e) => onSelectOutput(e.target.value)}
              disabled={!supportsOutputSelection}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            >
              <option value="default">System default speaker / headphones</option>
              {outputDevices
                .filter((d) => d.deviceId !== "default")
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
            </select>
            {!supportsOutputSelection ? (
              <p className="text-[11px] text-amber-400">
                Your browser doesn&apos;t support programmatic speaker switching
                (`setSinkId`). Use Chrome/Edge or switch output in OS settings.
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Route agent speech directly to your headphones or desk speakers.
              </p>
            )}
          </div>

          {/* Output volume */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 font-medium text-foreground">
                <Volume2 className="h-3.5 w-3.5 text-indigo-400" />
                <span>Agent Output Volume</span>
              </label>
              <span className="font-mono tabular-nums text-muted-foreground">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="studio-slider w-full"
            />
          </div>

          {/* Tips for clean barge-in & interruption */}
          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Info className="h-3.5 w-3.5 text-sky-400" />
              <span>Best setup for natural interruption</span>
            </div>
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <li>
                • <strong className="text-foreground/90">Use headphones</strong>{" "}
                for the cleanest barge-in — speakers can cause echo feedback
                that triggers accidental interruptions.
              </li>
              <li>
                • <strong className="text-foreground/90">WebRTC mode</strong>{" "}
                enables built-in browser acoustic echo cancellation, noise
                suppression, and lower latency for back-to-back conversation.
              </li>
              <li>
                • Press <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">M</kbd>{" "}
                anytime during a call to mute or unmute your microphone.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
