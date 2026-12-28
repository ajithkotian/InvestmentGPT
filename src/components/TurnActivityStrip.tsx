import { useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  Radio,
  Zap,
} from "lucide-react";
import { cn, formatTimestamp } from "@/lib/utils";
import type { ConnectionProtocol, TelemetryEvent, TurnPhase } from "@/types/voice";

interface TurnActivityStripProps {
  connected: boolean;
  turnPhase: TurnPhase;
  vadScore: number;
  interruptionCount: number;
  pingMs: number | null;
  protocol: ConnectionProtocol;
  contextUsage?: {
    model?: string;
    used: number;
    limit: number;
  } | null;
  events: TelemetryEvent[];
}

export function TurnActivityStrip({
  connected,
  turnPhase,
  vadScore,
  interruptionCount,
  pingMs,
  protocol,
  contextUsage,
  events,
}: TurnActivityStripProps) {
  const [expanded, setExpanded] = useState(false);
  const vadPercent = Math.round(Math.min(1, Math.max(0, vadScore)) * 100);
  const isUserSpeaking = turnPhase === "user-speaking" || vadPercent >= 45;

  const badgeTone = (type: TelemetryEvent["type"]) => {
    switch (type) {
      case "interruption":
        return "text-amber-400 bg-amber-500/10 border-amber-500/25";
      case "error":
        return "text-red-400 bg-red-500/10 border-red-500/25";
      case "mode":
        return "text-sky-400 bg-sky-500/10 border-sky-500/25";
      case "status":
        return "text-emerald-400 bg-emerald-500/10 border-emerald-500/25";
      case "correction":
        return "text-violet-400 bg-violet-500/10 border-violet-500/25";
      default:
        return "text-muted-foreground bg-muted border-border";
    }
  };

  return (
    <div className="w-full max-w-2xl rounded-2xl border border-border/75 bg-card/65 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
        {/* VAD meter */}
        <div className="flex items-center gap-2.5 min-w-[140px]">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Activity
              className={cn(
                "h-3.5 w-3.5",
                isUserSpeaking && connected ? "text-emerald-400" : ""
              )}
            />
            <span>VAD</span>
          </span>
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-100",
                vadPercent > 65
                  ? "bg-emerald-400"
                  : vadPercent > 30
                  ? "bg-sky-400"
                  : "bg-muted-foreground/40"
              )}
              style={{ width: `${connected ? vadPercent : 0}%` }}
            />
          </div>
          <span className="font-mono tabular-nums text-[11px] text-foreground/80">
            {connected ? `${vadPercent}%` : "—"}
          </span>
        </div>

        {/* Interruption counter */}
        <div
          className={cn(
            "flex items-center gap-1.5",
            turnPhase === "interrupted" ? "text-amber-400" : "text-muted-foreground"
          )}
          title="Times the user barged in while the agent was speaking"
        >
          <Zap className="h-3.5 w-3.5" />
          <span>Interrupts:</span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            {interruptionCount}
          </span>
        </div>

        {/* Protocol & latency */}
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Radio className="h-3.5 w-3.5" />
          <span className="uppercase font-mono text-[11px]">{protocol}</span>
          {pingMs !== null && connected && (
            <span className="font-mono text-[11px] text-emerald-400">
              · {pingMs}ms
            </span>
          )}
        </div>

        {/* Context window usage if reported */}
        {contextUsage && contextUsage.limit > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 text-muted-foreground">
            <Cpu className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px] tabular-nums">
              {Math.round((contextUsage.used / contextUsage.limit) * 100)}% ctx
            </span>
          </div>
        )}

        {/* Expand telemetry events */}
        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <span>Events ({events.length})</span>
          {expanded ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="custom-scrollbar max-h-40 overflow-y-auto border-t border-border/70 px-3 py-2">
          {events.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              Real-time turn-taking, VAD, and interruption events appear here
              during a session.
            </p>
          ) : (
            <div className="space-y-1">
              {events.slice(0, 40).map((evt) => (
                <div
                  key={evt.id}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-[11px] hover:bg-muted/50"
                >
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {formatTimestamp(evt.timestamp)}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded border px-1.5 py-[1px] font-mono text-[10px] uppercase",
                      badgeTone(evt.type)
                    )}
                  >
                    {evt.type}
                  </span>
                  <span className="truncate text-foreground/90">{evt.label}</span>
                  {evt.detail && (
                    <span className="ml-auto truncate text-muted-foreground max-w-[160px]">
                      {evt.detail}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
