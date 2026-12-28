import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import https from "https";
import fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import {
  clearHistorySessions,
  createHistorySession,
  deleteHistorySession,
  deletePodcastFromHistory,
  getHistorySession,
  getHistorySessionsFull,
  listHistorySessions,
  listHistoryUsers,
  updateHistorySession,
  upsertPodcastHistorySession,
} from "./server/history-db";
import {
  addKbArticle,
  deleteKbArticle,
  getKbArticle,
  listKbArticles,
  syncUbsSources,
  updateKbArticleLink,
} from "./server/kb-store";
import {
  buildMultipartFileBody,
  enforceStrictGrounding,
  extractElevenLabsError,
  getAgentKbState,
  isStrictGroundingPrompt,
  parseUpstreamJson,
  requestElevenLabs,
  triggerRagIndex,
  updateAgentKnowledgeBase,
} from "./server/elevenlabs-kb";
import {
  cleanKnowledgeText,
  deletePodcastEpisode,
  GEMINI_SCRIPT_MODELS,
  GEMINI_TTS_MODELS,
  GEMINI_VOICES,
  generatePodcastScript,
  getPodcastAudioPath,
  listPodcastEpisodes,
  synthesizeAndSavePodcast,
  synthesizeVoicePreview,
} from "./server/gemini-podcast";
import {
  clearFlowLogs,
  getRecentLogs,
  logFlow,
  recordLogEntry,
  type LogFlow,
  type LogLevel,
} from "./server/logger";

function proxyElevenLabs(
  apiPath: string,
  apiKey: string
): Promise<{ statusCode: number; body: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.elevenlabs.io",
        port: 443,
        path: apiPath,
        method: "GET",
        headers: {
          "xi-api-key": apiKey,
          Accept: "application/json",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 500,
            body: Buffer.concat(chunks).toString("utf8"),
            contentType:
              typeof res.headers["content-type"] === "string"
                ? res.headers["content-type"]
                : "application/json",
          });
        });
      }
    );

    req.on("error", reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error("Upstream voice service request timed out"));
    });
    req.end();
  });
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readJsonBody(
  req: IncomingMessage,
  maxBytes = 5 * 1024 * 1024
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy(new Error("Request body too large"));
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch {
        reject(new Error("Invalid JSON request body"));
      }
    });
    req.on("error", reject);
  });
}

