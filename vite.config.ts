import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import https from "https";
import type { IncomingMessage, ServerResponse } from "http";
import {
  clearHistorySessions,
  createHistorySession,
  deleteHistorySession,
  getHistorySession,
  getHistorySessionsFull,
  listHistorySessions,
  listHistoryUsers,
  updateHistorySession,
} from "./server/history-db";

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
      req.destroy(new Error("Upstream request to ElevenLabs timed out"));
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
      try {
        if (url.pathname === "/api/history/users" && req.method === "GET") {
          return sendJson(res, 200, { users: listHistoryUsers() });
        }

        if (url.pathname === "/api/history/export" && req.method === "GET") {
          const userId = url.searchParams.get("userId");
          return sendJson(res, 200, {
            exportedAt: new Date().toISOString(),
            userId: userId || "__all__",
            sessions: getHistorySessionsFull(userId),
          });
        }

        if (url.pathname === "/api/history/sessions") {
          if (req.method === "GET") {
            const userId = url.searchParams.get("userId");
            const search = url.searchParams.get("search");
            return sendJson(res, 200, {
              sessions: listHistorySessions({ userId, search }),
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
            const deleted = deleteHistorySession(sessionId);
            if (!deleted) {
              return sendJson(res, 404, { error: "Session not found" });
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

    if (!apiKey) {
      return sendJson(res, 401, {
        error:
          "No ElevenLabs API key configured. Add ELEVENLABS_API_KEY to .env.local or enter your session key in Workspace settings.",
      });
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
        const upstream = await proxyElevenLabs(
          `/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`,
          apiKey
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
        const upstream = await proxyElevenLabs(
          `/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
          apiKey
        );
        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.contentType);
        res.end(upstream.body);
        return;
      }

      return sendJson(res, 404, { error: "API route not found" });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to reach ElevenLabs API";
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
