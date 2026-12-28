import fs from "fs";
import path from "path";
import https from "https";
import crypto from "crypto";
import { logFlow } from "./logger";

export interface GeminiVoiceOption {
  id: string;
  label: string;
  tone: string;
  genderHint: string;
}

export const GEMINI_VOICES: GeminiVoiceOption[] = [
  { id: "Kore", label: "Kore", tone: "Firm & crisp", genderHint: "Female" },
  { id: "Charon", label: "Charon", tone: "Informative & calm", genderHint: "Male" },
  { id: "Zephyr", label: "Zephyr", tone: "Bright & clear", genderHint: "Female" },
  { id: "Puck", label: "Puck", tone: "Upbeat & lively", genderHint: "Male" },
  { id: "Aoede", label: "Aoede", tone: "Breezy & warm", genderHint: "Female" },
  { id: "Orus", label: "Orus", tone: "Steady & composed", genderHint: "Male" },
  { id: "Leda", label: "Leda", tone: "Youthful & articulate", genderHint: "Female" },
  { id: "Fenrir", label: "Fenrir", tone: "Excitable & expressive", genderHint: "Male" },
  { id: "Sulafat", label: "Sulafat", tone: "Warm & inviting", genderHint: "Female" },
  { id: "Achird", label: "Achird", tone: "Friendly & relaxed", genderHint: "Male" },
  { id: "Gacrux", label: "Gacrux", tone: "Mature & authoritative", genderHint: "Female" },
  { id: "Algenib", label: "Algenib", tone: "Gravelly & grounded", genderHint: "Male" },
  { id: "Vindemiatrix", label: "Vindemiatrix", tone: "Gentle & thoughtful", genderHint: "Female" },
  { id: "Enceladus", label: "Enceladus", tone: "Breathy & smooth", genderHint: "Male" },
];

export const GEMINI_SCRIPT_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Fast Lite (Recommended)" },
  { id: "gemini-3.5-flash", label: "Balanced" },
  { id: "gemini-3-flash-preview", label: "Preview" },
] as const;

export const GEMINI_TTS_MODELS = [
  { id: "gemini-3.1-flash-tts-preview", label: "Studio Speech (Recommended)" },
  { id: "gemini-2.5-flash-preview-tts", label: "Classic Speech (Fallback)" },
] as const;

export interface PodcastDialogueLine {
  speaker: string;
  text: string;
}

export interface PodcastEpisodeRecord {
  id: string;
  userId?: string;
  title: string;
  topic: string;
  style: string;
  tone: string;
  durationMinutes: number;
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  scriptModel: string;
  ttsModel: string;
  sourceNames: string[];
  scriptText: string;
  lines: PodcastDialogueLine[];
  audioFile: string;
  audioBytes: number;
  estimatedDurationSecs: number;
  createdAt: string;
}

