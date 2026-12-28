import type {
  GeminiModelOption,
  GeminiVoiceOption,
  PodcastDialogueLine,
  PodcastEpisode,
  PodcastSourceOption,
  PodcastStyle,
} from "@/types/voice";

function buildHeaders(options?: {
  geminiApiKey?: string;
  elevenLabsApiKey?: string;
  contentType?: string;
}): HeadersInit {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options?.contentType) headers["Content-Type"] = options.contentType;
  if (options?.geminiApiKey?.trim()) {
    headers["x-gemini-api-key"] = options.geminiApiKey.trim();
  }
  if (options?.elevenLabsApiKey?.trim()) {
    headers["x-elevenlabs-api-key"] = options.elevenLabsApiKey.trim();
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.error === "string") message = data.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchPodcastConfig(): Promise<{
  geminiKeyConfigured: boolean;
  voices: GeminiVoiceOption[];
  scriptModels: GeminiModelOption[];
  ttsModels: GeminiModelOption[];
}> {
  const res = await fetch("/api/podcast/config");
  return parseJsonOrThrow(res);
}

export async function fetchPodcastSources(
  agentId: string,
  elevenLabsApiKey?: string
): Promise<{ sources: PodcastSourceOption[] }> {
  const qs = agentId ? `?agentId=${encodeURIComponent(agentId)}` : "";
  const res = await fetch(`/api/podcast/sources${qs}`, {
    headers: buildHeaders({ elevenLabsApiKey }),
  });
  return parseJsonOrThrow(res);
}

export async function fetchPodcastEpisodes(): Promise<PodcastEpisode[]> {
  const res = await fetch("/api/podcast/episodes");
  const data = await parseJsonOrThrow<{ episodes: PodcastEpisode[] }>(res);
  return Array.isArray(data.episodes) ? data.episodes : [];
}

export async function generatePodcastScriptApi(input: {
  geminiApiKey?: string;
  elevenLabsApiKey?: string;
  scriptModel: string;
  topic: string;
  style: PodcastStyle;
  tone: string;
  durationMinutes: number;
  host1Name: string;
  host2Name: string;
  selectedSourceIds: string[];
  agentId: string;
}): Promise<{
  title: string;
  scriptText: string;
  lines: PodcastDialogueLine[];
  sourceNames: string[];
}> {
  const res = await fetch("/api/podcast/generate-script", {
    method: "POST",
    headers: buildHeaders({
      geminiApiKey: input.geminiApiKey,
      elevenLabsApiKey: input.elevenLabsApiKey,
      contentType: "application/json",
    }),
    body: JSON.stringify({
      scriptModel: input.scriptModel,
      topic: input.topic,
      style: input.style,
      tone: input.tone,
      durationMinutes: input.durationMinutes,
      host1Name: input.host1Name,
      host2Name: input.host2Name,
      selectedSourceIds: input.selectedSourceIds,
      agentId: input.agentId,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function generatePodcastAudioApi(input: {
  geminiApiKey?: string;
  userId?: string;
  scriptModel: string;
  ttsModel: string;
  title: string;
  topic: string;
  style: PodcastStyle;
  tone: string;
  durationMinutes: number;
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  sourceNames: string[];
  scriptText: string;
}): Promise<PodcastEpisode> {
  const res = await fetch("/api/podcast/generate-audio", {
    method: "POST",
    headers: buildHeaders({
      geminiApiKey: input.geminiApiKey,
      contentType: "application/json",
    }),
    body: JSON.stringify({
      userId: input.userId,
      scriptModel: input.scriptModel,
      ttsModel: input.ttsModel,
      title: input.title,
      topic: input.topic,
      style: input.style,
      tone: input.tone,
      durationMinutes: input.durationMinutes,
      host1Name: input.host1Name,
      host1Voice: input.host1Voice,
      host2Name: input.host2Name,
      host2Voice: input.host2Voice,
      sourceNames: input.sourceNames,
      scriptText: input.scriptText,
    }),
  });
  const data = await parseJsonOrThrow<{ episode: PodcastEpisode }>(res);
  return data.episode;
}

export async function previewGeminiVoiceApi(input: {
  geminiApiKey?: string;
  ttsModel: string;
  voiceName: string;
  speakerName?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const res = await fetch("/api/podcast/preview-voice", {
    method: "POST",
    headers: buildHeaders({
      geminiApiKey: input.geminiApiKey,
      contentType: "application/json",
    }),
    body: JSON.stringify({
      ttsModel: input.ttsModel,
      voiceName: input.voiceName,
      speakerName: input.speakerName,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function deletePodcastEpisodeApi(id: string): Promise<void> {
  const res = await fetch(`/api/podcast/episodes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await parseJsonOrThrow(res);
}

export function getPodcastAudioUrl(id: string): string {
  return `/api/podcast/audio/${encodeURIComponent(id)}`;
}
