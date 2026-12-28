import type {
  ConnectionProtocol,
  HistoryMessage,
  HistorySession,
  HistorySessionStatus,
  HistorySessionSummary,
  HistoryUserSummary,
} from "@/types/voice";

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.error === "string") message = data.error;
    } catch {
      // Ignore invalid JSON body
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchHistoryUsers(): Promise<HistoryUserSummary[]> {
  const res = await fetch("/api/history/users");
  const data = await parseJsonOrThrow<{ users: HistoryUserSummary[] }>(res);
  return Array.isArray(data.users) ? data.users : [];
}

export async function fetchHistorySessions(options?: {
  userId?: string;
  search?: string;
  kind?: "all" | "conversation" | "podcast";
}): Promise<HistorySessionSummary[]> {
  const params = new URLSearchParams();
  if (options?.userId) params.set("userId", options.userId);
  if (options?.search?.trim()) params.set("search", options.search.trim());
  if (options?.kind && options.kind !== "all") params.set("kind", options.kind);
  const qs = params.toString();
  const res = await fetch(`/api/history/sessions${qs ? `?${qs}` : ""}`);
  const data = await parseJsonOrThrow<{ sessions: HistorySessionSummary[] }>(
    res
  );
  return Array.isArray(data.sessions) ? data.sessions : [];
}

export async function fetchHistorySession(
  id: string
): Promise<HistorySession> {
  const res = await fetch(`/api/history/sessions/${encodeURIComponent(id)}`);
  const data = await parseJsonOrThrow<{ session: HistorySession }>(res);
  return data.session;
}

export async function createHistorySessionApi(input: {
  conversationId?: string | null;
  userId?: string;
  agentId: string;
  agentName: string;
  connectionType: ConnectionProtocol;
  startedAt: string;
  messages: HistoryMessage[];
}): Promise<HistorySession> {
  const res = await fetch("/api/history/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseJsonOrThrow<{ session: HistorySession }>(res);
  return data.session;
}

export async function updateHistorySessionApi(
  id: string,
  patch: {
    conversationId?: string | null;
    userId?: string;
    status?: HistorySessionStatus;
    endedAt?: string | null;
    durationSecs?: number;
    interruptionCount?: number;
    endReason?: string;
    messages?: HistoryMessage[];
  }
): Promise<HistorySession> {
  const res = await fetch(`/api/history/sessions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonOrThrow<{ session: HistorySession }>(res);
  return data.session;
}

export async function deleteHistorySessionApi(id: string): Promise<void> {
  const res = await fetch(`/api/history/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function clearHistorySessionsApi(userId?: string): Promise<number> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const res = await fetch(`/api/history/sessions${qs}`, {
    method: "DELETE",
  });
  const data = await parseJsonOrThrow<{ removed: number }>(res);
  return data.removed ?? 0;
}

export async function fetchHistoryExport(
  userId?: string
): Promise<{ exportedAt: string; userId: string; sessions: HistorySession[] }> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const res = await fetch(`/api/history/export${qs}`);
  return parseJsonOrThrow(res);
}