interface PodcastDb {
  version: 1;
  episodes: PodcastEpisodeRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const PODCAST_DIR = path.join(DATA_DIR, "podcasts");
const EPISODES_PATH = path.join(PODCAST_DIR, "episodes.json");

function ensurePodcastDir(): void {
  if (!fs.existsSync(PODCAST_DIR)) {
    fs.mkdirSync(PODCAST_DIR, { recursive: true });
  }
}

function readEpisodesDb(): PodcastDb {
  try {
    if (!fs.existsSync(EPISODES_PATH)) {
      return { version: 1, episodes: [] };
    }
    const raw = fs.readFileSync(EPISODES_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<PodcastDb>;
    return {
      version: 1,
      episodes: Array.isArray(parsed.episodes) ? parsed.episodes : [],
    };
  } catch {
    return { version: 1, episodes: [] };
  }
}

function writeEpisodesDb(db: PodcastDb): void {
  ensurePodcastDir();
  const serialized = JSON.stringify(db, null, 2);
  const tmpPath = `${EPISODES_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf8");
  try {
    fs.renameSync(tmpPath, EPISODES_PATH);
  } catch {
    fs.writeFileSync(EPISODES_PATH, serialized, "utf8");
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

export function listPodcastEpisodes(): PodcastEpisodeRecord[] {
  return readEpisodesDb()
    .episodes.map((e) => ({
      ...e,
      userId:
        typeof e.userId === "string" && e.userId.trim()
          ? e.userId.trim()
          : "default",
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getPodcastEpisode(id: string): PodcastEpisodeRecord | null {
  return readEpisodesDb().episodes.find((e) => e.id === id) ?? null;
}

export function getPodcastAudioPath(id: string): string | null {
  const episode = getPodcastEpisode(id);
  if (!episode) return null;
  const safeFile = path.basename(episode.audioFile);
  const fullPath = path.join(PODCAST_DIR, safeFile);
  return fs.existsSync(fullPath) ? fullPath : null;
}

export function deletePodcastEpisode(id: string): boolean {
  const db = readEpisodesDb();
  const target = db.episodes.find((e) => e.id === id);
  if (!target) return false;
  db.episodes = db.episodes.filter((e) => e.id !== id);
  writeEpisodesDb(db);
  const safeFile = path.basename(target.audioFile);
  const fullPath = path.join(PODCAST_DIR, safeFile);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // Non-fatal
  }
  return true;
}

/**
 * Wraps raw 16-bit signed linear PCM audio (24 kHz mono by default from Gemini TTS)
 * in a standard 44-byte RIFF/WAV container so browsers can play and seek natively.
 */
export function pcm16ToWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = PCM (1)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  const rate = match ? Number(match[1]) : 24000;
  return Number.isFinite(rate) && rate >= 8000 && rate <= 96000 ? rate : 24000;
}

function callGeminiGenerateContent(
  model: string,
  apiKey: string,
  payload: Record<string, unknown>,
  timeoutMs = 120000
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const safeModel = model.replace(/[^a-zA-Z0-9._-]/g, "");
    const req = https.request(
      {
        hostname: "generativelanguage.googleapis.com",
        port: 443,
        path: `/v1beta/models/${encodeURIComponent(safeModel)}:generateContent`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
          "x-goog-api-key": apiKey,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(text) as Record<string, unknown>;
          } catch {
            reject(
              new Error(`Invalid JSON from speech service (${res.statusCode ?? 500})`)
            );
            return;
          }
          const status = res.statusCode ?? 500;
          if (status < 200 || status >= 300) {
            const errObj = parsed.error as
              | { message?: string; status?: string }
              | undefined;
            reject(
              new Error(
                errObj?.message ||
                  `Speech service error (${status}${
                    errObj?.status ? ` ${errObj.status}` : ""
                  })`
              )
            );
            return;
          }
          resolve(parsed);
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("Speech service request timed out"));
    });
    req.write(body);
    req.end();
  });
}

function stripHtmlSimple(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanKnowledgeText(raw: string): string {
  return /<[a-z][\s\S]*>/i.test(raw) ? stripHtmlSimple(raw) : raw.trim();
}

export function parseDialogueLines(
  scriptText: string,
  host1Name: string,
  host2Name: string
): PodcastDialogueLine[] {
  const lines: PodcastDialogueLine[] = [];
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const speakerRegex = new RegExp(
    `^\\s*\\**(${escape(host1Name)}|${escape(host2Name)})\\**\\s*:\\s*(.+)$`,
    "i"
  );

  for (const rawLine of scriptText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match = trimmed.match(speakerRegex);
    if (match) {
      const normalizedSpeaker =
        match[1].toLowerCase() === host1Name.toLowerCase()
          ? host1Name
          : host2Name;
      lines.push({ speaker: normalizedSpeaker, text: match[2].trim() });
    } else if (lines.length > 0) {
      lines[lines.length - 1].text += ` ${trimmed}`;
    }
  }
  return lines;
}

export async function generatePodcastScript(params: {
  apiKey: string;
  model: string;
  topic: string;
  style: string;
  tone: string;
  durationMinutes: number;
  host1Name: string;
  host2Name: string;
  sourceContext: string;
  sourceNames: string[];
}): Promise<{
  title: string;
  scriptText: string;
  lines: PodcastDialogueLine[];
}> {
  const mins = Math.min(4, Math.max(1, params.durationMinutes || 2));
  const targetWords = mins * 155; // ~150-160 spoken words per minute for natural dialogue

  const styleGuide: Record<string, string> = {
    deep_dive:
      "NotebookLM Deep Dive style: engaging back-and-forth curiosity, crisp analogies, 'Wait, that's interesting—why?' follow-ups, smooth build-up from headline to practical takeaway.",
    executive_brief:
      "Executive Brief style: punchy, high-signal institutional summary with clear takeaways, risks, and market positioning highlights.",
    debate:
      "Debate & Counterpoint style: Host 1 presents the bull/base case from the sources while Host 2 probes risks, valuation tensions, and alternative scenarios cited in the sources.",
    qa:
      "Q&A Explainer style: Host 1 asks smart investor questions and Host 2 breaks down the exact findings from the research clearly and accessibly.",
  };

  const prompt = `You are writing an authentic, captivating two-host audio podcast script modeled after Google NotebookLM's Audio Overview.

STRICT GROUNDING RULES:
- Base every single fact, statistic, forecast, sector view, currency, commodity, and risk EXCLUSIVELY on the KNOWLEDGE BASE SOURCES below.
- Do NOT invent figures, use outside general knowledge, or cite any banks/institutions not present in the sources.
- If the topic isn't fully covered in the sources, acknowledge that naturally on air and pivot to what the sources DO cover.

EPISODE SPEC:
- Topic focus: ${params.topic || "Key highlights and investment themes from the knowledge base"}
- Format: ${styleGuide[params.style] || styleGuide.deep_dive}
- Tone & pacing: ${params.tone || "Conversational and insightful"}
- Target duration: about ${mins} minute(s) (~${targetWords - 25} to ${targetWords + 30} spoken words total)
- Hosts: ONLY two speakers — "${params.host1Name}" and "${params.host2Name}".
- Write naturally for speech (spell out percentages like "fifteen percent", years like "twenty twenty-seven", avoid bullet points, markdown, stage directions in brackets, or parenthetical sound effects).
- Include natural conversational rhythm: brief reactions, follow-up questions, smooth handoffs, and a crisp closing takeaway.

OUTPUT FORMAT (strictly follow this):
Line 1: TITLE: <Short compelling episode title>
Blank line
Dialogue lines formatted EXACTLY as:
${params.host1Name}: <spoken dialogue>
${params.host2Name}: <spoken dialogue>
(Alternate naturally for ~10 to 16 crisp turns totaling ~${targetWords} words.)

KNOWLEDGE BASE SOURCES (${params.sourceNames.join(", ")}):
${params.sourceContext.slice(0, 65000)}`;

  const startMs = Date.now();
  logFlow("info", "PODCAST", "script.start", {
    model: params.model,
    topic: params.topic || "General briefing",
    style: params.style,
    durationMinutes: mins,
    targetWords,
    sourceCount: params.sourceNames.length,
    sourceChars: params.sourceContext.length,
  });

  const response = await callGeminiGenerateContent(params.model, params.apiKey, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.75,
    },
  });

  const candidates = response.candidates as
    | Array<{ content?: { parts?: Array<{ text?: string }> } }>
    | undefined;
  const rawText = (candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("\n")
    .trim();

  if (!rawText) {
    throw new Error("The script generator returned an empty response.");
  }

  let title = params.topic.trim() || "InvestorGPT Market Briefing";
  const bodyLines: string[] = [];
  for (const line of rawText.split(/\r?\n/)) {
    const titleMatch = line.match(/^\s*\**TITLE\**\s*:\s*(.+)$/i);
    if (titleMatch) {
      title = titleMatch[1].replace(/^\*+|\*+$/g, "").trim();
    } else {
      bodyLines.push(line);
    }
  }

  const cleanedScript = bodyLines.join("\n").trim();
  const parsedLines = parseDialogueLines(
    cleanedScript,
    params.host1Name,
    params.host2Name
  );
  const normalizedScriptText =
    parsedLines.length > 0
      ? parsedLines.map((l) => `${l.speaker}: ${l.text}`).join("\n\n")
      : cleanedScript;

  const wordCount = normalizedScriptText.split(/\s+/).filter(Boolean).length;
  logFlow(
    "info",
    "PODCAST",
    "script.done",
    {
      model: params.model,
      title,
      turns: parsedLines.length,
      wordCount,
    },
    { durationMs: Date.now() - startMs }
  );

  return {
    title,
    scriptText: normalizedScriptText,
    lines: parsedLines,
  };
}

export async function synthesizeAndSavePodcast(params: {
  apiKey: string;
  userId?: string;
  ttsModel: string;
  scriptModel: string;
  title: string;
  topic: string;
  style: string;
  tone: string;
  durationMinutes: number;
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  sourceNames: string[];
  scriptText: string;
}): Promise<PodcastEpisodeRecord> {
  const host1 = params.host1Name.trim() || "Maya";
  const host2 = params.host2Name.trim() || "Alex";
  const toneInstruction = params.tone || "warm, conversational, engaging";

  const ttsPrompt = `TTS the following ${toneInstruction} two-host podcast conversation between ${host1} and ${host2}. Keep pacing natural and lively like a financial deep-dive podcast:\n\n${params.scriptText}`;
  const startMs = Date.now();
  logFlow("info", "PODCAST", "audio.tts_start", {
    model: params.ttsModel,
    host1: `${host1} (${params.host1Voice || "Kore"})`,
    host2: `${host2} (${params.host2Voice || "Charon"})`,
    scriptChars: params.scriptText.length,
  });

  const response = await callGeminiGenerateContent(
    params.ttsModel,
    params.apiKey,
    {
      contents: [{ parts: [{ text: ttsPrompt }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: host1,
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: params.host1Voice || "Kore",
                  },
                },
              },
              {
                speaker: host2,
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: params.host2Voice || "Charon",
                  },
                },
              },
            ],
          },
        },
      },
    },
    180000
  );

  const candidates = response.candidates as
    | Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>
    | undefined;
  const audioPart = candidates?.[0]?.content?.parts?.find(
    (p) => p.inlineData?.data
  )?.inlineData;

  if (!audioPart?.data) {
    throw new Error("Speech synthesis did not return audio data.");
  }

  const rawBuffer = Buffer.from(audioPart.data, "base64");
  const sampleRate = parseSampleRateFromMime(audioPart.mimeType);
  const isAlreadyWav =
    rawBuffer.length > 12 &&
    rawBuffer.subarray(0, 4).toString("ascii") === "RIFF";
  const wavBuffer = isAlreadyWav
    ? rawBuffer
    : pcm16ToWav(rawBuffer, sampleRate, 1, 16);

  // Estimate duration from PCM byte length (2 bytes per sample, mono)
  const pcmBytes = Math.max(0, wavBuffer.length - 44);
  const estimatedDurationSecs = Math.max(
    1,
    Math.round(pcmBytes / (sampleRate * 2))
  );

  ensurePodcastDir();
  const id =
    typeof crypto.randomUUID === "function"
      ? `pod_${crypto.randomUUID()}`
      : `pod_${Date.now()}_${crypto.randomBytes(5).toString("hex")}`;
  const audioFile = `${id}.wav`;
  fs.writeFileSync(path.join(PODCAST_DIR, audioFile), wavBuffer);

  const lines = parseDialogueLines(params.scriptText, host1, host2);
  const record: PodcastEpisodeRecord = {
    id,
    userId: params.userId?.trim() || "default",
    title: params.title.trim() || "InvestorGPT Podcast",
    topic: params.topic.trim(),
    style: params.style,
    tone: params.tone,
    durationMinutes: params.durationMinutes,
    host1Name: host1,
    host1Voice: params.host1Voice,
    host2Name: host2,
    host2Voice: params.host2Voice,
    scriptModel: params.scriptModel,
    ttsModel: params.ttsModel,
    sourceNames: params.sourceNames,
    scriptText: params.scriptText,
    lines,
    audioFile,
    audioBytes: wavBuffer.length,
    estimatedDurationSecs,
    createdAt: new Date().toISOString(),
  };

  const db = readEpisodesDb();
  db.episodes.unshift(record);
  writeEpisodesDb(db);
  logFlow(
    "info",
    "PODCAST",
    "audio.saved",
    {
      episodeId: id,
      userId: record.userId,
      title: record.title,
      sampleRate,
      wavBytes: wavBuffer.length,
      durationSecs: estimatedDurationSecs,
      turns: lines.length,
    },
    { durationMs: Date.now() - startMs }
  );
  return record;
}

export async function synthesizeVoicePreview(params: {
  apiKey: string;
  ttsModel: string;
  voiceName: string;
  speakerName?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const sampleLine = `Hi, I'm ${
    params.speakerName?.trim() || params.voiceName
  }. Welcome to your InvestorGPT briefing, grounded strictly in your research library.`;
  const startMs = Date.now();
  logFlow("info", "PODCAST", "voice_preview.start", {
    voiceName: params.voiceName,
    model: params.ttsModel || "gemini-3.1-flash-tts-preview",
  });

  const response = await callGeminiGenerateContent(
    params.ttsModel || "gemini-3.1-flash-tts-preview",
    params.apiKey,
    {
      contents: [{ parts: [{ text: sampleLine }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName,
            },
          },
        },
      },
    },
    60000
  );

  const candidates = response.candidates as
    | Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>
    | undefined;
  const audioPart = candidates?.[0]?.content?.parts?.find(
    (p) => p.inlineData?.data
  )?.inlineData;

  if (!audioPart?.data) {
    throw new Error("Speech synthesis did not return preview audio.");
  }

  const rawBuffer = Buffer.from(audioPart.data, "base64");
  const sampleRate = parseSampleRateFromMime(audioPart.mimeType);
  const isAlreadyWav =
    rawBuffer.length > 12 &&
    rawBuffer.subarray(0, 4).toString("ascii") === "RIFF";
  const wavBuffer = isAlreadyWav
    ? rawBuffer
    : pcm16ToWav(rawBuffer, sampleRate, 1, 16);

  logFlow(
    "info",
    "PODCAST",
    "voice_preview.done",
    {
      voiceName: params.voiceName,
      sampleRate,
      wavBytes: wavBuffer.length,
    },
    { durationMs: Date.now() - startMs }
  );

  return {
    audioBase64: wavBuffer.toString("base64"),
    mimeType: "audio/wav",
  };
}
