import type {
  ElevenLabsKbOverview,
  KbArticle,
  KbArticleSource,
  KbSourceDef,
  UbsSourceSyncStatus,
} from "@/types/voice";

function buildHeaders(
  sessionApiKey?: string,
  contentType?: string
): HeadersInit {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (contentType) headers["Content-Type"] = contentType;
  if (sessionApiKey && sessionApiKey.trim()) {
    headers["x-elevenlabs-api-key"] = sessionApiKey.trim();
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.error === "string") message = data.error;
      else if (typeof data?.detail?.message === "string")
        message = data.detail.message;
      else if (typeof data?.detail === "string") message = data.detail;
    } catch {
      // Ignore parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchLocalKbArticles(): Promise<{
  articles: KbArticle[];
  lastSyncResults: UbsSourceSyncStatus[];
  sources: KbSourceDef[];
}> {
  const res = await fetch("/api/kb/articles");
  return parseJsonOrThrow(res);
}

export async function triggerUbsSync(): Promise<{
  results: UbsSourceSyncStatus[];
  articles: KbArticle[];
}> {
  const res = await fetch("/api/kb/ubs-sync", { method: "POST" });
  return parseJsonOrThrow(res);
}

export async function addLocalKbArticle(input: {
  title: string;
  url?: string;
  content: string;
  summary?: string;
  source?: KbArticleSource;
  publishedAt?: string;
}): Promise<{ article: KbArticle; duplicate: boolean }> {
  const res = await fetch("/api/kb/articles", {
    method: "POST",
    headers: buildHeaders(undefined, "application/json"),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function deleteLocalKbArticle(id: string): Promise<void> {
  const res = await fetch(`/api/kb/articles/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await parseJsonOrThrow(res);
}

export async function submitArticleToElevenLabs(
  articleId: string,
  options: {
    agentId: string;
    sessionApiKey?: string;
    mode?: "text" | "url";
    attachToAgent?: boolean;
  }
): Promise<{
  article: KbArticle;
  documentId: string;
  ragIndex: { status?: string; model?: string; progress_percentage?: number } | null;
  attached: boolean;
}> {
  const res = await fetch(
    `/api/kb/articles/${encodeURIComponent(articleId)}/submit`,
    {
      method: "POST",
      headers: buildHeaders(options.sessionApiKey, "application/json"),
      body: JSON.stringify({
        agentId: options.agentId,
        mode: options.mode ?? "text",
        attachToAgent: options.attachToAgent ?? true,
      }),
    }
  );
  return parseJsonOrThrow(res);
}

export async function fetchElevenLabsKbOverview(
  agentId: string,
  sessionApiKey?: string
): Promise<ElevenLabsKbOverview> {
  const qs = agentId ? `?agentId=${encodeURIComponent(agentId)}` : "";
  const res = await fetch(`/api/kb/elevenlabs${qs}`, {
    headers: buildHeaders(sessionApiKey),
  });
  return parseJsonOrThrow(res);
}

export async function submitUrlToElevenLabs(options: {
  url: string;
  name?: string;
  agentId: string;
  sessionApiKey?: string;
  attachToAgent?: boolean;
}): Promise<{
  documentId: string;
  name: string;
  ragIndex: { status?: string; model?: string } | null;
  attached: boolean;
}> {
  const res = await fetch("/api/kb/url", {
    method: "POST",
    headers: buildHeaders(options.sessionApiKey, "application/json"),
    body: JSON.stringify({
      url: options.url,
      name: options.name,
      agentId: options.agentId,
      attachToAgent: options.attachToAgent ?? true,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function uploadLocalDocToElevenLabs(
  file: File,
  options: {
    name?: string;
    agentId: string;
    sessionApiKey?: string;
    attachToAgent?: boolean;
  }
): Promise<{
  documentId: string;
  name: string;
  ragIndex: { status?: string; model?: string } | null;
  attached: boolean;
}> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const contentBase64 = btoa(binary);

  const res = await fetch("/api/kb/upload", {
    method: "POST",
    headers: buildHeaders(options.sessionApiKey, "application/json"),
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      contentBase64,
      name: options.name?.trim() || file.name,
      agentId: options.agentId,
      attachToAgent: options.attachToAgent ?? true,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function computeRagIndex(
  docId: string,
  options: { agentId: string; sessionApiKey?: string }
): Promise<{ status?: string; model?: string; progress_percentage?: number }> {
  const res = await fetch(`/api/kb/index/${encodeURIComponent(docId)}`, {
    method: "POST",
    headers: buildHeaders(options.sessionApiKey, "application/json"),
    body: JSON.stringify({ agentId: options.agentId }),
  });
  return parseJsonOrThrow(res);
}

export async function toggleAgentDocumentAttachment(options: {
  agentId: string;
  docId: string;
  docName: string;
  docType: string;
  attach: boolean;
  sessionApiKey?: string;
}): Promise<{ ok: boolean; attachedCount: number }> {
  const res = await fetch("/api/kb/agent-docs", {
    method: "PATCH",
    headers: buildHeaders(options.sessionApiKey, "application/json"),
    body: JSON.stringify({
      agentId: options.agentId,
      docId: options.docId,
      docName: options.docName,
      docType: options.docType,
      attach: options.attach,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function deleteElevenLabsKbDoc(
  docId: string,
  options: { agentId?: string; sessionApiKey?: string }
): Promise<void> {
  const qs = options.agentId
    ? `?agentId=${encodeURIComponent(options.agentId)}`
    : "";
  const res = await fetch(`/api/kb/elevenlabs/${encodeURIComponent(docId)}${qs}`, {
    method: "DELETE",
    headers: buildHeaders(options.sessionApiKey),
  });
  await parseJsonOrThrow(res);
}

export async function enforceStrictGroundingOnAgent(
  agentId: string,
  sessionApiKey?: string
): Promise<{ ok: boolean; strictGroundingEnabled: boolean }> {
  const res = await fetch("/api/kb/enforce-strict-grounding", {
    method: "POST",
    headers: buildHeaders(sessionApiKey, "application/json"),
    body: JSON.stringify({ agentId }),
  });
  return parseJsonOrThrow(res);
}
