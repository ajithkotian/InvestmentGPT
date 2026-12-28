import type { AgentDetail, AgentSummary } from "@/types/voice";

export interface HealthResponse {
  ok: boolean;
  envKeyConfigured: boolean;
  defaultAgentId: string | null;
  defaultAgentName: string | null;
  defaultConnectionType: "webrtc" | "websocket" | null;
  defaultDynamicVariables: string | null;
}

function buildHeaders(sessionApiKey?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (sessionApiKey && sessionApiKey.trim()) {
    headers["x-elevenlabs-api-key"] = sessionApiKey.trim();
  }
  return headers;
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.error === "string") return data.error;
    if (typeof data?.detail?.message === "string") return data.detail.message;
    if (typeof data?.detail === "string") return data.detail;
    return `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status} ${res.statusText})`;
  }
}

export async function fetchApiHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return res.json();
}

export async function fetchWorkspaceAgents(
  sessionApiKey?: string,
  search?: string
): Promise<AgentSummary[]> {
  const params = new URLSearchParams();
  if (search && search.trim()) params.set("search", search.trim());
  const qs = params.toString();
  const res = await fetch(`/api/agents${qs ? `?${qs}` : ""}`, {
    headers: buildHeaders(sessionApiKey),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  const data = await res.json();
  return Array.isArray(data?.agents) ? data.agents : [];
}

export async function fetchAgentDetail(
  agentId: string,
  sessionApiKey?: string
): Promise<AgentDetail> {
  const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}`, {
    headers: buildHeaders(sessionApiKey),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return res.json();
}

export async function fetchConversationToken(
  agentId: string,
  sessionApiKey?: string
): Promise<{ token: string; conversation_id?: string }> {
  const res = await fetch(
    `/api/conversation-token?agent_id=${encodeURIComponent(agentId)}`,
    {
      headers: buildHeaders(sessionApiKey),
    }
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return res.json();
}

export async function fetchSignedUrl(
  agentId: string,
  sessionApiKey?: string
): Promise<{ signed_url: string }> {
  const res = await fetch(
    `/api/signed-url?agent_id=${encodeURIComponent(agentId)}`,
    {
      headers: buildHeaders(sessionApiKey),
    }
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return res.json();
}
