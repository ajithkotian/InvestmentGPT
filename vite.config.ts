import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import https from "https";
import type { IncomingMessage, ServerResponse } from "http";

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