function createApiMiddleware(env: Record<string, string>) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ) => {
    const rawUrl = req.url ?? "";
    if (!rawUrl.startsWith("/api/")) {
      return next();
    }

    const url = new URL(rawUrl, "http://localhost");
    const reqStartMs = Date.now();
    const isLogsRoute = url.pathname === "/api/logs";

    // Automatically log every API request's status code & duration (skip noisy /api/logs polling)
    if (!isLogsRoute) {
      res.once("finish", () => {
        const status = res.statusCode;
        const flow: LogFlow = url.pathname.startsWith("/api/history/")
          ? "HISTORY"
          : url.pathname.startsWith("/api/kb/")
          ? "KB"
          : url.pathname.startsWith("/api/podcast/")
          ? "PODCAST"
          : url.pathname === "/api/conversation-token" ||
            url.pathname === "/api/signed-url"
          ? "AUTH"
          : "HTTP";
        logFlow(
          status >= 500 ? "error" : status >= 400 ? "warn" : "info",
          flow,
          `http.${(req.method || "GET").toLowerCase()}`,
          { path: url.pathname, status },
          { durationMs: Date.now() - reqStartMs }
        );
      });
    }

    // Unified server + client execution flow logs
    if (isLogsRoute) {
      if (req.method === "GET") {
        const limitParam = url.searchParams.get("limit");
        const limitRaw = limitParam ? Number(limitParam) : NaN;
        const logs = getRecentLogs({
          flow: url.searchParams.get("flow"),
          level: url.searchParams.get("level"),
          source: url.searchParams.get("source"),
          search: url.searchParams.get("search"),
          limit: Number.isFinite(limitRaw) ? limitRaw : 200,
        });
        return sendJson(res, 200, { logs });
      }
      if (req.method === "POST") {
        try {
          const body = await readJsonBody(req, 512 * 1024);
          const entries = Array.isArray(body.entries) ? body.entries : [];
          for (const raw of entries.slice(0, 50)) {
            if (!raw || typeof raw !== "object") continue;
            const e = raw as Record<string, unknown>;
            const level: LogLevel =
              e.level === "debug" ||
              e.level === "warn" ||
              e.level === "error"
                ? e.level
                : "info";
            const allowedFlows = [
              "HTTP",
              "AUTH",
              "VOICE",
              "CHAT",
              "HISTORY",
              "KB",
              "RAG",
              "PODCAST",
              "DEVICE",
              "SYSTEM",
            ];
            const flow: LogFlow =
              typeof e.flow === "string" && allowedFlows.includes(e.flow)
                ? (e.flow as LogFlow)
                : "SYSTEM";
            if (typeof e.step !== "string" || !e.step.trim()) continue;
            recordLogEntry({
              source: "client",
              level,
              flow,
              step: e.step.trim().slice(0, 80),
              message: typeof e.message === "string" ? e.message : undefined,
              durationMs:
                typeof e.durationMs === "number" ? e.durationMs : undefined,
              timestamp:
                typeof e.timestamp === "string" ? e.timestamp : undefined,
              meta:
                e.meta && typeof e.meta === "object"
                  ? (e.meta as Record<string, unknown>)
                  : undefined,
            });
          }
          return sendJson(res, 200, { ok: true });
        } catch {
          return sendJson(res, 400, { error: "Invalid log batch" });
        }
      }
      if (req.method === "DELETE") {
        clearFlowLogs();
        return sendJson(res, 200, { ok: true });
      }
    }

    const envApiKey = env.ELEVENLABS_API_KEY?.trim() ?? "";
    const headerApiKey =
      typeof req.headers["x-elevenlabs-api-key"] === "string"
        ? req.headers["x-elevenlabs-api-key"].trim()
        : "";
    const apiKey = headerApiKey || envApiKey;

    if (url.pathname === "/api/health" && req.method === "GET") {
      const rawConnectionType = env.VITE_ELEVENLABS_CONNECTION_TYPE
        ?.trim()
        .toLowerCase();
      const defaultConnectionType =
        rawConnectionType === "webrtc" || rawConnectionType === "websocket"
          ? rawConnectionType
          : null;
      return sendJson(res, 200, {
        ok: true,
        envKeyConfigured: Boolean(envApiKey),
        defaultAgentId: env.VITE_ELEVENLABS_AGENT_ID?.trim() || null,
        defaultAgentName: env.VITE_ELEVENLABS_AGENT_NAME?.trim() || null,
        defaultConnectionType,
        defaultDynamicVariables:
          env.VITE_ELEVENLABS_DYNAMIC_VARIABLES?.trim() || null,
      });
    }

    // Local conversation history database routes (available without an API key)
    if (url.pathname.startsWith("/api/history/")) {
      const syncExistingPodcastsIntoHistory = () => {
        try {
          for (const ep of listPodcastEpisodes()) {
            upsertPodcastHistorySession(ep);
          }
        } catch {
          // Non-fatal
        }
      };

      try {
        if (url.pathname === "/api/history/users" && req.method === "GET") {
          syncExistingPodcastsIntoHistory();
          return sendJson(res, 200, { users: listHistoryUsers() });
        }

        if (url.pathname === "/api/history/export" && req.method === "GET") {
          syncExistingPodcastsIntoHistory();
          const userId = url.searchParams.get("userId");
          return sendJson(res, 200, {
            exportedAt: new Date().toISOString(),
            userId: userId || "__all__",
            sessions: getHistorySessionsFull(userId),
          });
        }

        if (url.pathname === "/api/history/sessions") {
          if (req.method === "GET") {
            syncExistingPodcastsIntoHistory();
            const userId = url.searchParams.get("userId");
            const search = url.searchParams.get("search");
            const kind = url.searchParams.get("kind");
            return sendJson(res, 200, {
              sessions: listHistorySessions({ userId, search, kind }),
            });
          }

          if (req.method === "POST") {
            const body = await readJsonBody(req);
            const session = createHistorySession({
              conversationId:
                typeof body.conversationId === "string"
                  ? body.conversationId
                  : null,
              userId: typeof body.userId === "string" ? body.userId : null,
              agentId: typeof body.agentId === "string" ? body.agentId : "",
              agentName:
                typeof body.agentName === "string" ? body.agentName : undefined,
              title: typeof body.title === "string" ? body.title : undefined,
              connectionType:
                body.connectionType === "websocket" ? "websocket" : "webrtc",
              startedAt:
                typeof body.startedAt === "string" ? body.startedAt : undefined,
              messages: body.messages,
            });
            logFlow("info", "HISTORY", "session.created", {
              sessionId: session.id,
              userId: session.userId,
              connectionType: session.connectionType,
              agentName: session.agentName,
            });
            return sendJson(res, 201, { session });
          }

          if (req.method === "DELETE") {
            const userId = url.searchParams.get("userId");
            const removed = clearHistorySessions(userId);
            return sendJson(res, 200, { ok: true, removed });
          }
        }

        if (url.pathname.startsWith("/api/history/sessions/")) {
          const sessionId = decodeURIComponent(
            url.pathname.slice("/api/history/sessions/".length).trim()
          );
          if (!sessionId || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
            return sendJson(res, 400, { error: "Invalid session ID" });
          }

          if (req.method === "GET") {
            const session = getHistorySession(sessionId);
            if (!session) {
              return sendJson(res, 404, { error: "Session not found" });
            }
            return sendJson(res, 200, { session });
          }

          if (req.method === "PATCH") {
            const body = await readJsonBody(req);
            const status =
              body.status === "active" ||
              body.status === "completed" ||
              body.status === "error"
                ? body.status
                : undefined;
            const session = updateHistorySession(sessionId, {
              conversationId:
                typeof body.conversationId === "string"
                  ? body.conversationId
                  : body.conversationId === null
                  ? null
                  : undefined,
              userId:
                typeof body.userId === "string" ? body.userId : undefined,
              title: typeof body.title === "string" ? body.title : undefined,
              status,
              endedAt:
                typeof body.endedAt === "string"
                  ? body.endedAt
                  : body.endedAt === null
                  ? null
                  : undefined,
              durationSecs:
                typeof body.durationSecs === "number"
                  ? body.durationSecs
                  : undefined,
              interruptionCount:
                typeof body.interruptionCount === "number"
                  ? body.interruptionCount
                  : undefined,
              endReason:
                typeof body.endReason === "string" ? body.endReason : undefined,
              messages: body.messages,
            });
            if (!session) {
              return sendJson(res, 404, { error: "Session not found" });
            }
            return sendJson(res, 200, { session });
          }

          if (req.method === "DELETE") {
            const result = deleteHistorySession(sessionId);
            if (!result.deleted) {
              return sendJson(res, 404, { error: "Session not found" });
            }
            if (result.podcastEpisodeId) {
              deletePodcastEpisode(result.podcastEpisodeId);
            }
            return sendJson(res, 200, { ok: true });
          }
        }

        return sendJson(res, 404, { error: "History API route not found" });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "History database error";
        const status =
          message === "Invalid JSON request body"
            ? 400
            : message === "Request body too large"
            ? 413
            : 500;
        return sendJson(res, status, { error: message });
      }
    }

    // Local UBS / custom article feed (available even without an API key)
    if (url.pathname === "/api/kb/articles" && req.method === "GET") {
      return sendJson(res, 200, listKbArticles());
    }

    if (url.pathname === "/api/kb/ubs-sync" && req.method === "POST") {
      try {
        const result = await syncUbsSources();
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 502, {
          error:
            err instanceof Error ? err.message : "Failed to sync UBS sources",
        });
      }
    }

    if (url.pathname === "/api/kb/articles" && req.method === "POST") {
      try {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const content =
          typeof body.content === "string" ? body.content.trim() : "";
        if (!title || !content) {
          return sendJson(res, 400, {
            error: "Article title and content are required.",
          });
        }
        const source =
          body.source === "ubs_daily" ||
          body.source === "ubs_insights" ||
          body.source === "manual_url" ||
          body.source === "manual_text"
            ? body.source
            : undefined;
        const outcome = addKbArticle({
          title,
          url: typeof body.url === "string" ? body.url : null,
          content,
          summary: typeof body.summary === "string" ? body.summary : undefined,
          source,
          publishedAt:
            typeof body.publishedAt === "string" ? body.publishedAt : undefined,
        });
        return sendJson(res, outcome.duplicate ? 200 : 201, outcome);
      } catch (err) {
        return sendJson(res, 400, {
          error: err instanceof Error ? err.message : "Invalid article payload",
        });
      }
    }

    if (
      url.pathname.startsWith("/api/kb/articles/") &&
      !url.pathname.endsWith("/submit") &&
      req.method === "DELETE"
    ) {
      const articleId = decodeURIComponent(
        url.pathname.slice("/api/kb/articles/".length).trim()
      );
      if (!articleId || !/^[a-zA-Z0-9_-]+$/.test(articleId)) {
        return sendJson(res, 400, { error: "Invalid article ID" });
      }
      const deleted = deleteKbArticle(articleId);
      if (!deleted) return sendJson(res, 404, { error: "Article not found" });
      return sendJson(res, 200, { ok: true });
    }

    // Gemini AI Podcast Studio routes (uses GEMINI_API_KEY, separate from ElevenLabs)
    if (url.pathname.startsWith("/api/podcast/")) {
      const envGeminiKey = env.GEMINI_API_KEY?.trim() ?? "";
      const headerGeminiKey =
        typeof req.headers["x-gemini-api-key"] === "string"
          ? req.headers["x-gemini-api-key"].trim()
          : "";
      const geminiKey = headerGeminiKey || envGeminiKey;
      const defaultAgentId = env.VITE_ELEVENLABS_AGENT_ID?.trim() || "";

      try {
        if (url.pathname === "/api/podcast/config" && req.method === "GET") {
          return sendJson(res, 200, {
            geminiKeyConfigured: Boolean(envGeminiKey),
            voices: GEMINI_VOICES,
            scriptModels: GEMINI_SCRIPT_MODELS,
            ttsModels: GEMINI_TTS_MODELS,
          });
        }

        if (url.pathname === "/api/podcast/sources" && req.method === "GET") {
          const sources: Array<{
            id: string;
            kind: "elevenlabs" | "article";
            name: string;
            attachedToAgent?: boolean;
            sizeBytes?: number;
          }> = [];

          // Local deduplicated UBS / custom articles
          const local = listKbArticles();
          for (const art of local.articles) {
            sources.push({
              id: `article:${art.id}`,
              kind: "article",
              name: art.title,
              sizeBytes: Buffer.byteLength(art.content, "utf8"),
            });
          }

          // ElevenLabs KB docs (if API key available)
          if (apiKey) {
            try {
              const agentId =
                url.searchParams.get("agentId")?.trim() || defaultAgentId;
              const agentState = agentId
                ? await getAgentKbState(agentId, apiKey)
                : null;
              const attachedIds = new Set(
                (agentState?.knowledgeBase ?? []).map((d) => d.id)
              );
              const kbRes = await requestElevenLabs(
                "/v1/convai/knowledge-base?page_size=100",
                apiKey
              );
              if (kbRes.statusCode >= 200 && kbRes.statusCode < 300) {
                const kbData = parseUpstreamJson<{
                  documents?: Array<{
                    id: string;
                    name: string;
                    type: string;
                    metadata?: { size_bytes?: number };
                  }>;
                }>(kbRes);
                for (const doc of kbData.documents ?? []) {
                  if (doc.type === "folder") continue;
                  sources.push({
                    id: `elevenlabs:${doc.id}`,
                    kind: "elevenlabs",
                    name: doc.name,
                    attachedToAgent: attachedIds.has(doc.id),
                    sizeBytes: doc.metadata?.size_bytes,
                  });
                }
              }
            } catch {
              // Non-fatal: still return local articles
            }
          }

          return sendJson(res, 200, { sources });
        }

        if (url.pathname === "/api/podcast/episodes" && req.method === "GET") {
          return sendJson(res, 200, { episodes: listPodcastEpisodes() });
        }

        if (
          url.pathname.startsWith("/api/podcast/audio/") &&
          req.method === "GET"
        ) {
          const episodeId = decodeURIComponent(
            url.pathname.slice("/api/podcast/audio/".length).trim()
          );
          if (!episodeId || !/^[a-zA-Z0-9_-]+$/.test(episodeId)) {
            return sendJson(res, 400, { error: "Invalid episode ID" });
          }
          const audioPath = getPodcastAudioPath(episodeId);
          if (!audioPath) {
            return sendJson(res, 404, { error: "Audio file not found" });
          }
          const stat = fs.statSync(audioPath);
          const range = req.headers.range;
          res.setHeader("Content-Type", "audio/wav");
          res.setHeader("Accept-Ranges", "bytes");

          if (range) {
            const match = range.match(/bytes=(\d+)-(\d*)/);
            const start = match ? Number(match[1]) : 0;
            const end =
              match && match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
            res.statusCode = 206;
            res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
            res.setHeader("Content-Length", end - start + 1);
            fs.createReadStream(audioPath, { start, end }).pipe(res);
          } else {
            res.statusCode = 200;
            res.setHeader("Content-Length", stat.size);
            fs.createReadStream(audioPath).pipe(res);
          }
          return;
        }

        if (
          url.pathname.startsWith("/api/podcast/episodes/") &&
          req.method === "DELETE"
        ) {
          const episodeId = decodeURIComponent(
            url.pathname.slice("/api/podcast/episodes/".length).trim()
          );
          if (!episodeId || !/^[a-zA-Z0-9_-]+$/.test(episodeId)) {
            return sendJson(res, 400, { error: "Invalid episode ID" });
          }
          const deleted = deletePodcastEpisode(episodeId);
          if (!deleted) {
            return sendJson(res, 404, { error: "Episode not found" });
          }
          deletePodcastFromHistory(episodeId);
          return sendJson(res, 200, { ok: true });
        }

        if (!geminiKey) {
          return sendJson(res, 401, {
            error:
              "No Gemini API key configured. Add GEMINI_API_KEY to .env.local or paste a Google AI Studio key inside Podcast Studio settings.",
          });
        }

        if (
          url.pathname === "/api/podcast/preview-voice" &&
          req.method === "POST"
        ) {
          const body = await readJsonBody(req);
          const voiceName =
            typeof body.voiceName === "string" ? body.voiceName.trim() : "Kore";
          const ttsModel =
            typeof body.ttsModel === "string"
              ? body.ttsModel.trim()
              : "gemini-3.1-flash-tts-preview";
          const speakerName =
            typeof body.speakerName === "string"
              ? body.speakerName.trim()
              : undefined;
          const preview = await synthesizeVoicePreview({
            apiKey: geminiKey,
            ttsModel,
            voiceName,
            speakerName,
          });
          return sendJson(res, 200, preview);
        }

        if (
          url.pathname === "/api/podcast/generate-script" &&
          req.method === "POST"
        ) {
          const body = await readJsonBody(req);
          const selectedSourceIds = Array.isArray(body.selectedSourceIds)
            ? body.selectedSourceIds.filter(
                (v): v is string => typeof v === "string"
              )
            : [];
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;

          const sections: string[] = [];
          const sourceNames: string[] = [];

          // If user didn't select specific sources, default to attached agent KB docs + local articles
          let idsToLoad = selectedSourceIds;
          if (idsToLoad.length === 0) {
            const local = listKbArticles();
            idsToLoad = local.articles.map((a) => `article:${a.id}`);
            if (apiKey && agentId) {
              try {
                const st = await getAgentKbState(agentId, apiKey);
                idsToLoad.push(
                  ...st.knowledgeBase.map((d) => `elevenlabs:${d.id}`)
                );
              } catch {
                // Ignore if agent state isn't reachable
              }
            }
          }

          for (const rawId of idsToLoad) {
            if (rawId.startsWith("article:")) {
              const art = getKbArticle(rawId.slice("article:".length));
              if (art) {
                sourceNames.push(art.title);
                sections.push(
                  `=== SOURCE: ${art.title} ===\n${cleanKnowledgeText(
                    art.content
                  )}`
                );
              }
            } else if (rawId.startsWith("elevenlabs:") && apiKey) {
              const docId = rawId.slice("elevenlabs:".length);
              try {
                const docRes = await requestElevenLabs(
                  `/v1/convai/knowledge-base/${encodeURIComponent(docId)}`,
                  apiKey
                );
                if (docRes.statusCode >= 200 && docRes.statusCode < 300) {
                  const doc = parseUpstreamJson<{
                    name?: string;
                    extracted_inner_html?: string;
                  }>(docRes);
                  const text = cleanKnowledgeText(
                    doc.extracted_inner_html || ""
                  );
                  if (text) {
                    const name = doc.name || docId;
                    sourceNames.push(name);
                    sections.push(`=== SOURCE: ${name} ===\n${text}`);
                  }
                }
              } catch {
                // Skip unreadable source
              }
            }
          }

          if (sections.length === 0) {
            return sendJson(res, 400, {
              error:
                "No readable knowledge base content found. Select at least one UBS article or attached Knowledge Base document.",
            });
          }

          const combinedContext = sections.join("\n\n").slice(0, 65000);
          const result = await generatePodcastScript({
            apiKey: geminiKey,
            model:
              typeof body.scriptModel === "string" && body.scriptModel.trim()
                ? body.scriptModel.trim()
                : "gemini-3.5-flash-lite",
            topic: typeof body.topic === "string" ? body.topic : "",
            style:
              typeof body.style === "string" ? body.style : "deep_dive",
            tone:
              typeof body.tone === "string"
                ? body.tone
                : "Warm, conversational, and insightful",
            durationMinutes:
              typeof body.durationMinutes === "number"
                ? body.durationMinutes
                : 2,
            host1Name:
              typeof body.host1Name === "string" && body.host1Name.trim()
                ? body.host1Name.trim()
                : "Maya",
            host2Name:
              typeof body.host2Name === "string" && body.host2Name.trim()
                ? body.host2Name.trim()
                : "Alex",
            sourceContext: combinedContext,
            sourceNames,
          });

          return sendJson(res, 200, {
            ...result,
            sourceNames,
          });
        }

        if (
          url.pathname === "/api/podcast/generate-audio" &&
          req.method === "POST"
        ) {
          const body = await readJsonBody(req);
          const scriptText =
            typeof body.scriptText === "string" ? body.scriptText.trim() : "";
          if (!scriptText) {
            return sendJson(res, 400, {
              error: "Podcast script is empty. Generate or enter a script first.",
            });
          }

          const episode = await synthesizeAndSavePodcast({
            apiKey: geminiKey,
            userId:
              typeof body.userId === "string" && body.userId.trim()
                ? body.userId.trim()
                : "default",
            ttsModel:
              typeof body.ttsModel === "string" && body.ttsModel.trim()
                ? body.ttsModel.trim()
                : "gemini-3.1-flash-tts-preview",
            scriptModel:
              typeof body.scriptModel === "string"
                ? body.scriptModel.trim()
                : "gemini-3.5-flash-lite",
            title:
              typeof body.title === "string"
                ? body.title
                : "InvestorGPT Podcast",
            topic: typeof body.topic === "string" ? body.topic : "",
            style:
              typeof body.style === "string" ? body.style : "deep_dive",
            tone:
              typeof body.tone === "string"
                ? body.tone
                : "warm, conversational, engaging",
            durationMinutes:
              typeof body.durationMinutes === "number"
                ? body.durationMinutes
                : 2,
            host1Name:
              typeof body.host1Name === "string" && body.host1Name.trim()
                ? body.host1Name.trim()
                : "Maya",
            host1Voice:
              typeof body.host1Voice === "string" && body.host1Voice.trim()
                ? body.host1Voice.trim()
                : "Kore",
            host2Name:
              typeof body.host2Name === "string" && body.host2Name.trim()
                ? body.host2Name.trim()
                : "Alex",
            host2Voice:
              typeof body.host2Voice === "string" && body.host2Voice.trim()
                ? body.host2Voice.trim()
                : "Charon",
            sourceNames: Array.isArray(body.sourceNames)
              ? body.sourceNames.filter((s): s is string => typeof s === "string")
              : [],
            scriptText,
          });

          // Mirror every generated podcast into unified per-user History DB
          upsertPodcastHistorySession(episode);
          logFlow("info", "HISTORY", "podcast.recorded", {
            episodeId: episode.id,
            userId: episode.userId,
            title: episode.title,
            durationSecs: episode.estimatedDurationSecs,
          });

          return sendJson(res, 201, { episode });
        }

        return sendJson(res, 404, { error: "Podcast API route not found" });
      } catch (err) {
        return sendJson(res, 502, {
          error:
            err instanceof Error
              ? err.message
              : "Failed to generate podcast",
        });
      }
    }

    if (!apiKey) {
      return sendJson(res, 401, {
        error:
          "No ElevenLabs API key configured. Add ELEVENLABS_API_KEY to .env.local or enter your session key in Workspace settings.",
      });
    }

    // ElevenLabs Knowledge Base & RAG management routes (requires API key)
    if (url.pathname.startsWith("/api/kb/")) {
      try {
        const defaultAgentId = env.VITE_ELEVENLABS_AGENT_ID?.trim() || "";

        if (url.pathname === "/api/kb/elevenlabs" && req.method === "GET") {
          const agentId =
            url.searchParams.get("agentId")?.trim() || defaultAgentId;
          const kbRes = await requestElevenLabs(
            "/v1/convai/knowledge-base?page_size=100",
            apiKey
          );
          if (kbRes.statusCode < 200 || kbRes.statusCode >= 300) {
            return sendJson(res, kbRes.statusCode, {
              error: extractElevenLabsError(kbRes),
            });
          }
          const kbData = parseUpstreamJson<{
            documents?: Array<{
              id: string;
              name: string;
              type: string;
              metadata?: {
                size_bytes?: number;
                created_at_unix_secs?: number;
                last_updated_at_unix_secs?: number;
              };
            }>;
          }>(kbRes);

          const agentState = agentId
            ? await getAgentKbState(agentId, apiKey)
            : null;
          const attachedMap = new Map(
            (agentState?.knowledgeBase ?? []).map((d) => [d.id, d])
          );

          const documents = (kbData.documents ?? []).map((doc) => {
            const attached = attachedMap.get(doc.id);
            return {
              id: doc.id,
              name: doc.name,
              type: doc.type,
              sizeBytes: doc.metadata?.size_bytes,
              createdAtUnix: doc.metadata?.created_at_unix_secs,
              updatedAtUnix: doc.metadata?.last_updated_at_unix_secs,
              attachedToAgent: Boolean(attached),
              usageMode: attached?.usage_mode,
            };
          });

          return sendJson(res, 200, {
            agentId: agentState?.agentId || agentId,
            agentName: agentState?.agentName || "Voice Agent",
            documents,
            rag: agentState?.rag ?? null,
            attachedCount: agentState?.knowledgeBase.length ?? 0,
            strictGroundingEnabled: agentState
              ? isStrictGroundingPrompt(agentState.prompt)
              : false,
            promptPreview: agentState?.prompt.slice(0, 260) ?? "",
          });
        }

        if (
          url.pathname.startsWith("/api/kb/articles/") &&
          url.pathname.endsWith("/submit") &&
          req.method === "POST"
        ) {
          const articleId = decodeURIComponent(
            url.pathname
              .slice("/api/kb/articles/".length, -"/submit".length)
              .trim()
          );
          const article = getKbArticle(articleId);
          if (!article) {
            return sendJson(res, 404, { error: "Article not found" });
          }

          const body = await readJsonBody(req);
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          const mode =
            body.mode === "url" && article.url ? "url" : "text";
          const attachToAgent = body.attachToAgent !== false;

          const createRes =
            mode === "url"
              ? await requestElevenLabs(
                  "/v1/convai/knowledge-base/url",
                  apiKey,
                  {
                    method: "POST",
                    contentType: "application/json",
                    body: JSON.stringify({
                      url: article.url,
                      name: article.title,
                    }),
                  }
                )
              : await requestElevenLabs(
                  "/v1/convai/knowledge-base/text",
                  apiKey,
                  {
                    method: "POST",
                    contentType: "application/json",
                    body: JSON.stringify({
                      name: article.title,
                      text: `${article.title}\n${
                        article.url ? `Source: ${article.url}\n` : ""
                      }${
                        article.publishedAt
                          ? `Date: ${article.publishedAt}\n`
                          : ""
                      }\n${article.content}`,
                    }),
                  }
                );

          if (createRes.statusCode < 200 || createRes.statusCode >= 300) {
            return sendJson(res, createRes.statusCode, {
              error: extractElevenLabsError(createRes),
            });
          }

          const created = parseUpstreamJson<{ id?: string; name?: string }>(
            createRes
          );
          const docId = created.id || "";
          if (!docId) {
            return sendJson(res, 502, {
              error: "Knowledge Base service did not return a document ID.",
            });
          }

          const agentState = agentId
            ? await getAgentKbState(agentId, apiKey)
            : null;
          const embeddingModel =
            typeof agentState?.rag?.embedding_model === "string"
              ? agentState.rag.embedding_model
              : "e5_mistral_7b_instruct";

          const ragIndex = await triggerRagIndex(docId, apiKey, embeddingModel);

          let attached = false;
          if (attachToAgent && agentState) {
            const exists = agentState.knowledgeBase.some((d) => d.id === docId);
            const nextList = exists
              ? agentState.knowledgeBase
              : [
                  ...agentState.knowledgeBase,
                  {
                    type: mode,
                    name: created.name || article.title,
                    id: docId,
                    usage_mode: "auto",
                  },
                ];
            await updateAgentKnowledgeBase(
              agentState.agentId,
              apiKey,
              nextList,
              agentState.rag
            );
            attached = true;
          }

          const updatedArticle = updateKbArticleLink(article.id, {
            elevenLabsDocId: docId,
            elevenLabsDocType: mode,
            ragStatus:
              typeof ragIndex?.status === "string" ? ragIndex.status : "new",
            attachedToAgent: attached,
          });

          return sendJson(res, 200, {
            article: updatedArticle,
            documentId: docId,
            ragIndex,
            attached,
          });
        }

        if (url.pathname === "/api/kb/url" && req.method === "POST") {
          const body = await readJsonBody(req);
          const targetUrl =
            typeof body.url === "string" ? body.url.trim() : "";
          const name =
            typeof body.name === "string" && body.name.trim()
              ? body.name.trim()
              : targetUrl;
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          const attachToAgent = body.attachToAgent !== false;

          if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
            return sendJson(res, 400, {
              error: "Please enter a valid http(s) article URL.",
            });
          }

          const createRes = await requestElevenLabs(
            "/v1/convai/knowledge-base/url",
            apiKey,
            {
              method: "POST",
              contentType: "application/json",
              body: JSON.stringify({ url: targetUrl, name }),
            }
          );
          if (createRes.statusCode < 200 || createRes.statusCode >= 300) {
            return sendJson(res, createRes.statusCode, {
              error: extractElevenLabsError(createRes),
            });
          }
          const created = parseUpstreamJson<{ id?: string; name?: string }>(
            createRes
          );
          const docId = created.id || "";
          if (!docId) {
            return sendJson(res, 502, {
              error: "Knowledge Base service did not return a document ID.",
            });
          }

          const agentState = agentId
            ? await getAgentKbState(agentId, apiKey)
            : null;
          const embeddingModel =
            typeof agentState?.rag?.embedding_model === "string"
              ? agentState.rag.embedding_model
              : "e5_mistral_7b_instruct";
          const ragIndex = await triggerRagIndex(docId, apiKey, embeddingModel);

          let attached = false;
          if (attachToAgent && agentState) {
            const exists = agentState.knowledgeBase.some((d) => d.id === docId);
            const nextList = exists
              ? agentState.knowledgeBase
              : [
                  ...agentState.knowledgeBase,
                  {
                    type: "url",
                    name: created.name || name,
                    id: docId,
                    usage_mode: "auto",
                  },
                ];
            await updateAgentKnowledgeBase(
              agentState.agentId,
              apiKey,
              nextList,
              agentState.rag
            );
            attached = true;
          }

          const savedLocal = addKbArticle({
            title: created.name || name,
            url: targetUrl,
            content: `Imported directly from URL: ${targetUrl}`,
            source: "manual_url",
            sourceLabel: "Imported URL",
          });
          updateKbArticleLink(savedLocal.article.id, {
            elevenLabsDocId: docId,
            elevenLabsDocType: "url",
            ragStatus:
              typeof ragIndex?.status === "string" ? ragIndex.status : "new",
            attachedToAgent: attached,
          });

          return sendJson(res, 200, {
            documentId: docId,
            name: created.name || name,
            ragIndex,
            attached,
          });
        }

        if (url.pathname === "/api/kb/upload" && req.method === "POST") {
          // Allow up to ~36 MB JSON payload for a ~25 MB base64-encoded file
          const body = await readJsonBody(req, 36 * 1024 * 1024);
          const fileName =
            typeof body.fileName === "string" ? body.fileName.trim() : "";
          const mimeType =
            typeof body.mimeType === "string"
              ? body.mimeType
              : "application/octet-stream";
          const contentBase64 =
            typeof body.contentBase64 === "string" ? body.contentBase64 : "";
          const name =
            typeof body.name === "string" && body.name.trim()
              ? body.name.trim()
              : fileName;
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          const attachToAgent = body.attachToAgent !== false;

          if (!fileName || !contentBase64) {
            return sendJson(res, 400, {
              error: "Missing file name or file content.",
            });
          }

          const fileBuffer = Buffer.from(contentBase64, "base64");
          const multipart = buildMultipartFileBody({
            fieldName: "file",
            fileName,
            mimeType,
            fileBuffer,
            fields: { name },
          });

          const uploadRes = await requestElevenLabs(
            "/v1/convai/knowledge-base/file",
            apiKey,
            {
              method: "POST",
              body: multipart.body,
              contentType: multipart.contentType,
              timeoutMs: 60000,
            }
          );

          if (uploadRes.statusCode < 200 || uploadRes.statusCode >= 300) {
            return sendJson(res, uploadRes.statusCode, {
              error: extractElevenLabsError(uploadRes),
            });
          }

          const created = parseUpstreamJson<{ id?: string; name?: string }>(
            uploadRes
          );
          const docId = created.id || "";
          if (!docId) {
            return sendJson(res, 502, {
              error: "Knowledge Base service did not return a document ID.",
            });
          }

          const agentState = agentId
            ? await getAgentKbState(agentId, apiKey)
            : null;
          const embeddingModel =
            typeof agentState?.rag?.embedding_model === "string"
              ? agentState.rag.embedding_model
              : "e5_mistral_7b_instruct";
          const ragIndex = await triggerRagIndex(docId, apiKey, embeddingModel);

          let attached = false;
          if (attachToAgent && agentState) {
            const exists = agentState.knowledgeBase.some((d) => d.id === docId);
            const nextList = exists
              ? agentState.knowledgeBase
              : [
                  ...agentState.knowledgeBase,
                  {
                    type: "file",
                    name: created.name || name,
                    id: docId,
                    usage_mode: "auto",
                  },
                ];
            await updateAgentKnowledgeBase(
              agentState.agentId,
              apiKey,
              nextList,
              agentState.rag
            );
            attached = true;
          }

          return sendJson(res, 200, {
            documentId: docId,
            name: created.name || name,
            ragIndex,
            attached,
          });
        }

        if (
          url.pathname.startsWith("/api/kb/index/") &&
          req.method === "POST"
        ) {
          const docId = decodeURIComponent(
            url.pathname.slice("/api/kb/index/".length).trim()
          );
          const body = await readJsonBody(req);
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          const agentState = agentId
            ? await getAgentKbState(agentId, apiKey)
            : null;
          const embeddingModel =
            typeof agentState?.rag?.embedding_model === "string"
              ? agentState.rag.embedding_model
              : "e5_mistral_7b_instruct";
          const ragIndex = await triggerRagIndex(docId, apiKey, embeddingModel);
          return sendJson(res, 200, ragIndex ?? { status: "unknown" });
        }

        if (url.pathname === "/api/kb/agent-docs" && req.method === "PATCH") {
          const body = await readJsonBody(req);
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          const docId = typeof body.docId === "string" ? body.docId.trim() : "";
          const docName =
            typeof body.docName === "string" ? body.docName.trim() : docId;
          const docType =
            typeof body.docType === "string" ? body.docType.trim() : "file";
          const attach = Boolean(body.attach);

          if (!agentId || !docId) {
            return sendJson(res, 400, {
              error: "agentId and docId are required.",
            });
          }

          const agentState = await getAgentKbState(agentId, apiKey);
          const nextList = attach
            ? agentState.knowledgeBase.some((d) => d.id === docId)
              ? agentState.knowledgeBase
              : [
                  ...agentState.knowledgeBase,
                  {
                    type: docType,
                    name: docName,
                    id: docId,
                    usage_mode: "auto",
                  },
                ]
            : agentState.knowledgeBase.filter((d) => d.id !== docId);

          await updateAgentKnowledgeBase(
            agentState.agentId,
            apiKey,
            nextList,
            agentState.rag
          );

          return sendJson(res, 200, {
            ok: true,
            attachedCount: nextList.length,
          });
        }

        if (
          url.pathname.startsWith("/api/kb/elevenlabs/") &&
          req.method === "DELETE"
        ) {
          const docId = decodeURIComponent(
            url.pathname.slice("/api/kb/elevenlabs/".length).trim()
          );
          const agentId =
            url.searchParams.get("agentId")?.trim() || defaultAgentId;

          // Detach from agent first so ElevenLabs permits deletion cleanly
          if (agentId) {
            const agentState = await getAgentKbState(agentId, apiKey);
            if (agentState.knowledgeBase.some((d) => d.id === docId)) {
              const filtered = agentState.knowledgeBase.filter(
                (d) => d.id !== docId
              );
              await updateAgentKnowledgeBase(
                agentState.agentId,
                apiKey,
                filtered,
                agentState.rag
              );
            }
          }

          const delRes = await requestElevenLabs(
            `/v1/convai/knowledge-base/${encodeURIComponent(docId)}`,
            apiKey,
            { method: "DELETE" }
          );
          if (delRes.statusCode < 200 || delRes.statusCode >= 300) {
            return sendJson(res, delRes.statusCode, {
              error: extractElevenLabsError(delRes),
            });
          }
          return sendJson(res, 200, { ok: true });
        }

        if (
          url.pathname === "/api/kb/enforce-strict-grounding" &&
          req.method === "POST"
        ) {
          const body = await readJsonBody(req);
          const agentId =
            (typeof body.agentId === "string" && body.agentId.trim()) ||
            defaultAgentId;
          if (!agentId) {
            return sendJson(res, 400, { error: "Missing agentId" });
          }
          await enforceStrictGrounding(agentId, apiKey);
          return sendJson(res, 200, {
            ok: true,
            strictGroundingEnabled: true,
          });
        }

        return sendJson(res, 404, { error: "Knowledge Base route not found" });
      } catch (err) {
        return sendJson(res, 502, {
          error:
            err instanceof Error
              ? err.message
              : "Failed to communicate with Knowledge Base service",
        });
      }
    }

    try {
      if (url.pathname === "/api/agents" && req.method === "GET") {
        const search = url.searchParams.get("search")?.trim();
        const upstreamParams = new URLSearchParams({
          page_size: "50",
          sort_by: "updated_at",
          sort_direction: "desc",
        });
        if (search) upstreamParams.set("search", search);

        const upstream = await proxyElevenLabs(
          `/v1/convai/agents?${upstreamParams.toString()}`,
          apiKey
        );
        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.contentType);
        res.end(upstream.body);
        return;
      }

      if (url.pathname.startsWith("/api/agents/") && req.method === "GET") {
        const agentId = url.pathname.replace("/api/agents/", "").trim();
        if (!agentId || !/^[a-zA-Z0-9_-]+$/.test(agentId)) {
          return sendJson(res, 400, { error: "Invalid agent ID" });
        }
        const upstream = await proxyElevenLabs(
          `/v1/convai/agents/${encodeURIComponent(agentId)}`,
          apiKey
        );
        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.contentType);
        res.end(upstream.body);
        return;
      }

      if (url.pathname === "/api/conversation-token" && req.method === "GET") {
        const agentId = url.searchParams.get("agent_id")?.trim();
        if (!agentId) {
          return sendJson(res, 400, { error: "Missing agent_id parameter" });
        }
        logFlow("info", "AUTH", "conversation_token.requested", { agentId });
        const upstream = await proxyElevenLabs(
          `/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`,
          apiKey
        );
        logFlow(
          upstream.statusCode >= 400 ? "error" : "info",
          "AUTH",
          "conversation_token.response",
          { agentId, statusCode: upstream.statusCode }
        );
        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.contentType);
        res.end(upstream.body);
        return;
      }

      if (url.pathname === "/api/signed-url" && req.method === "GET") {
        const agentId = url.searchParams.get("agent_id")?.trim();
        if (!agentId) {
          return sendJson(res, 400, { error: "Missing agent_id parameter" });
        }
        logFlow("info", "AUTH", "signed_url.requested", { agentId });
        const upstream = await proxyElevenLabs(
          `/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
          apiKey
        );
        logFlow(
          upstream.statusCode >= 400 ? "error" : "info",
          "AUTH",
          "signed_url.response",
          { agentId, statusCode: upstream.statusCode }
        );
        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.contentType);
        res.end(upstream.body);
        return;
      }

      return sendJson(res, 404, { error: "API route not found" });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to reach voice service";
      return sendJson(res, 502, { error: message });
    }
  };
}

function elevenLabsApiPlugin(env: Record<string, string>): Plugin {
  const middleware = createApiMiddleware(env);
  return {
    name: "elevenlabs-local-api-proxy",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [react(), elevenLabsApiPlugin(env)],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
