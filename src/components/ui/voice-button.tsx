import React from "react";
import { Loader2, Mic, Phone, PhoneOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type VoiceButtonState =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "muted"
  | "error";

export interface VoiceButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  state: VoiceButtonState;
  label?: string;
}

export function VoiceButton({
  state,
  label,
  className,
  disabled,
  ...props
}: VoiceButtonProps) {
  const isActive =
    state === "listening" || state === "speaking" || state === "muted";

  const defaultLabel =
    state === "idle"
      ? "Start conversation"
      : state === "connecting"
      ? "Connecting…"
      : state === "speaking"
      ? "End call"
      : state === "muted"
      ? "Muted — End call"
      : state === "error"
      ? "Retry connection"
      : "End call";

  return (
    <button
      type="button"
      disabled={disabled || state === "connecting"}
      className={cn(
        "group relative inline-flex h-12 items-center justify-center gap-2.5 rounded-full px-6 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.97]",
        state === "idle" &&
          "bg-foreground text-background shadow-lg hover:bg-foreground/90",
        state === "connecting" &&
          "border border-border bg-muted text-foreground",
        isActive &&
          "bg-red-500 text-white shadow-lg shadow-red-500/25 hover:bg-red-600",
        state === "error" &&
          "bg-amber-500 text-slate-950 shadow-lg hover:bg-amber-400",
        className
      )}
      {...props}
    >
      {state === "connecting" ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : isActive ? (
        <PhoneOff className="h-4 w-4" />
      ) : state === "error" ? (
        <Mic className="h-4 w-4" />
      ) : (
        <Phone className="h-4 w-4" />
      )}
      <span>{label ?? defaultLabel}</span>
    </button>
  );
}
