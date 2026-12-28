import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Download,
  History,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Podcast,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  Users,
  X,
  Zap,
} from "lucide-react";
import { cn, formatDuration, formatTimestamp } from "@/lib/utils";
import type {
  HistorySession,
  HistorySessionSummary,
  HistoryUserSummary,
} from "@/types/voice";
import { getPodcastAudioUrl } from "@/lib/podcast-api";
import {
  clearHistorySessionsApi,
  deleteHistorySessionApi,
  fetchHistoryExport,
  fetchHistorySession,
  fetchHistorySessions,
  fetchHistoryUsers,
} from "@/lib/history-api";
import { Message, MessageAvatar, MessageContent } from "@/components/ui/message";
import { Response } from "@/components/ui/response";
import { Button } from "@/components/ui/button";

interface HistoryPanelProps {
  open: boolean;
  onClose: () => void;
  activeUserId: string;
  onChangeActiveUserId: (userId: string) => void;
  refreshSignal?: number;
  onSessionCountChange?: (count: number) => void;
}

const ALL_USERS_VALUE = "__all__";

function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function HistoryPanel({
  open,
  onClose,
  activeUserId,
  onChangeActiveUserId,
  refreshSignal = 0,
  onSessionCountChange,
}: HistoryPanelProps) {
  const normalizedActiveUser = activeUserId.trim() || "default";

  const [users, setUsers] = useState<HistoryUserSummary[]>([]);
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>(
    normalizedActiveUser
  );
  const [userInput, setUserInput] = useState<string>(activeUserId);
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<
    "all" | "conversation" | "podcast"
  >("all");
  const [sessions, setSessions] = useState<HistorySessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null
  );
  const [selectedSession, setSelectedSession] = useState<HistorySession | null>(
    null
  );

  // Inline podcast audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlayingPodcast, setIsPlayingPodcast] = useState(false);
  const [podcastTime, setPodcastTime] = useState(0);
  const [podcastDuration, setPodcastDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSession, setCopiedSession] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedOriginals, setExpandedOriginals] = useState<
    Record<string, boolean>
  >({});

  // Keep user input synced if active user changes externally
  useEffect(() => {
    setUserInput(activeUserId);
  }, [activeUserId]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, selectedSession?.id]);

  useEffect(() => {
    setIsPlayingPodcast(false);
    setPodcastTime(0);
    setPodcastDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
    }
  }, [selectedSessionId, open]);

  // When opening, default filter to current user if they have sessions, else all users
  const loadData = useCallback(
    async (
      userFilter: string,
      query: string,
      preferFallbackAll = false,
      activeKind: "all" | "conversation" | "podcast" = kindFilter
    ) => {
      setLoadingList(true);
      setError(null);
      try {
        const [userList, sessionList] = await Promise.all([
          fetchHistoryUsers(),
          fetchHistorySessions({
            userId: userFilter,
            search: query,
            kind: activeKind,
          }),
        ]);
        setUsers(userList);

        let effectiveList = sessionList;
        let effectiveFilter = userFilter;
        if (
          preferFallbackAll &&
          userFilter !== ALL_USERS_VALUE &&
          sessionList.length === 0 &&
          userList.length > 0 &&
          !query.trim() &&
          activeKind === "all"
        ) {
          effectiveFilter = ALL_USERS_VALUE;
          setSelectedUserFilter(ALL_USERS_VALUE);
          effectiveList = await fetchHistorySessions({
            userId: ALL_USERS_VALUE,
            search: query,
            kind: activeKind,
          });
        }

        setSessions(effectiveList);
        const totalForActive =
          userList.find((u) => u.userId === normalizedActiveUser)
            ?.sessionCount ?? 0;
        onSessionCountChange?.(
          totalForActive ||
            userList.reduce((acc, u) => acc + u.sessionCount, 0)
        );

        setSelectedSessionId((prev) => {
          if (prev && effectiveList.some((s) => s.id === prev)) return prev;
          return effectiveList[0]?.id ?? null;
        });

        if (effectiveFilter === userFilter && effectiveList.length === 0) {
          setSelectedSession(null);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load conversation history."
        );
      } finally {
        setLoadingList(false);
      }
    },
    [kindFilter, normalizedActiveUser, onSessionCountChange]
  );

  useEffect(() => {
    if (!open) return;
    setConfirmClear(false);
    setConfirmDeleteId(null);
    loadData(selectedUserFilter, search, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshSignal]);

  // Reload sessions when user filter or content kind changes
  useEffect(() => {
    if (!open) return;
    setConfirmClear(false);
    setConfirmDeleteId(null);
    loadData(selectedUserFilter, search, false, kindFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUserFilter, kindFilter]);

  // Debounced search
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      loadData(selectedUserFilter, search, false);
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Load selected session detail
  useEffect(() => {
    if (!open || !selectedSessionId) {
      setSelectedSession(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    setExpandedOriginals({});
    fetchHistorySession(selectedSessionId)
      .then((detail) => {
        if (!cancelled) setSelectedSession(detail);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load session."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedSessionId, refreshSignal]);

  if (!open) return null;

  const handleApplyActiveUser = () => {
    const trimmed = userInput.trim();
    onChangeActiveUserId(trimmed);
    setSelectedUserFilter(trimmed || "default");
  };

  const handleCopySession = async () => {
    if (!selectedSession) return;
    const lines = [
      `Session: ${selectedSession.title}`,
      `User: ${selectedSession.userId}`,
      `Agent: ${selectedSession.agentName} (${selectedSession.agentId || "N/A"})`,
      `Started: ${selectedSession.startedAt}`,
      `Duration: ${formatDuration(selectedSession.durationSecs)}`,
      `Interruptions: ${selectedSession.interruptionCount}`,
      "---",
      ...selectedSession.messages.map((m) => {
        const who =
          m.role === "user"
            ? "You"
            : m.role === "agent"
            ? selectedSession.agentName
            : "System";
        const flags = [
          m.interrupted ? "interrupted" : null,
          m.corrected ? "adjusted" : null,
          m.feedback ? `feedback:${m.feedback}` : null,
        ].filter(Boolean);
        const flagStr = flags.length ? ` [${flags.join(", ")}]` : "";
        const timeStr = formatTimestamp(new Date(m.timestamp));
        return `[${timeStr}] ${who}${flagStr}: ${m.content}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedSession(true);
      setTimeout(() => setCopiedSession(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportSession = () => {
    if (!selectedSession) return;
    downloadJson(
      `history-${selectedSession.userId}-${selectedSession.id}.json`,
      selectedSession
    );
  };

  const handleExportFiltered = async () => {
    try {
      const payload = await fetchHistoryExport(selectedUserFilter);
      const label =
        selectedUserFilter === ALL_USERS_VALUE
          ? "all-users"
          : selectedUserFilter;
      downloadJson(`conversation-history-${label}.json`, payload);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to export history."
      );
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await deleteHistorySessionApi(id);
      setConfirmDeleteId(null);
      await loadData(selectedUserFilter, search, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete session."
      );
    }
  };

  const handleClearUserHistory = async () => {
    try {
      await clearHistorySessionsApi(selectedUserFilter);
      setConfirmClear(false);
      setSelectedSessionId(null);
      setSelectedSession(null);
      await loadData(selectedUserFilter, search, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to clear history."
      );
    }
  };

  const totalDbSessions = users.reduce((sum, u) => sum + u.sessionCount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-6xl flex-col overflow-hidden border border-border bg-card shadow-2xl animate-fade-in-up sm:h-[90vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
              <History className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Conversation History
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  <Database className="h-2.5 w-2.5" />
                  {totalDbSessions} saved
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Stored locally per user in{" "}
                <code className="font-mono">data/history.db.json</code>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Active User ID switcher */}
            <div className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1">
              <User className="h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApplyActiveUser();
                }}
                placeholder="default"
                aria-label="Active User ID"
                className="w-28 bg-transparent font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none sm:w-36"
              />
              <button
                type="button"
                onClick={handleApplyActiveUser}
                className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground transition-colors hover:bg-accent"
                title="Save new sessions under this User ID"
              >
                Set User
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportFiltered}
              disabled={sessions.length === 0}
              className="gap-1.5"
              title="Export filtered history as JSON"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => loadData(selectedUserFilter, search, false)}
              disabled={loadingList}
              title="Refresh history"
              aria-label="Refresh history"
            >
              <RefreshCw
                className={cn("h-4 w-4", loadingList && "animate-spin")}
              />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close history"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Error notice */}
        {error && (
          <div className="shrink-0 border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* Body: 2-column master/detail */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left column: User Filter + Sessions List */}
          <div className="flex w-full shrink-0 flex-col border-b border-border bg-background/30 md:h-full md:w-[330px] md:border-b-0 md:border-r lg:w-[360px]">
            {/* User filter + search */}
            <div className="space-y-2.5 border-b border-border p-3.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedUserFilter(ALL_USERS_VALUE)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    selectedUserFilter === ALL_USERS_VALUE
                      ? "border-teal-500/50 bg-teal-500/15 text-teal-300"
                      : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Users className="h-3 w-3" />
                  All ({totalDbSessions})
                </button>
                {users.map((u) => {
                  const active = selectedUserFilter === u.userId;
                  return (
                    <button
                      key={u.userId}
                      type="button"
                      onClick={() => setSelectedUserFilter(u.userId)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors",
                        active
                          ? "border-violet-500/50 bg-violet-500/15 text-violet-300"
                          : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                      )}
                      title={`${u.totalMessages} turns, ${u.totalInterruptions} interruptions`}
                    >
                      <span className="max-w-[100px] truncate">{u.userId}</span>
                      <span className="opacity-70">({u.sessionCount})</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search questions, replies, podcasts…"
                  className="h-9 w-full rounded-xl border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {/* Content type filter: All / Voice & Chat / Podcasts */}
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background/70 p-0.5">
                {(
                  [
                    { value: "all", label: "All" },
                    { value: "conversation", label: "Voice & Chat" },
                    { value: "podcast", label: "Podcasts" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setKindFilter(opt.value)}
                    className={cn(
                      "rounded-md py-1 text-[10px] font-medium transition-colors",
                      kindFilter === opt.value
                        ? opt.value === "podcast"
                          ? "bg-violet-500/20 text-violet-300"
                          : "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {sessions.length > 0 && (
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {sessions.length}{" "}
                    {sessions.length === 1 ? "session" : "sessions"}
                  </span>
                  {confirmClear ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleClearUserHistory}
                        className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-medium text-red-300 hover:bg-red-500/30"
                      >
                        Confirm clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded px-1.5 py-0.5 text-[10px] hover:bg-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear{" "}
                      {selectedUserFilter === ALL_USERS_VALUE
                        ? "all"
                        : selectedUserFilter}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Session list */}
            <div className="custom-scrollbar max-h-56 flex-1 space-y-1.5 overflow-y-auto p-2.5 md:max-h-none">
              {loadingList && sessions.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading sessions…
                </div>
              ) : sessions.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
                  <History className="h-5 w-5 text-muted-foreground/70" />
                  <p className="text-xs font-medium text-foreground">
                    No saved sessions yet
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Start a voice call and every user prompt, interruption, and
                    LLM response will be saved automatically under user{" "}
                    <code className="font-mono">{normalizedActiveUser}</code>.
                  </p>
                </div>
              ) : (
                sessions.map((s) => {
                  const selected = s.id === selectedSessionId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSessionId(s.id);
                        setConfirmDeleteId(null);
                      }}
                      className={cn(
                        "flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left transition-all",
                        selected
                          ? "border-teal-500/50 bg-teal-500/10 shadow-sm"
                          : "border-border/70 bg-card/50 hover:border-border hover:bg-muted/50"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-1 text-xs font-semibold text-foreground">
                          {s.title}
                        </p>
                        {s.kind === "podcast" ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-violet-500/20 px-1.5 py-[1px] text-[9px] font-medium uppercase text-violet-300">
                            <Podcast className="h-2.5 w-2.5" />
                            Podcast
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-1.5 py-[1px] text-[9px] font-medium uppercase",
                              s.status === "active"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : s.status === "error"
                                ? "bg-red-500/15 text-red-400"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {s.status}
                          </span>
                        )}
                      </div>

                      <p className="line-clamp-1 text-[11px] text-muted-foreground">
                        {s.preview}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <User className="h-2.5 w-2.5" />
                          {s.userId}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-2.5 w-2.5" />
                          {formatSessionDate(s.startedAt)}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <MessageSquare className="h-2.5 w-2.5" />
                          {s.messageCount}
                        </span>
                        {s.interruptionCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-[1px] font-medium text-amber-400">
                            <Zap className="h-2.5 w-2.5" />
                            {s.interruptionCount}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right column: Selected Session Detail */}
          <div className="flex min-h-0 flex-1 flex-col bg-card/30">
            {!selectedSessionId ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <MessageSquare className="h-7 w-7 text-muted-foreground/50" />
                <p className="text-sm font-medium text-foreground">
                  Select a session to inspect
                </p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  Review everything the user asked, any interruptions/barge-ins,
                  and the agent&apos;s responses (including original text before
                  trimming).
                </p>
              </div>
            ) : loadingDetail && !selectedSession ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading session transcript…
              </div>
            ) : selectedSession ? (
              <>
                {/* Session Metadata Header */}
                <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div className="min-w-0 space-y-1.5">
                    <h3 className="truncate text-sm font-semibold text-foreground">
                      {selectedSession.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background/70 px-2 py-0.5 font-mono text-[10px]">
                        <User className="h-2.5 w-2.5 text-violet-400" />
                        {selectedSession.userId}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background/70 px-2 py-0.5 text-[10px]">
                        {selectedSession.kind === "podcast" ? (
                          <Podcast className="h-2.5 w-2.5 text-violet-400" />
                        ) : (
                          <Sparkles className="h-2.5 w-2.5 text-teal-400" />
                        )}
                        {selectedSession.agentName}
                      </span>
                      <span className="rounded-full border border-border bg-background/70 px-2 py-0.5 font-mono text-[10px] uppercase">
                        {selectedSession.kind === "podcast"
                          ? "AUDIO WAV"
                          : selectedSession.connectionType}
                      </span>
                      <span className="font-mono text-[10px]">
                        {formatSessionDate(selectedSession.startedAt)} ·{" "}
                        {formatDuration(selectedSession.durationSecs)}
                      </span>
                      {selectedSession.interruptionCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                          <Zap className="h-2.5 w-2.5" />
                          {selectedSession.interruptionCount}{" "}
                          {selectedSession.interruptionCount === 1
                            ? "interruption"
                            : "interruptions"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={handleCopySession}
                      title="Copy session transcript"
                      aria-label="Copy session transcript"
                    >
                      {copiedSession ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={handleExportSession}
                      title="Export session JSON"
                      aria-label="Export session JSON"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    {confirmDeleteId === selectedSession.id ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            handleDeleteSession(selectedSession.id)
                          }
                          className="h-8 border-red-500/40 bg-red-500/15 text-[11px] text-red-300 hover:bg-red-500/25"
                        >
                          Delete
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-8 text-[11px]"
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setConfirmDeleteId(selectedSession.id)}
                        title="Delete session"
                        aria-label="Delete session"
                        className="hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Inline Podcast Audio Player (replays locally stored WAV from data/podcasts/) */}
                {selectedSession.kind === "podcast" &&
                  selectedSession.podcastEpisodeId && (
                    <div className="shrink-0 border-b border-border bg-gradient-to-r from-teal-500/8 via-background/60 to-violet-500/10 px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          type="button"
                          size="icon"
                          onClick={() => {
                            const el = audioRef.current;
                            if (!el) return;
                            if (el.paused) void el.play();
                            else el.pause();
                          }}
                          className="h-9 w-9 shrink-0 rounded-full bg-teal-500 text-slate-950 hover:bg-teal-400"
                          aria-label={isPlayingPodcast ? "Pause podcast" : "Play podcast"}
                        >
                          {isPlayingPodcast ? (
                            <Pause className="h-4 w-4" />
                          ) : (
                            <Play className="h-4 w-4 translate-x-[1px]" />
                          )}
                        </Button>
                        <span className="w-11 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatDuration(podcastTime)}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={
                            podcastDuration ||
                            selectedSession.durationSecs ||
                            120
                          }
                          step={0.1}
                          value={podcastTime}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setPodcastTime(next);
                            if (audioRef.current) {
                              audioRef.current.currentTime = next;
                            }
                          }}
                          className="h-1.5 min-w-[120px] flex-1 cursor-pointer accent-teal-400"
                        />
                        <span className="w-11 shrink-0 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatDuration(
                            podcastDuration || selectedSession.durationSecs
                          )}
                        </span>
                        <select
                          value={playbackRate}
                          onChange={(e) =>
                            setPlaybackRate(Number(e.target.value))
                          }
                          aria-label="Playback speed"
                          className="h-7 rounded-lg border border-border bg-background px-1.5 font-mono text-[10px] text-foreground"
                        >
                          <option value={0.8}>0.8x</option>
                          <option value={1}>1.0x</option>
                          <option value={1.25}>1.25x</option>
                          <option value={1.5}>1.5x</option>
                        </select>
                        <a
                          href={getPodcastAudioUrl(
                            selectedSession.podcastEpisodeId
                          )}
                          download={`${selectedSession.title
                            .replace(/[^a-z0-9]+/gi, "-")
                            .toLowerCase()}.wav`}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-accent"
                        >
                          <Download className="h-3 w-3" />
                          WAV
                        </a>
                      </div>
                      {selectedSession.podcastMeta?.sourceNames?.length ? (
                        <p className="mt-2 truncate text-[10px] text-muted-foreground">
                          Grounded in:{" "}
                          {selectedSession.podcastMeta.sourceNames.join(", ")}
                        </p>
                      ) : null}
                      <audio
                        ref={audioRef}
                        key={selectedSession.podcastEpisodeId}
                        src={getPodcastAudioUrl(
                          selectedSession.podcastEpisodeId
                        )}
                        onPlay={() => setIsPlayingPodcast(true)}
                        onPause={() => setIsPlayingPodcast(false)}
                        onEnded={() => setIsPlayingPodcast(false)}
                        onTimeUpdate={(e) =>
                          setPodcastTime(e.currentTarget.currentTime)
                        }
                        onLoadedMetadata={(e) =>
                          setPodcastDuration(e.currentTarget.duration || 0)
                        }
                        className="hidden"
                      />
                    </div>
                  )}

                {/* Session Transcript Timeline */}
                <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {selectedSession.messages.length === 0 ? (
                    <div className="py-12 text-center text-xs text-muted-foreground">
                      No messages were recorded in this session.
                    </div>
                  ) : (
                    selectedSession.messages.map((msg) => {
                      if (msg.role === "system") {
                        return (
                          <Message key={msg.id} from="system">
                            <div
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                                msg.systemKind === "interruption"
                                  ? "border-amber-500/35 bg-amber-500/10 text-amber-400"
                                  : msg.systemKind === "connected"
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                  : msg.systemKind === "error"
                                  ? "border-red-500/30 bg-red-500/10 text-red-400"
                                  : "border-border bg-muted/60 text-muted-foreground"
                              )}
                            >
                              {msg.systemKind === "interruption" && (
                                <Zap className="h-3 w-3" />
                              )}
                              <span>{msg.content}</span>
                              <span className="font-mono text-[10px] opacity-65">
                                {formatTimestamp(new Date(msg.timestamp))}
                              </span>
                            </div>
                          </Message>
                        );
                      }

                      const isUser = msg.role === "user";
                      const hasOriginal =
                        Boolean(msg.originalContent) &&
                        msg.originalContent !== msg.content;
                      const expanded = Boolean(expandedOriginals[msg.id]);

                      return (
                        <Message
                          key={msg.id}
                          from={isUser ? "user" : "assistant"}
                        >
                          <MessageAvatar variant={isUser ? "user" : "assistant"}>
                            {isUser ? (
                              <User className="h-3.5 w-3.5" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                          </MessageAvatar>

                          <div
                            className={cn(
                              "flex min-w-0 flex-1 flex-col gap-1",
                              isUser ? "items-end" : "items-start"
                            )}
                          >
                            <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted-foreground">
                              <span className="font-medium text-foreground/80">
                                {msg.speakerName
                                  ? msg.speakerName
                                  : isUser
                                  ? "You"
                                  : selectedSession.agentName}
                              </span>
                              {selectedSession.kind === "podcast" &&
                                selectedSession.podcastMeta && (
                                  <span className="font-mono text-[9px] opacity-65">
                                    {msg.speakerName ===
                                    selectedSession.podcastMeta.host1Name
                                      ? selectedSession.podcastMeta.host1Voice
                                      : selectedSession.podcastMeta.host2Voice}
                                  </span>
                                )}
                              <span className="font-mono text-[10px]">
                                {formatTimestamp(new Date(msg.timestamp))}
                              </span>
                              {msg.interrupted && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-[1px] text-[10px] font-medium text-amber-400">
                                  <Zap className="h-2.5 w-2.5" />
                                  Interrupted
                                </span>
                              )}
                              {msg.corrected && (
                                <span className="rounded bg-violet-500/15 px-1.5 py-[1px] text-[10px] font-medium text-violet-300">
                                  Trimmed response
                                </span>
                              )}
                              {msg.feedback === "like" && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-[1px] text-[10px] text-emerald-400">
                                  <ThumbsUp className="h-2.5 w-2.5" />
                                  Liked
                                </span>
                              )}
                              {msg.feedback === "dislike" && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-red-500/15 px-1.5 py-[1px] text-[10px] text-red-400">
                                  <ThumbsDown className="h-2.5 w-2.5" />
                                  Disliked
                                </span>
                              )}
                            </div>

                            <MessageContent
                              from={isUser ? "user" : "assistant"}
                              interrupted={msg.interrupted}
                            >
                              {isUser ? (
                                <p className="whitespace-pre-wrap break-words">
                                  {msg.content}
                                </p>
                              ) : (
                                <Response>{msg.content}</Response>
                              )}
                            </MessageContent>

                            {hasOriginal && (
                              <div className="max-w-[85%] px-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedOriginals((prev) => ({
                                      ...prev,
                                      [msg.id]: !prev[msg.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                >
                                  {expanded ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                  {expanded
                                    ? "Hide full response before interruption"
                                    : "Show full response before interruption"}
                                </button>
                                {expanded && (
                                  <div className="mt-1.5 rounded-lg border border-border/80 bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                                    {msg.originalContent}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </Message>
                      );
                    })
                  )}
                </div>

                {/* Session Footer Summary */}
                {(selectedSession.conversationId ||
                  selectedSession.endReason) && (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-background/40 px-5 py-2 text-[10px] text-muted-foreground">
                    <span className="font-mono">
                      {selectedSession.conversationId
                        ? `Conversation ID: ${selectedSession.conversationId}`
                        : `Session ID: ${selectedSession.id}`}
                    </span>
                    {selectedSession.endReason && (
                      <span className="truncate">
                        {selectedSession.endReason}
                      </span>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
