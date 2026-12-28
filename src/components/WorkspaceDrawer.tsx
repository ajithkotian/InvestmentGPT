import { useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Unlock,
  X,
} from "lucide-react";
import { cn, formatRelativeTime } from "@/lib/utils";
import type {
  AgentDetail,
  AgentSummary,
  AuthMode,
  ConnectionProtocol,
  WorkspaceConfig,
} from "@/types/voice";
import { fetchAgentDetail, fetchWorkspaceAgents } from "@/lib/elevenlabs-api";
import { Button } from "@/components/ui/button";

interface WorkspaceDrawerProps {
  open: boolean;
  onClose: () => void;
  config: WorkspaceConfig;
  envKeyConfigured: boolean;
  onUpdateConfig: (patch: Partial<WorkspaceConfig>) => void;
  onSelectAgentDetail?: (detail: AgentDetail | null) => void;
  connected: boolean;
}

export function WorkspaceDrawer({
  open,
  onClose,
  config,
  envKeyConfigured,
  onUpdateConfig,
  onSelectAgentDetail,
  connected,
}: WorkspaceDrawerProps) {
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  const hasApiAccess = envKeyConfigured || config.sessionApiKey.trim().length > 0;

  const loadAgents = async (query?: string) => {
    if (!hasApiAccess) return;
    setLoadingAgents(true);
    setLoadError(null);
    try {
      const list = await fetchWorkspaceAgents(config.sessionApiKey, query);
      setAgents(list);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Unable to load workspace agents"
      );
    } finally {
      setLoadingAgents(false);
    }
  };

  useEffect(() => {
    if (open && hasApiAccess && agents.length === 0) {
      loadAgents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, envKeyConfigured]);

  if (!open) return null;

  const handlePickAgent = async (agent: AgentSummary) => {
    onUpdateConfig({
      agentId: agent.agent_id,
      agentName: agent.name,
    });
    setLoadingDetailId(agent.agent_id);
    try {
      const detail = await fetchAgentDetail(
        agent.agent_id,
        config.sessionApiKey
      );
      onSelectAgentDetail?.(detail);
      if (detail.platform_settings?.auth?.enable_auth) {
        onUpdateConfig({ authMode: "private" });
      }
    } catch {
      // Non-fatal if agent detail isn't accessible
      onSelectAgentDetail?.(null);
    } finally {
      setLoadingDetailId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-border bg-card shadow-2xl animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold">ElevenLabs Workspace</h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close workspace settings"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-5">
          {connected && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300">
              End your active call before switching agents or transport mode.
            </div>
          )}

          {/* Authentication mode */}
          <div className="space-y-2.5">
            <label className="text-xs font-medium text-foreground">
              Agent Access Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    value: "public",
                    title: "Public Agent",
                    desc: "Connect directly with Agent ID",
                    icon: Unlock,
                  },
                  {
                    value: "private",
                    title: "Private Workspace",
                    desc: "Mint token/signed URL via API key",
                    icon: Lock,
                  },
                ] as {
                  value: AuthMode;
                  title: string;
                  desc: string;
                  icon: typeof Unlock;
                }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = config.authMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdateConfig({ authMode: opt.value })}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all",
                      active
                        ? "border-sky-500/60 bg-sky-500/10"
                        : "border-border bg-background/50 hover:bg-muted/60"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon
                        className={cn(
                          "h-3.5 w-3.5",
                          active ? "text-sky-400" : "text-muted-foreground"
                        )}
                      />
                      {active && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
                      )}
                    </div>
                    <span className="text-xs font-medium text-foreground">
                      {opt.title}
                    </span>
                    <span className="text-[11px] leading-snug text-muted-foreground">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Personal Workspace API Key */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                <span>Workspace API Key</span>
              </label>
              {envKeyConfigured && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Loaded from .env.local
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showKey ? "text" : "password"}
                  value={config.sessionApiKey}
                  onChange={(e) =>
                    onUpdateConfig({ sessionApiKey: e.target.value })
                  }
                  placeholder={
                    envKeyConfigured
                      ? "Using server key from .env.local (override optional)"
                      : "sk_... (sent only to local /api proxy)"
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 pr-14 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {showKey ? "Hide" : "Show"}
                </button>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => loadAgents(search)}
                disabled={!hasApiAccess || loadingAgents}
                className="h-10 shrink-0 rounded-xl"
              >
                {loadingAgents ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Fetch</span>
              </Button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Required to browse workspace agents or connect to private agents.
              Never bundled into frontend builds — routed strictly through your
              local Vite <code className="font-mono">/api/*</code> middleware.
              Or set <code className="font-mono">ELEVENLABS_API_KEY</code> in{" "}
              <code className="font-mono">.env.local</code>.
            </p>
          </div>

          {/* Workspace Agent Browser */}
          {hasApiAccess && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-foreground">
                  Your Workspace Agents
                </label>
                <div className="relative w-48">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") loadAgents(search);
                    }}
                    placeholder="Filter agents…"
                    className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              {loadError && (
                <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-300">
                  {loadError}
                </div>
              )}

              <div className="custom-scrollbar max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {loadingAgents && agents.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading agents from ElevenLabs…
                  </div>
                ) : agents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                    No agents fetched yet. Click <strong>Fetch</strong> to load
                    your personal workspace agents.
                  </div>
                ) : (
                  agents
                    .filter((a) =>
                      search.trim()
                        ? a.name
                            .toLowerCase()
                            .includes(search.trim().toLowerCase()) ||
                          a.agent_id
                            .toLowerCase()
                            .includes(search.trim().toLowerCase())
                        : true
                    )
                    .map((agent) => {
                      const selected = config.agentId === agent.agent_id;
                      return (
                        <button
                          key={agent.agent_id}
                          type="button"
                          onClick={() => handlePickAgent(agent)}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                            selected
                              ? "border-sky-500/60 bg-sky-500/10"
                              : "border-border bg-background/50 hover:bg-muted/60"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {agent.name}
                            </p>
                            <p className="truncate font-mono text-[10px] text-muted-foreground">
                              {agent.agent_id}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {agent.updated_at_unix_secs && (
                              <span className="text-[10px] text-muted-foreground">
                                {formatRelativeTime(agent.updated_at_unix_secs)}
                              </span>
                            )}
                            {loadingDetailId === agent.agent_id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                            ) : selected ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
                            ) : null}
                          </div>
                        </button>
                      );
                    })
                )}
              </div>
            </div>
          )}

          {/* Manual Agent ID input */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Agent ID
              </label>
              <input
                type="text"
                value={config.agentId}
                onChange={(e) => onUpdateConfig({ agentId: e.target.value })}
                placeholder="agent_..."
                className="h-10 w-full rounded-xl border border-border bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Display Name
              </label>
              <input
                type="text"
                value={config.agentName}
                onChange={(e) => onUpdateConfig({ agentName: e.target.value })}
                placeholder="My Voice Assistant"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          {/* Transport protocol */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              <span>Voice Transport</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    value: "webrtc",
                    label: "WebRTC (Recommended)",
                    note: "Best latency, echo cancellation & barge-in",
                  },
                  {
                    value: "websocket",
                    label: "WebSocket",
                    note: "Uses signed URL for private agents",
                  },
                ] as {
                  value: ConnectionProtocol;
                  label: string;
                  note: string;
                }[]
              ).map((proto) => {
                const active = config.connectionType === proto.value;
                return (
                  <button
                    key={proto.value}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({ connectionType: proto.value })
                    }
                    className={cn(
                      "rounded-xl border p-2.5 text-left transition-all",
                      active
                        ? "border-emerald-500/50 bg-emerald-500/10"
                        : "border-border bg-background/50 hover:bg-muted/60"
                    )}
                  >
                    <p className="text-xs font-medium text-foreground">
                      {proto.label}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {proto.note}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional user ID & dynamic variables */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                User ID <span className="text-muted-foreground">(optional)</span>
              </label>
              <input
                type="text"
                value={config.userId}
                onChange={(e) => onUpdateConfig({ userId: e.target.value })}
                placeholder="e.g. personal-web-user"
                className="h-9 w-full rounded-xl border border-border bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Dynamic Variables JSON{" "}
                <span className="text-muted-foreground">(optional)</span>
              </label>
              <textarea
                rows={3}
                value={config.dynamicVariablesJson}
                onChange={(e) =>
                  onUpdateConfig({ dynamicVariablesJson: e.target.value })
                }
                placeholder='{"user_name": "Alex"}'
                className="custom-scrollbar w-full rounded-xl border border-border bg-background p-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
