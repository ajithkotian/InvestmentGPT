export type ClientLogLevel = "debug" | "info" | "warn" | "error";
export type ClientLogFlow =
  | "HTTP"
  | "AUTH"
  | "VOICE"
  | "CHAT"
  | "HISTORY"
  | "KB"
  | "RAG"
  | "PODCAST"
  | "DEVICE"
  | "SYSTEM";

export interface FlowLogEntry {
  id: string;
  timestamp: string;
  source: "server" | "client";
  level: ClientLogLevel;
  flow: ClientLogFlow;
  step: string;
  message?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

const pendingQueue: Array<Omit<FlowLogEntry, "id" | "source">> = [];
let flushTimer: number | null = null;

function flushQueue() {
  flushTimer = null;
  if (pendingQueue.length === 0) return;
  const batch = pendingQueue.splice(0, 40);
  fetch("/api/logs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries: batch }),
    keepalive: true,
  }).catch(() => {
    // Logging must never interrupt user flows
  });
}

function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(flushQueue, 250);
}

export function logClientFlow(
  level: ClientLogLevel,
  flow: ClientLogFlow,
  step: string,
  meta?: Record<string, unknown>,
  options?: { message?: string; durationMs?: number }
): void {
  const timestamp = new Date().toISOString();
  const dur =
    options?.durationMs !== undefined ? ` (${Math.round(options.durationMs)}ms)` : "";
  const msg = options?.message ? ` — ${options.message}` : "";
  const line = `[${flow}] ${step}${dur}${msg}`;

  if (level === "error") console.error(line, meta ?? "");
  else if (level === "warn") console.warn(line, meta ?? "");
  else console.log(line, meta ?? "");

  pendingQueue.push({
    timestamp,
    level,
    flow,
    step,
    message: options?.message,
    durationMs: options?.durationMs,
    meta,
  });
  scheduleFlush();
}

export async function fetchFlowLogs(options?: {
  flow?: string;
  level?: string;
  source?: string;
  search?: string;
  limit?: number;
}): Promise<FlowLogEntry[]> {
  const params = new URLSearchParams();
  if (options?.flow && options.flow !== "ALL") params.set("flow", options.flow);
  if (options?.level && options.level !== "ALL") params.set("level", options.level);
  if (options?.source && options.source !== "ALL") params.set("source", options.source);
  if (options?.search?.trim()) params.set("search", options.search.trim());
  if (options?.limit) params.set("limit", String(options.limit));
  const qs = params.toString();
  const res = await fetch(`/api/logs${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(`Failed to load logs (${res.status})`);
  const data = (await res.json()) as { logs?: FlowLogEntry[] };
  return Array.isArray(data.logs) ? data.logs : [];
}

export async function clearServerLogs(): Promise<void> {
  await fetch("/api/logs", { method: "DELETE" });
}
