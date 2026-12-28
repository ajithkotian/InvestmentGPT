import fs from "fs";
import path from "path";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFlow =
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
  level: LogLevel;
  flow: LogFlow;
  step: string;
  message?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const LOG_DIR = path.join(DATA_DIR, "logs");
const LOG_FILE = path.join(LOG_DIR, "app-flows.log");
const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB rolling cap
const MAX_MEMORY_ENTRIES = 400;

const SENSITIVE_KEY_RE =
  /(apikey|api_key|token|signed_?url|authorization|secret|password|xi-api-key|x-goog-api-key|x-elevenlabs-api-key|x-gemini-api-key|contentbase64)/i;
const SECRET_VALUE_RE = /(sk_[a-zA-Z0-9]{10,}|AIza[a-zA-Z0-9_-]{20,})/g;

let seq = 0;
const memoryBuffer: FlowLogEntry[] = [];

function redactString(value: string): string {
  return value.replace(SECRET_VALUE_RE, "[REDACTED]");
}

function sanitizeMeta(raw?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = "[REDACTED]";
      continue;
    }
    if (typeof val === "string") {
      const cleaned = redactString(val);
      out[key] = cleaned.length > 260 ? `${cleaned.slice(0, 257)}…` : cleaned;
    } else if (
      typeof val === "number" ||
      typeof val === "boolean" ||
      val === null
    ) {
      out[key] = val;
    } else if (Array.isArray(val)) {
      out[key] = val.slice(0, 12).map((item) =>
        typeof item === "string"
          ? redactString(item).slice(0, 120)
          : typeof item === "number" || typeof item === "boolean"
          ? item
          : "[item]"
      );
    } else if (val && typeof val === "object") {
      out[key] = "[object]";
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function appendToFile(entry: FlowLogEntry): void {
  try {
    if (!fs.existsSync(LOG_DIR)) {
      fs.mkdirSync(LOG_DIR, { recursive: true });
    }
    if (fs.existsSync(LOG_FILE)) {
      const stat = fs.statSync(LOG_FILE);
      if (stat.size >= MAX_LOG_BYTES) {
        const rotated = `${LOG_FILE}.1`;
        try {
          if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
          fs.renameSync(LOG_FILE, rotated);
        } catch {
          // Ignore rotation lock on Windows
        }
      }
    }
    fs.appendFileSync(LOG_FILE, `${JSON.stringify(entry)}\n`, "utf8");
  } catch {
    // Logging must never crash request handling
  }
}

function formatMetaInline(meta?: Record<string, unknown>): string {
  if (!meta) return "";
  return Object.entries(meta)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(" ");
}

export function recordLogEntry(input: {
  source: "server" | "client";
  level: LogLevel;
  flow: LogFlow;
  step: string;
  message?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
  timestamp?: string;
}): FlowLogEntry {
  seq += 1;
  const entry: FlowLogEntry = {
    id: `log_${Date.now()}_${seq}`,
    timestamp: input.timestamp || new Date().toISOString(),
    source: input.source,
    level: input.level,
    flow: input.flow,
    step: input.step,
    ...(input.message ? { message: redactString(input.message).slice(0, 400) } : {}),
    ...(typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
      ? { durationMs: Math.round(input.durationMs) }
      : {}),
    meta: sanitizeMeta(input.meta),
  };

  memoryBuffer.push(entry);
  if (memoryBuffer.length > MAX_MEMORY_ENTRIES) {
    memoryBuffer.splice(0, memoryBuffer.length - MAX_MEMORY_ENTRIES);
  }

  appendToFile(entry);

  const dur = entry.durationMs !== undefined ? ` (${entry.durationMs}ms)` : "";
  const msg = entry.message ? ` — ${entry.message}` : "";
  const metaStr = entry.meta ? ` | ${formatMetaInline(entry.meta)}` : "";
  const line = `[${entry.timestamp}] [${entry.source.toUpperCase()}] [${entry.level.toUpperCase()}] [${entry.flow}] ${entry.step}${dur}${msg}${metaStr}`;

  if (entry.level === "error") console.error(line);
  else if (entry.level === "warn") console.warn(line);
  else console.log(line);

  return entry;
}

export function logFlow(
  level: LogLevel,
  flow: LogFlow,
  step: string,
  meta?: Record<string, unknown>,
  options?: { message?: string; durationMs?: number }
): FlowLogEntry {
  return recordLogEntry({
    source: "server",
    level,
    flow,
    step,
    message: options?.message,
    durationMs: options?.durationMs,
    meta,
  });
}

export function getRecentLogs(options?: {
  flow?: string | null;
  level?: string | null;
  source?: string | null;
  search?: string | null;
  limit?: number;
}): FlowLogEntry[] {
  const flowFilter =
    options?.flow && options.flow !== "ALL"
      ? options.flow.toUpperCase()
      : null;
  const levelFilter =
    options?.level && options.level !== "ALL"
      ? options.level.toLowerCase()
      : null;
  const sourceFilter =
    options?.source && options.source !== "ALL"
      ? options.source.toLowerCase()
      : null;
  const query = options?.search?.trim().toLowerCase() ?? "";
  const limit = Math.min(400, Math.max(1, options?.limit ?? 200));

  const filtered = memoryBuffer.filter((entry) => {
    if (flowFilter && entry.flow !== flowFilter) return false;
    if (levelFilter && entry.level !== levelFilter) return false;
    if (sourceFilter && entry.source !== sourceFilter) return false;
    if (!query) return true;
    if (entry.step.toLowerCase().includes(query)) return true;
    if (entry.message?.toLowerCase().includes(query)) return true;
    if (entry.flow.toLowerCase().includes(query)) return true;
    if (entry.meta && JSON.stringify(entry.meta).toLowerCase().includes(query)) {
      return true;
    }
    return false;
  });

  return filtered.slice(-limit).reverse();
}

export function clearFlowLogs(): void {
  memoryBuffer.length = 0;
  try {
    if (fs.existsSync(LOG_FILE)) {
      fs.writeFileSync(LOG_FILE, "", "utf8");
    }
  } catch {
    // Non-fatal
  }
}
