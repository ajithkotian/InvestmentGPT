import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { cn, formatTimestamp } from "@/lib/utils";
import {
  clearServerLogs,
  fetchFlowLogs,
  type FlowLogEntry,
} from "@/lib/logger";
import { Button } from "@/components/ui/button";

interface LogsPanelProps {
  open: boolean;
  onClose: () => void;
}

const FLOW_OPTIONS = [
  "ALL",
  "VOICE",
  "CHAT",
  "HISTORY",
  "KB",
  "RAG",
  "PODCAST",
  "AUTH",
  "HTTP",
  "DEVICE",
] as const;

const LEVEL_OPTIONS = ["ALL", "info", "warn", "error"] as const;

const FLOW_BADGE_CLASSES: Record<string, string> = {
  VOICE: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400",
  CHAT: "border-sky-500/35 bg-sky-500/12 text-sky-400",
  HISTORY: "border-indigo-500/35 bg-indigo-500/12 text-indigo-300",
  KB: "border-teal-500/35 bg-teal-500/12 text-teal-400",
  RAG: "border-cyan-500/35 bg-cyan-500/12 text-cyan-400",
  PODCAST: "border-violet-500/35 bg-violet-500/12 text-violet-300",
  AUTH: "border-amber-500/35 bg-amber-500/12 text-amber-400",
  HTTP: "border-border bg-muted/60 text-muted-foreground",
  DEVICE: "border-slate-500/35 bg-slate-500/12 text-slate-300",
  SYSTEM: "border-border bg-muted/60 text-muted-foreground",
};

export function LogsPanel({ open, onClose }: LogsPanelProps) {
  const [logs, setLogs] = useState<FlowLogEntry[]>([]);
  const [flowFilter, setFlowFilter] = useState<string>("ALL");
  const [levelFilter, setLevelFilter] = useState<string>("ALL");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchFlowLogs({
        flow: flowFilter,
        level: levelFilter,
        source: sourceFilter,
        search,
        limit: 250,
      });
      setLogs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load logs.");
    } finally {
      setLoading(false);
    }
  }, [flowFilter, levelFilter, sourceFilter, search]);

  useEffect(() => {
    if (!open) return;
    void loadLogs();
  }, [open, loadLogs]);

  useEffect(() => {
    if (!open || !autoRefresh) return;
    const id = window.setInterval(() => {
      void loadLogs();
    }, 2000);
    return () => window.clearInterval(id);
  }, [open, autoRefresh, loadLogs]);

  if (!open) return null;

  const handleCopy = async () => {
    const lines = logs.map((l) => {
      const dur = l.durationMs !== undefined ? ` (${l.durationMs}ms)` : "";
      const meta = l.meta ? ` | ${JSON.stringify(l.meta)}` : "";
      const msg = l.message ? ` — ${l.message}` : "";
      return `[${l.timestamp}] [${l.source}] [${l.level.toUpperCase()}] [${l.flow}] ${l.step}${dur}${msg}${meta}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `execution-logs-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClear = async () => {
    await clearServerLogs();
    setLogs([]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-0 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-6xl flex-col overflow-hidden border border-border bg-card shadow-2xl animate-fade-in-up sm:h-[88vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-teal-500/35 bg-teal-500/12 text-teal-400">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Execution Flow Logs
                </h2>
                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {logs.length} events
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Live server &amp; client trace saved locally in{" "}
                <code className="font-mono">data/logs/app-flows.log</code>{" "}
                (secrets auto-redacted)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="mr-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-border"
              />
              Live
            </label>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={loadLogs}
              title="Refresh logs"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={handleCopy}
              disabled={logs.length === 0}
              title="Copy logs"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={handleExport}
              disabled={logs.length === 0}
              title="Export JSON logs"
            >
              <Download className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={handleClear}
              disabled={logs.length === 0}
              title="Clear logs"
              className="hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close logs"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-background/35 px-4 py-2.5 sm:px-6">
          <div className="custom-scrollbar flex items-center gap-1 overflow-x-auto">
            {FLOW_OPTIONS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFlowFilter(f)}
                className={cn(
                  "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium transition-colors",
                  flowFilter === f
                    ? "border-teal-500/50 bg-teal-500/15 text-teal-300"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                )}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              aria-label="Filter log level"
              className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-[11px] text-foreground"
            >
              {LEVEL_OPTIONS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl === "ALL" ? "All levels" : lvl.toUpperCase()}
                </option>
              ))}
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter log source"
              className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-[11px] text-foreground"
            >
              <option value="ALL">Client + Server</option>
              <option value="server">Server only</option>
              <option value="client">Client only</option>
            </select>
            <div className="relative w-44 sm:w-52">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter step or text…"
                className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="shrink-0 border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* Log stream */}
        <div className="custom-scrollbar flex-1 overflow-y-auto bg-background/40 p-3 font-mono text-[11px] sm:p-4">
          {logs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-16 text-center font-sans">
              <Terminal className="h-6 w-6 text-muted-foreground/60" />
              <p className="text-xs font-medium text-foreground">
                No matching flow events yet
              </p>
              <p className="max-w-sm text-[11px] text-muted-foreground">
                Start a voice call, send a chat message, sync Knowledge Base
                sources, or generate a podcast to watch live step-by-step
                execution traces here.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className={cn(
                    "flex flex-col gap-1 rounded-lg border px-3 py-2 sm:flex-row sm:items-start sm:gap-2.5",
                    entry.level === "error"
                      ? "border-red-500/35 bg-red-500/8"
                      : entry.level === "warn"
                      ? "border-amber-500/30 bg-amber-500/8"
                      : "border-border/70 bg-card/60"
                  )}
                >
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {formatTimestamp(new Date(entry.timestamp))}
                    </span>
                    <span className="rounded bg-muted px-1 py-[1px] text-[9px] uppercase text-muted-foreground">
                      {entry.source === "server" ? "SRV" : "CLI"}
                    </span>
                    <span
                      className={cn(
                        "rounded border px-1.5 py-[1px] text-[9px] font-semibold uppercase",
                        FLOW_BADGE_CLASSES[entry.flow] ||
                          FLOW_BADGE_CLASSES.SYSTEM
                      )}
                    >
                      {entry.flow}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "font-semibold",
                          entry.level === "error"
                            ? "text-red-400"
                            : entry.level === "warn"
                            ? "text-amber-300"
                            : "text-foreground"
                        )}
                      >
                        {entry.step}
                      </span>
                      {entry.durationMs !== undefined && (
                        <span className="rounded bg-muted/80 px-1.5 py-[1px] text-[9px] text-muted-foreground tabular-nums">
                          {entry.durationMs}ms
                        </span>
                      )}
                    </div>
                    {entry.message && (
                      <p className="break-words text-[11px] text-muted-foreground">
                        {entry.message}
                      </p>
                    )}
                    {entry.meta && (
                      <p className="break-all text-[10px] text-muted-foreground/80">
                        {Object.entries(entry.meta)
                          .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
