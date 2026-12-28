import fs from "fs";
import path from "path";
import crypto from "crypto";

export interface HistoryMessageRecord {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  speakerName?: string;
  originalContent?: string;
  timestamp: string;
  eventId?: number;
  interrupted?: boolean;
  corrected?: boolean;
  feedback?: "like" | "dislike";
  systemKind?: "connected" | "disconnected" | "interruption" | "info" | "error";
}

export type HistorySessionStatus = "active" | "completed" | "error";
export type HistorySessionKind = "conversation" | "podcast";

export interface HistoryPodcastMeta {
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  style: string;
  tone: string;
  topic: string;
  sourceNames: string[];
  scriptModel: string;
  ttsModel: string;
  audioBytes: number;
}

export interface HistorySessionRecord {
  id: string;
  kind?: HistorySessionKind;
  podcastEpisodeId?: string | null;
  podcastMeta?: HistoryPodcastMeta | null;
  conversationId: string | null;
  userId: string;
  agentId: string;
  agentName: string;
  title: string;
  connectionType: "webrtc" | "websocket";
  status: HistorySessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSecs: number;
  interruptionCount: number;
  endReason?: string;
  messages: HistoryMessageRecord[];
  updatedAt: string;
}

export interface HistorySessionSummaryRecord {
  id: string;
  kind: HistorySessionKind;
  podcastEpisodeId?: string | null;
  podcastMeta?: HistoryPodcastMeta | null;
  conversationId: string | null;
  userId: string;
  agentId: string;
  agentName: string;
  title: string;
  connectionType: "webrtc" | "websocket";
  status: HistorySessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSecs: number;
  interruptionCount: number;
  endReason?: string;
  messageCount: number;
  userMessageCount: number;
  agentMessageCount: number;
  preview: string;
  updatedAt: string;
}

export interface HistoryUserSummaryRecord {
  userId: string;
  sessionCount: number;
  totalMessages: number;
  totalInterruptions: number;
  lastActiveAt: string;
}

interface HistoryDatabase {
  version: 1;
  sessions: HistorySessionRecord[];
}

export const DEFAULT_USER_ID = "default";

const DB_DIR = path.resolve(process.cwd(), "data");
const DB_PATH = path.join(DB_DIR, "history.db.json");

function normalizeUserId(userId?: string | null): string {
  const trimmed = typeof userId === "string" ? userId.trim() : "";
  return trimmed || DEFAULT_USER_ID;
}

function generateId(): string {
  if (typeof crypto.randomUUID === "function") {
    return `sess_${crypto.randomUUID()}`;
  }
  return `sess_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
}

function deriveTitle(
  messages: HistoryMessageRecord[],
  agentName: string,
  explicitTitle?: string
): string {
  if (explicitTitle && explicitTitle.trim()) return explicitTitle.trim();
  const firstUserMsg = messages.find(
    (m) => m.role === "user" && m.content.trim().length > 0
  );
  if (firstUserMsg) {
    const clean = firstUserMsg.content.replace(/\s+/g, " ").trim();
    return clean.length > 64 ? `${clean.slice(0, 61)}…` : clean;
  }
  return `${agentName || "Voice Agent"} session`;
}

function derivePreview(
  messages: HistoryMessageRecord[],
  kind?: HistorySessionKind
): string {
  const lastContent = [...messages]
    .reverse()
    .find((m) => m.role !== "system" && m.content.trim().length > 0);
  if (!lastContent) return "No spoken turns recorded";
  const prefix =
    kind === "podcast" && lastContent.speakerName
      ? `${lastContent.speakerName}: `
      : lastContent.role === "user"
      ? "You: "
      : "Agent: ";
  const clean = lastContent.content.replace(/\s+/g, " ").trim();
  const text = `${prefix}${clean}`;
  return text.length > 100 ? `${text.slice(0, 97)}…` : text;
}

function sanitizeMessages(raw: unknown): HistoryMessageRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: HistoryMessageRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const role =
      obj.role === "user" || obj.role === "agent" || obj.role === "system"
        ? obj.role
        : null;
    if (!role || typeof obj.content !== "string") continue;
    const record: HistoryMessageRecord = {
      id:
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id
          : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      role,
      content: obj.content,
      timestamp:
        typeof obj.timestamp === "string" && obj.timestamp
          ? obj.timestamp
          : new Date().toISOString(),
    };
    if (typeof obj.speakerName === "string" && obj.speakerName.trim()) {
      record.speakerName = obj.speakerName.trim();
    }
    if (typeof obj.originalContent === "string") {
      record.originalContent = obj.originalContent;
    }
    if (typeof obj.eventId === "number") {
      record.eventId = obj.eventId;
    }
    if (typeof obj.interrupted === "boolean") {
      record.interrupted = obj.interrupted;
    }
    if (typeof obj.corrected === "boolean") {
      record.corrected = obj.corrected;
    }
    if (obj.feedback === "like" || obj.feedback === "dislike") {
      record.feedback = obj.feedback;
    }
    if (
      obj.systemKind === "connected" ||
      obj.systemKind === "disconnected" ||
      obj.systemKind === "interruption" ||
      obj.systemKind === "info" ||
      obj.systemKind === "error"
    ) {
      record.systemKind = obj.systemKind;
    }
    out.push(record);
  }
  return out;
}

function readDb(): HistoryDatabase {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return { version: 1, sessions: [] };
    }
    const raw = fs.readFileSync(DB_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<HistoryDatabase>;
    if (!Array.isArray(parsed.sessions)) {
      return { version: 1, sessions: [] };
    }
    return { version: 1, sessions: parsed.sessions };
  } catch {
    return { version: 1, sessions: [] };
  }
}

function writeDb(db: HistoryDatabase): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(db, null, 2);
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf8");
  try {
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    // Fallback for Windows file-locking edge cases
    fs.writeFileSync(DB_PATH, serialized, "utf8");
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

function toSummary(session: HistorySessionRecord): HistorySessionSummaryRecord {
  const kind: HistorySessionKind =
    session.kind === "podcast" ? "podcast" : "conversation";
  const userMessageCount = session.messages.filter((m) => m.role === "user").length;
  const agentMessageCount = session.messages.filter((m) => m.role === "agent").length;
  return {
    id: session.id,
    kind,
    podcastEpisodeId: session.podcastEpisodeId ?? null,
    podcastMeta: session.podcastMeta ?? null,
    conversationId: session.conversationId,
    userId: session.userId,
    agentId: session.agentId,
    agentName: session.agentName,
    title: session.title,
    connectionType: session.connectionType,
    status: session.status,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationSecs: session.durationSecs,
    interruptionCount: session.interruptionCount,
    endReason: session.endReason,
    messageCount: userMessageCount + agentMessageCount,
    userMessageCount,
    agentMessageCount,
    preview: derivePreview(session.messages, kind),
    updatedAt: session.updatedAt,
  };
}

export function listHistoryUsers(): HistoryUserSummaryRecord[] {
  const db = readDb();
  const map = new Map<string, HistoryUserSummaryRecord>();
  for (const s of db.sessions) {
    const uid = normalizeUserId(s.userId);
    const nonSystem = s.messages.filter((m) => m.role !== "system").length;
    const existing = map.get(uid);
    if (!existing) {
      map.set(uid, {
        userId: uid,
        sessionCount: 1,
        totalMessages: nonSystem,
        totalInterruptions: s.interruptionCount || 0,
        lastActiveAt: s.updatedAt || s.startedAt,
      });
    } else {
      existing.sessionCount += 1;
      existing.totalMessages += nonSystem;
      existing.totalInterruptions += s.interruptionCount || 0;
      const candidate = s.updatedAt || s.startedAt;
      if (candidate > existing.lastActiveAt) {
        existing.lastActiveAt = candidate;
      }
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    b.lastActiveAt.localeCompare(a.lastActiveAt)
  );
}

export function listHistorySessions(options?: {
  userId?: string | null;
  search?: string | null;
  kind?: string | null;
}): HistorySessionSummaryRecord[] {
  const db = readDb();
  const filterUser =
    options?.userId && options.userId !== "__all__"
      ? normalizeUserId(options.userId)
      : null;
  const filterKind =
    options?.kind === "podcast" || options?.kind === "conversation"
      ? options.kind
      : null;
  const query = options?.search?.trim().toLowerCase() ?? "";

  return db.sessions
    .filter((s) => {
      const sKind: HistorySessionKind =
        s.kind === "podcast" ? "podcast" : "conversation";
      if (filterKind && sKind !== filterKind) return false;
      if (filterUser && normalizeUserId(s.userId) !== filterUser) return false;
      if (!query) return true;
      if (s.title.toLowerCase().includes(query)) return true;
      if (s.agentName.toLowerCase().includes(query)) return true;
      if (s.userId.toLowerCase().includes(query)) return true;
      if (s.conversationId?.toLowerCase().includes(query)) return true;
      if (s.podcastMeta?.topic?.toLowerCase().includes(query)) return true;
      return s.messages.some((m) => m.content.toLowerCase().includes(query));
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map(toSummary);
}

export function getHistorySession(id: string): HistorySessionRecord | null {
  const db = readDb();
  return db.sessions.find((s) => s.id === id) ?? null;
}

export function getHistorySessionsFull(userId?: string | null): HistorySessionRecord[] {
  const db = readDb();
  const filterUser =
    userId && userId !== "__all__" ? normalizeUserId(userId) : null;
  return db.sessions
    .filter((s) => (!filterUser ? true : normalizeUserId(s.userId) === filterUser))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function createHistorySession(input: {
  conversationId?: string | null;
  userId?: string | null;
  agentId?: string;
  agentName?: string;
  title?: string;
  connectionType?: "webrtc" | "websocket";
  startedAt?: string;
  messages?: unknown;
}): HistorySessionRecord {
  const db = readDb();
  const now = new Date().toISOString();
  const userId = normalizeUserId(input.userId);
  const agentName =
    typeof input.agentName === "string" && input.agentName.trim()
      ? input.agentName.trim()
      : "Voice Agent";
  const messages = sanitizeMessages(input.messages);

  const session: HistorySessionRecord = {
    id: generateId(),
    conversationId:
      typeof input.conversationId === "string" && input.conversationId.trim()
        ? input.conversationId.trim()
        : null,
    userId,
    agentId: typeof input.agentId === "string" ? input.agentId.trim() : "",
    agentName,
    title: deriveTitle(messages, agentName, input.title),
    connectionType: input.connectionType === "websocket" ? "websocket" : "webrtc",
    status: "active",
    startedAt:
      typeof input.startedAt === "string" && input.startedAt
        ? input.startedAt
        : now,
    endedAt: null,
    durationSecs: 0,
    interruptionCount: 0,
    messages,
    updatedAt: now,
  };

  db.sessions.unshift(session);
  writeDb(db);
  return session;
}

export function updateHistorySession(
  id: string,
  patch: {
    conversationId?: string | null;
    userId?: string | null;
    title?: string;
    status?: HistorySessionStatus;
    endedAt?: string | null;
    durationSecs?: number;
    interruptionCount?: number;
    endReason?: string;
    messages?: unknown;
  }
): HistorySessionRecord | null {
  const db = readDb();
  const idx = db.sessions.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const existing = db.sessions[idx];
  const nextMessages =
    patch.messages !== undefined
      ? sanitizeMessages(patch.messages)
      : existing.messages;
  const nextStatus: HistorySessionStatus =
    patch.status === "active" ||
    patch.status === "completed" ||
    patch.status === "error"
      ? patch.status
      : existing.status;

  const updated: HistorySessionRecord = {
    ...existing,
    conversationId:
      patch.conversationId !== undefined
        ? patch.conversationId
        : existing.conversationId,
    userId:
      patch.userId !== undefined
        ? normalizeUserId(patch.userId)
        : existing.userId,
    status: nextStatus,
    endedAt: patch.endedAt !== undefined ? patch.endedAt : existing.endedAt,
    durationSecs:
      typeof patch.durationSecs === "number" && Number.isFinite(patch.durationSecs)
        ? Math.max(0, Math.round(patch.durationSecs))
        : existing.durationSecs,
    interruptionCount:
      typeof patch.interruptionCount === "number" &&
      Number.isFinite(patch.interruptionCount)
        ? Math.max(0, Math.round(patch.interruptionCount))
        : existing.interruptionCount,
    endReason:
      typeof patch.endReason === "string" ? patch.endReason : existing.endReason,
    messages: nextMessages,
    title: deriveTitle(
      nextMessages,
      existing.agentName,
      patch.title !== undefined ? patch.title : undefined
    ),
    updatedAt: new Date().toISOString(),
  };

  db.sessions[idx] = updated;
  writeDb(db);
  return updated;
}

export function upsertPodcastHistorySession(episode: {
  id: string;
  userId?: string | null;
  title: string;
  topic: string;
  style: string;
  tone: string;
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  scriptModel: string;
  ttsModel: string;
  sourceNames: string[];
  lines: Array<{ speaker: string; text: string }>;
  audioBytes: number;
  estimatedDurationSecs: number;
  createdAt: string;
}): HistorySessionRecord {
  const db = readDb();
  const existingIdx = db.sessions.findIndex(
    (s) => s.kind === "podcast" && s.podcastEpisodeId === episode.id
  );
  if (existingIdx !== -1) {
    return db.sessions[existingIdx];
  }

  const baseMs = new Date(episode.createdAt).getTime() || Date.now();
  const messages: HistoryMessageRecord[] = episode.lines.map((line, i) => ({
    id: `podmsg_${episode.id}_${i}`,
    role:
      line.speaker.toLowerCase() === episode.host1Name.toLowerCase()
        ? "user"
        : "agent",
    speakerName: line.speaker,
    content: line.text,
    timestamp: new Date(baseMs + i * 1000).toISOString(),
  }));

  const record: HistorySessionRecord = {
    id: `hist_${episode.id}`,
    kind: "podcast",
    podcastEpisodeId: episode.id,
    podcastMeta: {
      host1Name: episode.host1Name,
      host1Voice: episode.host1Voice,
      host2Name: episode.host2Name,
      host2Voice: episode.host2Voice,
      style: episode.style,
      tone: episode.tone,
      topic: episode.topic,
      sourceNames: episode.sourceNames,
      scriptModel: episode.scriptModel,
      ttsModel: episode.ttsModel,
      audioBytes: episode.audioBytes,
    },
    conversationId: episode.id,
    userId: normalizeUserId(episode.userId),
    agentId: "",
    agentName: `Podcast (${episode.host1Name} & ${episode.host2Name})`,
    title: episode.title,
    connectionType: "webrtc",
    status: "completed",
    startedAt: episode.createdAt,
    endedAt: new Date(
      baseMs + Math.max(1, episode.estimatedDurationSecs) * 1000
    ).toISOString(),
    durationSecs: Math.max(1, Math.round(episode.estimatedDurationSecs)),
    interruptionCount: 0,
    endReason: `AI Podcast · ${episode.host1Voice} & ${episode.host2Voice}`,
    messages,
    updatedAt: episode.createdAt,
  };

  db.sessions.unshift(record);
  writeDb(db);
  return record;
}

export function deletePodcastFromHistory(podcastEpisodeId: string): boolean {
  const db = readDb();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter(
    (s) => !(s.kind === "podcast" && s.podcastEpisodeId === podcastEpisodeId)
  );
  if (db.sessions.length === before) return false;
  writeDb(db);
  return true;
}

export function deleteHistorySession(id: string): {
  deleted: boolean;
  podcastEpisodeId: string | null;
} {
  const db = readDb();
  const target = db.sessions.find((s) => s.id === id);
  if (!target) return { deleted: false, podcastEpisodeId: null };
  db.sessions = db.sessions.filter((s) => s.id !== id);
  writeDb(db);
  return {
    deleted: true,
    podcastEpisodeId: target.podcastEpisodeId ?? null,
  };
}

export function clearHistorySessions(userId?: string | null): number {
  const db = readDb();
  const before = db.sessions.length;
  if (!userId || userId === "__all__") {
    db.sessions = [];
  } else {
    const normalized = normalizeUserId(userId);
    db.sessions = db.sessions.filter(
      (s) => normalizeUserId(s.userId) !== normalized
    );
  }
  const removed = before - db.sessions.length;
  if (removed > 0) writeDb(db);
  return removed;
}
