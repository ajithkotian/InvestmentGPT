import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ConversationProvider,
  useConversationControls,
  useConversationFeedback,
  useConversationInput,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";
import type {
  DisconnectionDetails,
  MessagePayload,
} from "@elevenlabs/react";
import {
  AlertCircle,
  AudioLines,
  BookOpen,
  Circle,
  Headphones,
  History,
  MessageSquare,
  Moon,
  Podcast,
  Settings2,
  Sparkles,
  Sun,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { cn, formatDuration } from "@/lib/utils";
import type {
  AgentDetail,
  HistoryMessage,
  OrbAgentState,
  TelemetryEvent,
  TranscriptMessage,
  TurnPhase,
  WorkspaceConfig,
} from "@/types/voice";
import {
  fetchAgentDetail,
  fetchApiHealth,
  fetchConversationToken,
  fetchSignedUrl,
} from "@/lib/elevenlabs-api";
import {
  createHistorySessionApi,
  fetchHistoryUsers,
  updateHistorySessionApi,
} from "@/lib/history-api";
import { useAudioDevices } from "@/hooks/useAudioDevices";
import { Orb } from "@/components/ui/orb";
import { BarVisualizer, type VisualizerState } from "@/components/ui/bar-visualizer";
import { ShimmeringText } from "@/components/ui/shimmering-text";
import { ConversationBar } from "@/components/ui/conversation-bar";
import { Button } from "@/components/ui/button";
import { TranscriptPanel } from "@/components/TranscriptPanel";
import { TurnActivityStrip } from "@/components/TurnActivityStrip";
import { AudioSettingsPanel } from "@/components/AudioSettingsPanel";
import { WorkspaceDrawer } from "@/components/WorkspaceDrawer";
import { HistoryPanel } from "@/components/HistoryPanel";
import { KnowledgeBasePage } from "@/components/KnowledgeBasePage";
import { PodcastStudioPage } from "@/components/PodcastStudioPage";
import { LogsPanel } from "@/components/LogsPanel";
import { logClientFlow } from "@/lib/logger";

const STORAGE_KEY = "elevenlabs_voice_studio_prefs_v1";

interface SavedPrefs {
  agentId?: string;
  agentName?: string;
  authMode?: "public" | "private";
  connectionType?: "webrtc" | "websocket";
  userId?: string;
  theme?: "dark" | "light";
  selectedInputId?: string;
  selectedOutputId?: string;
  visualizerMode?: "orb" | "bars";
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedPrefs;
  } catch {
    return {};
  }
}

function savePrefs(prefs: SavedPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function toHistoryMessages(list: TranscriptMessage[]): HistoryMessage[] {
  return list.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    originalContent: m.originalContent,
    timestamp:
      m.timestamp instanceof Date
        ? m.timestamp.toISOString()
        : new Date(m.timestamp).toISOString(),
    eventId: m.eventId,
    interrupted: m.interrupted,
    corrected: m.corrected,
    feedback: m.feedback,
    systemKind: m.systemKind,
  }));
}

interface StudioInnerProps {
  config: WorkspaceConfig;
  envKeyConfigured: boolean;
  onUpdateConfig: (patch: Partial<WorkspaceConfig>) => void;
  agentDetail: AgentDetail | null;
  onSelectAgentDetail: (detail: AgentDetail | null) => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  messages: TranscriptMessage[];
  setMessages: React.Dispatch<React.SetStateAction<TranscriptMessage[]>>;
  streamingAgentText: string;
  setStreamingAgentText: React.Dispatch<React.SetStateAction<string>>;
  vadScore: number;
  interruptionCount: number;
  interruptedFlash: boolean;
  pingMs: number | null;
  contextUsage: { model?: string; used: number; limit: number } | null;
  conversationId: string | null;
  events: TelemetryEvent[];
  pushEvent: (type: TelemetryEvent["type"], label: string, detail?: string) => void;
  sessionError: string | null;
  setSessionError: React.Dispatch<React.SetStateAction<string | null>>;
  resetTelemetry: () => void;
  historyRefreshSignal: number;
  historyCount: number;
  onHistoryCountChange: (count: number) => void;
  onHistoryRefresh: () => void;
  sessionMode: "voice" | "text" | null;
  setSessionMode: React.Dispatch<React.SetStateAction<"voice" | "text" | null>>;
  pendingTextQueueRef: React.MutableRefObject<string[]>;
  sessionStartIndexRef: React.MutableRefObject<number>;
  messagesRef: React.MutableRefObject<TranscriptMessage[]>;
}

function VoiceStudioInner({
  config,
  envKeyConfigured,
  onUpdateConfig,
  agentDetail,
  onSelectAgentDetail,
  theme,
  onToggleTheme,
  messages,
  setMessages,
  streamingAgentText,
  setStreamingAgentText,
  vadScore,
  interruptionCount,
  interruptedFlash,
  pingMs,
  contextUsage,
  conversationId,
  events,
  pushEvent,
  sessionError,
  setSessionError,
  resetTelemetry,
  historyRefreshSignal,
  historyCount,
  onHistoryCountChange,
  onHistoryRefresh,
  sessionMode,
  setSessionMode,
  pendingTextQueueRef,
  sessionStartIndexRef,
  messagesRef,
}: StudioInnerProps) {
  const {
    startSession,
    endSession,
    sendUserMessage,
    sendUserActivity,
    setVolume,
    changeInputDevice,
    changeOutputDevice,
    getInputByteFrequencyData,
    getOutputByteFrequencyData,
    getInputVolume,
    getOutputVolume,
  } = useConversationControls();

  const { status, message: statusErrorMessage } = useConversationStatus();
  const { isSpeaking, isListening } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();
  const { canSendFeedback, sendFeedback } = useConversationFeedback();

  const saved = useMemo(() => loadPrefs(), []);
  const [selectedInputId, setSelectedInputId] = useState(
    saved.selectedInputId ?? "default"
  );
  const [selectedOutputId, setSelectedOutputId] = useState(
    saved.selectedOutputId ?? "default"
  );
  const [volume, setVolumeState] = useState(0.95);
  const lastVolumeRef = useRef(0.95);

  const [visualizerMode, setVisualizerMode] = useState<"orb" | "bars">(
    saved.visualizerMode ?? "orb"
  );
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  const [podcastOpen, setPodcastOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [mobileTranscriptOpen, setMobileTranscriptOpen] = useState(false);
  const [isMintingAuth, setIsMintingAuth] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);

  const audioDevices = useAudioDevices();

  const connected = status === "connected";
  const connecting = status === "connecting" || isMintingAuth;
  const displayError =
    sessionError || (status === "error" ? statusErrorMessage ?? "Connection error" : null);

  // Persist user preferences (never API keys)
  useEffect(() => {
    savePrefs({
      agentId: config.agentId,
      agentName: config.agentName,
      authMode: config.authMode,
      connectionType: config.connectionType,
      userId: config.userId,
      theme,
      selectedInputId,
      selectedOutputId,
      visualizerMode,
    });
  }, [
    config.agentId,
    config.agentName,
    config.authMode,
    config.connectionType,
    config.userId,
    theme,
    selectedInputId,
    selectedOutputId,
    visualizerMode,
  ]);

  // Refresh audio device labels once connected (permission already granted by SDK)
  useEffect(() => {
    if (connected) {
      audioDevices.refreshDevices(false).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  // Call duration timer
  useEffect(() => {
    if (!connected) {
      setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [connected]);

  // Flush any queued text message once a text chat session finishes connecting
  useEffect(() => {
    if (!connected || pendingTextQueueRef.current.length === 0) return;
    const queued = pendingTextQueueRef.current.splice(0);
    for (const text of queued) {
      try {
        sendUserMessage(text);
        pushEvent("message", "Sent queued chat message");
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to send chat message.";
        setSessionError(msg);
        pushEvent("error", "Chat send failed", msg);
      }
    }
  }, [connected, pendingTextQueueRef, pushEvent, sendUserMessage, setSessionError]);

  // Keyboard shortcuts: M to mute, Escape to close drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        setWorkspaceOpen(false);
        setAudioOpen(false);
        setHistoryOpen(false);
        setKbOpen(false);
        setPodcastOpen(false);
        setLogsOpen(false);
        setMobileTranscriptOpen(false);
        return;
      }

      if (
        !isTyping &&
        (e.key === "m" || e.key === "M") &&
        connected &&
        sessionMode !== "text"
      ) {
        e.preventDefault();
        setMuted(!isMuted);
        pushEvent("device", !isMuted ? "Microphone muted" : "Microphone unmuted");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connected, isMuted, pushEvent, sessionMode, setMuted]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.min(1, Math.max(0, nextVol));
      setVolumeState(clamped);
      if (clamped > 0) lastVolumeRef.current = clamped;
      if (connected && sessionMode !== "text") {
        setVolume({ volume: clamped });
      }
    },
    [connected, sessionMode, setVolume]
  );

  const handleToggleSpeakerMute = useCallback(() => {
    if (volume > 0) {
      lastVolumeRef.current = volume;
      handleVolumeChange(0);
    } else {
      handleVolumeChange(lastVolumeRef.current || 0.95);
    }
  }, [handleVolumeChange, volume]);

  const handleSelectInput = useCallback(
    async (deviceId: string) => {
      setSelectedInputId(deviceId);
      if (connected && sessionMode !== "text") {
        try {
          await changeInputDevice({
            inputDeviceId: deviceId === "default" ? undefined : deviceId,
          });
          pushEvent("device", "Switched microphone input");
        } catch (err) {
          setSessionError(
            err instanceof Error ? err.message : "Failed to switch microphone"
          );
        }
      }
    },
    [changeInputDevice, connected, pushEvent, sessionMode, setSessionError]
  );

  const handleSelectOutput = useCallback(
    async (deviceId: string) => {
      setSelectedOutputId(deviceId);
      if (connected && sessionMode !== "text") {
        try {
          await changeOutputDevice({
            outputDeviceId: deviceId === "default" ? undefined : deviceId,
          });
          pushEvent("device", "Switched speaker / headphone output");
        } catch (err) {
          setSessionError(
            err instanceof Error ? err.message : "Failed to switch output device"
          );
        }
      }
    },
    [changeOutputDevice, connected, pushEvent, sessionMode, setSessionError]
  );

  const startElevenLabsSession = useCallback(
    async (mode: "voice" | "text") => {
      const trimmedAgentId = config.agentId.trim();
      if (!trimmedAgentId) {
        setWorkspaceOpen(true);
        setSessionError(
          "Enter an Agent ID or pick an agent from your workspace."
        );
        return false;
      }

      setSessionError(null);
      resetTelemetry();
      setSessionMode(mode);

      // Parse optional dynamic variables JSON
      let dynamicVariables:
        | Record<string, string | number | boolean>
        | undefined = undefined;
      if (config.dynamicVariablesJson.trim()) {
        try {
          const parsed = JSON.parse(config.dynamicVariablesJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            dynamicVariables = parsed as Record<string, string | number | boolean>;
          }
        } catch {
          setSessionError("Dynamic Variables must be valid JSON.");
          setSessionMode(null);
          return false;
        }
      }

      // Fill any missing required dynamic variable placeholders from the agent config
      if (envKeyConfigured || config.sessionApiKey.trim()) {
        try {
          const detail =
            agentDetail?.agent_id === trimmedAgentId
              ? agentDetail
              : await fetchAgentDetail(trimmedAgentId, config.sessionApiKey);
          if (detail.agent_id !== agentDetail?.agent_id) {
            onSelectAgentDetail(detail);
          }
          const placeholders =
            detail.conversation_config?.agent?.dynamic_variables
              ?.dynamic_variable_placeholders;
          if (placeholders && typeof placeholders === "object") {
            dynamicVariables = {
              ...placeholders,
              ...(dynamicVariables ?? {}),
            };
          }
        } catch {
          // Non-fatal: continue with user-supplied dynamicVariables
        }
      }

      const isTextOnly = mode === "text";
      const hasInput =
        !isTextOnly &&
        selectedInputId !== "default" &&
        audioDevices.inputDevices.some((d) => d.deviceId === selectedInputId);
      const hasOutput =
        !isTextOnly &&
        selectedOutputId !== "default" &&
        audioDevices.outputDevices.some((d) => d.deviceId === selectedOutputId);

      const commonOptions = {
        ...(isTextOnly
          ? { textOnly: true as const }
          : {
              inputDeviceId: hasInput ? selectedInputId : undefined,
              outputDeviceId: hasOutput ? selectedOutputId : undefined,
            }),
        userId: config.userId.trim() || undefined,
        dynamicVariables,
      };

      const targetProtocol = isTextOnly ? "websocket" : config.connectionType;

      try {
        if (config.authMode === "private") {
          setIsMintingAuth(true);
          if (targetProtocol === "webrtc") {
            pushEvent("status", "Requesting WebRTC conversation token…");
            const { token } = await fetchConversationToken(
              trimmedAgentId,
              config.sessionApiKey
            );
            setIsMintingAuth(false);
            startSession({
              conversationToken: token,
              connectionType: "webrtc",
              ...commonOptions,
            });
          } else {
            pushEvent(
              "status",
              isTextOnly
                ? "Starting text chat…"
                : "Requesting signed WebSocket URL…"
            );
            const { signed_url } = await fetchSignedUrl(
              trimmedAgentId,
              config.sessionApiKey
            );
            setIsMintingAuth(false);
            startSession({
              signedUrl: signed_url,
              connectionType: "websocket",
              ...commonOptions,
            });
          }
        } else {
          pushEvent(
            "status",
            isTextOnly
              ? "Starting text chat…"
              : `Connecting (${targetProtocol})…`
          );
          startSession({
            agentId: trimmedAgentId,
            connectionType: targetProtocol,
            ...commonOptions,
          });
        }
        return true;
      } catch (err) {
        setIsMintingAuth(false);
        setSessionMode(null);
        pendingTextQueueRef.current = [];
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to start conversation session.";
        setSessionError(msg);
        pushEvent("error", "Session start failed", msg);
        return false;
      }
    },
    [
      agentDetail,
      audioDevices,
      config,
      envKeyConfigured,
      onSelectAgentDetail,
      pendingTextQueueRef,
      pushEvent,
      resetTelemetry,
      selectedInputId,
      selectedOutputId,
      setSessionError,
      setSessionMode,
      startSession,
    ]
  );

  const handleStartCall = useCallback(() => {
    void startElevenLabsSession("voice");
  }, [startElevenLabsSession]);

  const handleEndCall = useCallback(() => {
    setStreamingAgentText("");
    pendingTextQueueRef.current = [];
    endSession();
  }, [endSession, pendingTextQueueRef, setStreamingAgentText]);

  const handleSendTextMessage = useCallback(
    (text: string) => {
      if (connected) {
        sendUserMessage(text);
        setMessages((prev) => [
          ...prev,
          {
            id: createId("user_txt"),
            role: "user",
            content: text,
            timestamp: new Date(),
          },
        ]);
        pushEvent("message", "Sent text message");
        return;
      }

      // Queue the first message and open an ElevenLabs text-only chat session
      if (pendingTextQueueRef.current.length === 0) {
        sessionStartIndexRef.current = messagesRef.current.length;
      }
      pendingTextQueueRef.current.push(text);
      setMessages((prev) => [
        ...prev,
        {
          id: createId("user_txt"),
          role: "user",
          content: text,
          timestamp: new Date(),
        },
      ]);
      pushEvent("message", "Queued chat message");

      if (!connecting) {
        void startElevenLabsSession("text");
      }
    },
    [
      connected,
      connecting,
      messagesRef,
      pendingTextQueueRef,
      pushEvent,
      sendUserMessage,
      sessionStartIndexRef,
      setMessages,
      startElevenLabsSession,
    ]
  );

  const handleFeedback = useCallback(
    (messageId: string, like: boolean, eventId?: number) => {
      sendFeedback(like, eventId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, feedback: like ? "like" : "dislike" }
            : m
        )
      );
      pushEvent("activity", like ? "Sent positive feedback" : "Sent negative feedback");
    },
    [pushEvent, sendFeedback, setMessages]
  );

  // Derived turn-taking phase for Orb, BarVisualizer & status badge
  const isUserActive = connected && !isMuted && vadScore >= 0.45 && !isSpeaking;
  const turnPhase: TurnPhase = displayError
    ? "error"
    : connecting
    ? "connecting"
    : !connected
    ? "idle"
    : interruptedFlash
    ? "interrupted"
    : isSpeaking
    ? "agent-speaking"
    : isUserActive
    ? "user-speaking"
    : isListening
    ? "listening"
    : "thinking";

  const orbState: OrbAgentState =
    turnPhase === "connecting" || turnPhase === "thinking"
      ? "thinking"
      : turnPhase === "agent-speaking"
      ? "talking"
      : turnPhase === "listening" ||
        turnPhase === "user-speaking" ||
        turnPhase === "interrupted"
      ? "listening"
      : null;

  const visualizerState: VisualizerState =
    turnPhase === "connecting"
      ? "connecting"
      : turnPhase === "agent-speaking"
      ? "speaking"
      : turnPhase === "interrupted"
      ? "interrupted"
      : turnPhase === "listening" || turnPhase === "user-speaking"
      ? "listening"
      : turnPhase === "thinking"
      ? "thinking"
      : "disconnected";

  const orbColors = useMemo<[string, string]>(() => {
    if (turnPhase === "interrupted") return ["#FDBA74", "#EA580C"];
    if (turnPhase === "agent-speaking") return ["#2DD4BF", "#6366F1"];
    if (turnPhase === "user-speaking") return ["#5EEAD4", "#7C3AED"];
    if (turnPhase === "listening") return ["#2DD4BF", "#6D28D9"];
    if (turnPhase === "connecting" || turnPhase === "thinking")
      return ["#38BDF8", "#7C3AED"];
    // Prism Veil — Oil Slick Reverie preset palette
    return ["#2DD4BF", "#7C3AED"];
  }, [turnPhase]);

  const statusHeadline =
    turnPhase === "connecting"
      ? sessionMode === "text"
        ? "Connecting to chat…"
        : "Connecting to your voice agent…"
      : turnPhase === "interrupted"
      ? "Interrupted — listening to you"
      : turnPhase === "agent-speaking"
      ? `${config.agentName || "Agent"} is speaking`
      : turnPhase === "user-speaking"
      ? "Hearing you…"
      : sessionMode === "text" && connected
      ? `Chatting with ${config.agentName || "Agent"}`
      : turnPhase === "listening"
      ? isMuted
        ? "Microphone muted"
        : "Listening — speak anytime"
      : turnPhase === "error"
      ? "Connection issue"
      : config.agentId.trim()
      ? "Ready when you are"
      : "Connect your workspace agent";

  const statusHint =
    turnPhase === "agent-speaking"
      ? "Start speaking to interrupt naturally (barge-in enabled)"
      : turnPhase === "listening"
      ? isMuted
        ? "Press M or click the mic button to resume speaking"
        : "Take turns naturally — agent responds automatically when you pause"
      : turnPhase === "interrupted"
      ? "Agent stopped playback and handed the turn back to you"
      : connected
      ? "Back-to-back voice conversation active"
      : config.agentId.trim()
      ? "Use speakers or headphones for real-time two-way voice"
      : "Click Workspace to select an agent or paste your Agent ID";

  const activeFrequencyGetter = useCallback(() => {
    if (!connected) return undefined;
    return isSpeaking
      ? getOutputByteFrequencyData()
      : getInputByteFrequencyData();
  }, [connected, getInputByteFrequencyData, getOutputByteFrequencyData, isSpeaking]);

  const activeMicLabel = useMemo(() => {
    if (selectedInputId === "default") return "Default mic";
    return (
      audioDevices.inputDevices.find((d) => d.deviceId === selectedInputId)
        ?.label ?? "Custom mic"
    );
  }, [audioDevices.inputDevices, selectedInputId]);

  const activeSpeakerLabel = useMemo(() => {
    if (selectedOutputId === "default") return "Default output";
    return (
      audioDevices.outputDevices.find((d) => d.deviceId === selectedOutputId)
        ?.label ?? "Custom output"
    );
  }, [audioDevices.outputDevices, selectedOutputId]);

  const ambientGlowClass =
    turnPhase === "agent-speaking"
      ? "bg-sky-500/20"
      : turnPhase === "interrupted"
      ? "bg-amber-500/25"
      : turnPhase === "user-speaking"
      ? "bg-emerald-500/22"
      : turnPhase === "listening"
      ? "bg-emerald-500/12"
      : turnPhase === "connecting"
      ? "bg-indigo-500/18"
      : "bg-sky-500/8";

  const agentDisplayName = config.agentName.trim() || "Voice Agent";

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      {/* Main Studio Stage */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-border/80 bg-background/80 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {/* Active Workspace Agent pill */}
            <button
              type="button"
              onClick={() => setWorkspaceOpen(true)}
              className="group inline-flex max-w-[230px] items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1.5 text-xs transition-colors hover:border-foreground/25 hover:bg-accent"
            >
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  connected
                    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                    : connecting
                    ? "animate-pulse bg-indigo-400"
                    : config.agentId.trim()
                    ? "bg-sky-400"
                    : "bg-muted-foreground/50"
                )}
              />
              <span className="truncate font-medium">
                {config.agentId.trim() ? agentDisplayName : "Select Agent"}
              </span>
              {connected && (
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatDuration(callSeconds)}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Visualizer switcher */}
            <div className="hidden items-center rounded-lg border border-border bg-muted/50 p-0.5 sm:flex">
              <button
                type="button"
                onClick={() => setVisualizerMode("orb")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                  visualizerMode === "orb"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                title="3D Orb Visualizer"
              >
                <Circle className="h-3 w-3" />
                Orb
              </button>
              <button
                type="button"
                onClick={() => setVisualizerMode("bars")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                  visualizerMode === "bars"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                title="Bar Frequency Visualizer"
              >
                <AudioLines className="h-3 w-3" />
                Bars
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPodcastOpen(true)}
              className="gap-1.5 rounded-lg"
              title="Generate 2-minute AI podcast dialogue from your knowledge base"
            >
              <Podcast className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Podcast</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setKbOpen(true)}
              className="gap-1.5 rounded-lg"
              title="Manage UBS Insights, upload local docs & Knowledge Base"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Knowledge</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setHistoryOpen(true)}
              className="gap-1.5 rounded-lg"
              title="View saved conversation history"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden md:inline">History</span>
              {historyCount > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-[1px] font-mono text-[10px] text-muted-foreground tabular-nums">
                  {historyCount}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setLogsOpen(true)}
              aria-label="Open execution flow logs"
              title="Execution flow logs"
            >
              <Terminal className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAudioOpen(true)}
              className="gap-1.5 rounded-lg"
              title="Audio devices (speakers, headphones, microphone)"
            >
              <Headphones className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Audio</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setWorkspaceOpen(true)}
              className="gap-1.5 rounded-lg"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Workspace</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              title="Toggle light/dark mode"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setMobileTranscriptOpen(true)}
              className="lg:hidden"
              aria-label="Open transcript"
            >
              <MessageSquare className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Center Stage */}
        <main className="studio-grid relative flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden px-4 py-6 sm:px-8">
          {/* Atmospheric radial glow behind Orb */}
          <div
            className={cn(
              "pointer-events-none absolute left-1/2 top-[44%] h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[110px] transition-colors duration-700",
              ambientGlowClass
            )}
          />

          {/* Error Banner */}
          {displayError && (
            <div className="relative z-10 flex w-full max-w-2xl items-start justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/12 px-4 py-3 text-xs text-red-200 backdrop-blur-md animate-fade-in-up">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="min-w-0 space-y-2">
                  <p className="break-words leading-relaxed">{displayError}</p>
                  {displayError.toLowerCase().includes("authentication") &&
                    config.authMode === "public" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          onUpdateConfig({ authMode: "private" });
                          setSessionError(null);
                          setWorkspaceOpen(true);
                        }}
                        className="h-7 text-[11px] border-red-400/40 bg-red-500/10 text-red-100 hover:bg-red-500/20"
                      >
                        Switch to Private Workspace mode
                      </Button>
                    )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSessionError(null)}
                className="shrink-0 rounded p-0.5 text-red-300 hover:bg-red-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!displayError && <div className="h-2 shrink-0" />}

          {/* Hero Visualizer */}
          <div className="relative z-10 flex flex-col items-center justify-center gap-6">
            {/* Turn-taking indicator pill */}
            <div
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium backdrop-blur-md transition-all duration-300",
                turnPhase === "agent-speaking"
                  ? "border-sky-500/40 bg-sky-500/12 text-sky-300"
                  : turnPhase === "interrupted"
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-300 scale-105"
                  : turnPhase === "user-speaking"
                  ? "border-emerald-500/45 bg-emerald-500/12 text-emerald-300"
                  : turnPhase === "listening"
                  ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-400/90"
                  : turnPhase === "connecting"
                  ? "border-indigo-500/35 bg-indigo-500/10 text-indigo-300"
                  : "border-border bg-card/70 text-muted-foreground"
              )}
            >
              {turnPhase === "interrupted" ? (
                <Zap className="h-3.5 w-3.5 animate-pulse" />
              ) : (
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    turnPhase === "agent-speaking"
                      ? "bg-sky-400 animate-pulse"
                      : turnPhase === "user-speaking"
                      ? "bg-emerald-400 animate-ping"
                      : turnPhase === "listening"
                      ? "bg-emerald-400"
                      : turnPhase === "connecting"
                      ? "bg-indigo-400 animate-pulse"
                      : "bg-muted-foreground/50"
                  )}
                />
              )}
              <span>
                {turnPhase === "agent-speaking"
                  ? "Agent turn"
                  : turnPhase === "interrupted"
                  ? "Barge-in detected"
                  : turnPhase === "user-speaking"
                  ? "Your turn"
                  : turnPhase === "listening"
                  ? isMuted
                    ? "Muted"
                    : "Listening"
                  : turnPhase === "connecting"
                  ? "Connecting"
                  : "Standby"}
              </span>
            </div>

            {/* Orb or Bar Visualizer Stage */}
            <div className="relative flex h-64 w-64 items-center justify-center sm:h-72 sm:w-72">
              {connected && !isMuted && (
                <div
                  className={cn(
                    "pointer-events-none absolute inset-2 rounded-full border transition-colors duration-500 animate-pulse-ring",
                    turnPhase === "interrupted"
                      ? "border-amber-400/45"
                      : turnPhase === "agent-speaking"
                      ? "border-sky-400/35"
                      : "border-emerald-400/30"
                  )}
                />
              )}

              {visualizerMode === "orb" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!connected && !connecting) handleStartCall();
                  }}
                  title={
                    connected
                      ? "Live voice conversation"
                      : "Click to start voice conversation"
                  }
                  className={cn(
                    "relative h-full w-full rounded-full p-2.5 transition-transform duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    !connected && "cursor-pointer hover:scale-[1.03] active:scale-[0.99]"
                  )}
                >
                  <div className="h-full w-full rounded-full">
                    <Orb
                      colors={orbColors}
                      seed={42}
                      agentState={orbState}
                      interrupted={interruptedFlash}
                      vadScore={
                        connected && sessionMode !== "text" ? vadScore : 0
                      }
                      isMuted={isMuted}
                      isTextOnly={connected && sessionMode === "text"}
                      getInputVolume={
                        connected && sessionMode !== "text"
                          ? getInputVolume
                          : undefined
                      }
                      getOutputVolume={
                        connected && sessionMode !== "text"
                          ? getOutputVolume
                          : undefined
                      }
                      getInputByteFrequencyData={
                        connected && sessionMode !== "text"
                          ? getInputByteFrequencyData
                          : undefined
                      }
                      getOutputByteFrequencyData={
                        connected && sessionMode !== "text"
                          ? getOutputByteFrequencyData
                          : undefined
                      }
                    />
                  </div>
                </button>
              ) : (
                <div className="flex h-44 w-full items-center justify-center rounded-3xl border border-border/80 bg-card/65 px-6 shadow-xl backdrop-blur-xl">
                  <BarVisualizer
                    state={visualizerState}
                    barCount={28}
                    minHeight={12}
                    maxHeight={92}
                    getFrequencyData={activeFrequencyGetter}
                    className="h-28"
                  />
                </div>
              )}
            </div>

            {/* Status headline & guidance */}
            <div className="flex flex-col items-center gap-1.5 text-center">
              <ShimmeringText
                text={statusHeadline}
                active={connecting || turnPhase === "agent-speaking" || turnPhase === "user-speaking"}
                className={cn(
                  "text-lg sm:text-xl font-semibold",
                  !connecting &&
                    turnPhase !== "agent-speaking" &&
                    turnPhase !== "user-speaking" &&
                    "text-foreground"
                )}
              />
              <p className="max-w-md text-xs text-muted-foreground sm:text-[13px]">
                {statusHint}
              </p>

              {/* Agent metadata badges */}
              {(agentDetail?.conversation_config?.agent?.language ||
                agentDetail?.conversation_config?.turn?.turn_eagerness ||
                conversationId) && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  {agentDetail?.conversation_config?.agent?.language && (
                    <span className="rounded-full border border-border bg-card/70 px-2.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                      Lang: {agentDetail.conversation_config.agent.language}
                    </span>
                  )}
                  {agentDetail?.conversation_config?.turn?.turn_eagerness && (
                    <span className="rounded-full border border-border bg-card/70 px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      Turn: {agentDetail.conversation_config.turn.turn_eagerness}
                    </span>
                  )}
                  {conversationId && (
                    <span
                      className="rounded-full border border-border bg-card/70 px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                      title={conversationId}
                    >
                      ID: {conversationId.slice(0, 14)}…
                    </span>
                  )}
                </div>
              )}

              {/* First-run setup CTA */}
              {!config.agentId.trim() && !connected && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setWorkspaceOpen(true)}
                  className="mt-3 rounded-full border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Connect Workspace</span>
                </Button>
              )}
            </div>
          </div>

          {/* Bottom Controls Dock */}
          <div className="relative z-10 flex w-full flex-col items-center gap-2.5">
            <TurnActivityStrip
              connected={connected}
              turnPhase={turnPhase}
              vadScore={vadScore}
              interruptionCount={interruptionCount}
              pingMs={pingMs}
              protocol={config.connectionType}
              contextUsage={contextUsage}
              events={events}
            />

            <ConversationBar
              connected={connected}
              connecting={connecting}
              sessionMode={sessionMode}
              agentName={agentDisplayName}
              isMuted={isMuted}
              isSpeaking={isSpeaking}
              isListening={isListening}
              volume={volume}
              getInputVolume={connected ? getInputVolume : undefined}
              getOutputVolume={connected ? getOutputVolume : undefined}
              canStart={Boolean(config.agentId.trim())}
              onStart={handleStartCall}
              onEnd={handleEndCall}
              onToggleMute={() => {
                setMuted(!isMuted);
                pushEvent(
                  "device",
                  !isMuted ? "Microphone muted" : "Microphone unmuted"
                );
              }}
              onToggleSpeakerMute={handleToggleSpeakerMute}
              onSendMessage={handleSendTextMessage}
              onUserActivity={sendUserActivity}
            />

            {/* Active audio routing micro-caption */}
            <button
              type="button"
              onClick={() => setAudioOpen(true)}
              className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="truncate max-w-[180px]">Mic: {activeMicLabel}</span>
              <span className="opacity-40">•</span>
              <span className="truncate max-w-[180px]">
                Out: {activeSpeakerLabel}
              </span>
              <span className="opacity-40">•</span>
              <span className="uppercase font-mono text-[10px]">
                {config.authMode} · {config.connectionType}
              </span>
            </button>
          </div>
        </main>
      </div>

      {/* Desktop Right Transcript Sidebar */}
      <TranscriptPanel
        messages={messages}
        agentName={agentDisplayName}
        streamingAgentText={streamingAgentText}
        isUserSpeaking={isUserActive}
        isAgentSpeaking={isSpeaking}
        canSendFeedback={canSendFeedback}
        onFeedback={handleFeedback}
        onClear={() => setMessages([])}
        className="hidden w-[380px] shrink-0 lg:flex xl:w-[420px]"
      />

      {/* Mobile Transcript Drawer */}
      {mobileTranscriptOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileTranscriptOpen(false)}
        >
          <div
            className="relative h-full w-full max-w-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setMobileTranscriptOpen(false)}
              className="absolute right-12 top-3 z-10"
              aria-label="Close transcript"
            >
              <X className="h-4 w-4" />
            </Button>
            <TranscriptPanel
              messages={messages}
              agentName={agentDisplayName}
              streamingAgentText={streamingAgentText}
              isUserSpeaking={isUserActive}
              isAgentSpeaking={isSpeaking}
              canSendFeedback={canSendFeedback}
              onFeedback={handleFeedback}
              onClear={() => setMessages([])}
            />
          </div>
        </div>
      )}

      {/* Workspace Configuration Drawer */}
      <WorkspaceDrawer
        open={workspaceOpen}
        onClose={() => setWorkspaceOpen(false)}
        config={config}
        envKeyConfigured={envKeyConfigured}
        onUpdateConfig={onUpdateConfig}
        onSelectAgentDetail={onSelectAgentDetail}
        connected={connected}
      />

      {/* Audio & Device Selection Drawer */}
      <AudioSettingsPanel
        open={audioOpen}
        onClose={() => setAudioOpen(false)}
        inputDevices={audioDevices.inputDevices}
        outputDevices={audioDevices.outputDevices}
        selectedInputId={selectedInputId}
        selectedOutputId={selectedOutputId}
        onSelectInput={handleSelectInput}
        onSelectOutput={handleSelectOutput}
        volume={volume}
        onVolumeChange={handleVolumeChange}
        permissionState={audioDevices.permissionState}
        supportsOutputSelection={audioDevices.supportsOutputSelection}
        deviceError={audioDevices.error}
        onRefreshDevices={audioDevices.refreshDevices}
        connected={connected}
      />

      {/* Separate Conversation History View */}
      <HistoryPanel
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        activeUserId={config.userId}
        onChangeActiveUserId={(userId) => onUpdateConfig({ userId })}
        refreshSignal={historyRefreshSignal}
        onSessionCountChange={onHistoryCountChange}
      />

      {/* Separate Knowledge Base & UBS Insights Page */}
      <KnowledgeBasePage
        open={kbOpen}
        onClose={() => setKbOpen(false)}
        agentId={config.agentId}
        agentName={agentDisplayName}
        sessionApiKey={config.sessionApiKey}
        hasApiAccess={
          envKeyConfigured || config.sessionApiKey.trim().length > 0
        }
      />

      {/* Separate AI Podcast Studio Page */}
      <PodcastStudioPage
        open={podcastOpen}
        onClose={() => setPodcastOpen(false)}
        agentId={config.agentId}
        agentName={agentDisplayName}
        activeUserId={config.userId}
        elevenLabsApiKey={config.sessionApiKey}
        onEpisodeCreated={onHistoryRefresh}
      />

      {/* Live Execution Flow Logs Viewer */}
      <LogsPanel open={logsOpen} onClose={() => setLogsOpen(false)} />
    </div>
  );
}

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const envDefaultAgent =
    (import.meta.env.VITE_ELEVENLABS_AGENT_ID as string | undefined)?.trim() ??
    "";
  const envDefaultAgentName =
    (import.meta.env.VITE_ELEVENLABS_AGENT_NAME as string | undefined)?.trim() ??
    "";
  const rawEnvConnectionType = (
    import.meta.env.VITE_ELEVENLABS_CONNECTION_TYPE as string | undefined
  )
    ?.trim()
    .toLowerCase();
  const envDefaultConnectionType: "webrtc" | "websocket" =
    rawEnvConnectionType === "websocket" ? "websocket" : "webrtc";
  const envDefaultDynamicVariables =
    (import.meta.env.VITE_ELEVENLABS_DYNAMIC_VARIABLES as string | undefined)?.trim() ??
    "";

  const [theme, setTheme] = useState<"dark" | "light">(
    initialPrefs.theme ?? "dark"
  );
  const [envKeyConfigured, setEnvKeyConfigured] = useState(false);
  const [agentDetail, setAgentDetail] = useState<AgentDetail | null>(null);

  const [config, setConfig] = useState<WorkspaceConfig>({
    agentId: initialPrefs.agentId || envDefaultAgent,
    agentName:
      initialPrefs.agentName && initialPrefs.agentName !== "My Voice Agent"
        ? initialPrefs.agentName
        : envDefaultAgentName || "My Voice Agent",
    authMode: initialPrefs.authMode ?? "public",
    connectionType: initialPrefs.connectionType ?? envDefaultConnectionType,
    userId: initialPrefs.userId ?? "",
    sessionApiKey: "",
    rememberApiKeyInSession: false,
    dynamicVariablesJson: envDefaultDynamicVariables,
    startMuted: false,
    enableInterruptionsCue: true,
  });

  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [streamingAgentText, setStreamingAgentText] = useState("");
  const [vadScore, setVadScore] = useState(0);
  const [interruptionCount, setInterruptionCount] = useState(0);
  const [interruptedFlash, setInterruptedFlash] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [contextUsage, setContextUsage] = useState<{
    model?: string;
    used: number;
    limit: number;
  } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const [sessionMode, setSessionMode] = useState<"voice" | "text" | null>(null);

  const interruptTimerRef = useRef<number | null>(null);
  const streamBufferRef = useRef("");
  const pendingTextQueueRef = useRef<string[]>([]);
  const sessionModeRef = useRef<"voice" | "text" | null>(null);
  sessionModeRef.current = sessionMode;

  // Local history database session tracking refs
  const messagesRef = useRef<TranscriptMessage[]>([]);
  const interruptionCountRef = useRef(0);
  const configRef = useRef<WorkspaceConfig>(config);
  const activeHistorySessionIdRef = useRef<string | null>(null);
  const historyCreatingRef = useRef<Promise<string | null> | null>(null);
  const sessionStartedAtRef = useRef<string | null>(null);
  const sessionStartIndexRef = useRef(0);

  messagesRef.current = messages;
  interruptionCountRef.current = interruptionCount;
  configRef.current = config;

  // Load initial saved session count from local DB
  useEffect(() => {
    fetchHistoryUsers()
      .then((users) => {
        const total = users.reduce((sum, u) => sum + u.sessionCount, 0);
        setHistoryCount(total);
      })
      .catch(() => {
        // Ignore if running without local history middleware
      });
  }, [historyRefreshSignal]);

  // Persist updates to the active DB session whenever messages or interruptions change
  useEffect(() => {
    const sessionId = activeHistorySessionIdRef.current;
    if (!sessionId) return;

    const timer = window.setTimeout(() => {
      const all = messagesRef.current;
      const startIdx =
        sessionStartIndexRef.current <= all.length
          ? sessionStartIndexRef.current
          : 0;
      const sessionMessages = toHistoryMessages(all.slice(startIdx));
      const startedMs = sessionStartedAtRef.current
        ? new Date(sessionStartedAtRef.current).getTime()
        : Date.now();
      const durationSecs = Math.max(0, Math.round((Date.now() - startedMs) / 1000));

      updateHistorySessionApi(sessionId, {
        conversationId,
        userId: configRef.current.userId.trim() || "default",
        durationSecs,
        interruptionCount: interruptionCountRef.current,
        messages: sessionMessages,
      }).catch(() => {
        // Keep live conversation unaffected if local DB write fails
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [messages, interruptionCount, conversationId]);

  // Sync dark/light class onto <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  // Check local Vite API proxy health for .env.local key status
  useEffect(() => {
    fetchApiHealth()
      .then((health) => {
        setEnvKeyConfigured(health.envKeyConfigured);
        if (health.defaultAgentId) {
          setConfig((prev) =>
            prev.agentId ? prev : { ...prev, agentId: health.defaultAgentId! }
          );
        }
        if (health.defaultAgentName) {
          setConfig((prev) =>
            prev.agentName && prev.agentName !== "My Voice Agent"
              ? prev
              : { ...prev, agentName: health.defaultAgentName! }
          );
        }
        if (health.defaultConnectionType && !initialPrefs.connectionType) {
          setConfig((prev) => ({
            ...prev,
            connectionType: health.defaultConnectionType!,
          }));
        }
        if (health.defaultDynamicVariables) {
          setConfig((prev) =>
            prev.dynamicVariablesJson
              ? prev
              : { ...prev, dynamicVariablesJson: health.defaultDynamicVariables! }
          );
        }
        if (health.envKeyConfigured && !initialPrefs.authMode) {
          setConfig((prev) => ({ ...prev, authMode: "private" }));
        }
      })
      .catch(() => {
        // Standalone static hosting without local proxy middleware
      });
  }, [initialPrefs.authMode, initialPrefs.connectionType]);

  const pushEvent = useCallback(
    (type: TelemetryEvent["type"], label: string, detail?: string) => {
      const flow =
        type === "device"
          ? "DEVICE"
          : sessionModeRef.current === "text"
          ? "CHAT"
          : "VOICE";
      const level =
        type === "error"
          ? "error"
          : type === "interruption"
          ? "warn"
          : "info";
      logClientFlow(
        level,
        flow,
        label,
        detail ? { detail } : undefined
      );
      setEvents((prev) => [
        {
          id: createId("evt"),
          timestamp: new Date(),
          type,
          label,
          detail,
        },
        ...prev.slice(0, 99),
      ]);
    },
    []
  );

  const resetTelemetry = useCallback(() => {
    setVadScore(0);
    setInterruptionCount(0);
    setInterruptedFlash(false);
    setPingMs(null);
    setContextUsage(null);
    setStreamingAgentText("");
    streamBufferRef.current = "";
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<WorkspaceConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleConnect = useCallback(
    ({ conversationId: id }: { conversationId: string }) => {
      setConversationId(id);
      setSessionError(null);
      const startedAt = new Date().toISOString();
      sessionStartedAtRef.current = startedAt;
      // Preserve optimistic first queued text message inside the saved session
      if (pendingTextQueueRef.current.length === 0) {
        sessionStartIndexRef.current = messagesRef.current.length;
      }

      const isTextMode = sessionModeRef.current === "text";
      const connMessage: TranscriptMessage = {
        id: createId("sys_conn"),
        role: "system",
        systemKind: "connected",
        content: isTextMode
          ? "Connected — live text chat started"
          : "Connected — live voice session started",
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, connMessage]);
      pushEvent("status", isTextMode ? "Text chat connected" : "Connected", id);

      const currentConfig = configRef.current;
      const startIdx =
        sessionStartIndexRef.current <= messagesRef.current.length
          ? sessionStartIndexRef.current
          : 0;
      const initialMessages = toHistoryMessages([
        ...messagesRef.current.slice(startIdx),
        connMessage,
      ]);
      const createPromise = createHistorySessionApi({
        conversationId: id,
        userId: currentConfig.userId.trim() || "default",
        agentId: currentConfig.agentId.trim(),
        agentName: currentConfig.agentName.trim() || "Voice Agent",
        connectionType: isTextMode ? "websocket" : currentConfig.connectionType,
        startedAt,
        messages: initialMessages,
      })
        .then((session) => {
          activeHistorySessionIdRef.current = session.id;
          setHistoryRefreshSignal((n) => n + 1);
          return session.id;
        })
        .catch(() => null);
      historyCreatingRef.current = createPromise;
    },
    [pushEvent]
  );

  const handleDisconnect = useCallback(
    (details: DisconnectionDetails) => {
      setConversationId(null);
      setVadScore(0);
      setStreamingAgentText("");
      streamBufferRef.current = "";

      const detailText =
        details.reason === "error"
          ? `Disconnected (error): ${details.message}${
              details.closeReason ? ` — ${details.closeReason}` : ""
            }`
          : details.reason === "agent"
          ? `Agent ended the conversation${
              details.closeReason ? ` (${details.closeReason})` : ""
            }`
          : "Call ended";

      const discMessage: TranscriptMessage = {
        id: createId("sys_disc"),
        role: "system",
        systemKind: details.reason === "error" ? "error" : "disconnected",
        content: detailText,
        timestamp: new Date(),
      };

      const startIdx =
        sessionStartIndexRef.current <= messagesRef.current.length
          ? sessionStartIndexRef.current
          : 0;
      const finalMessages = toHistoryMessages([
        ...messagesRef.current.slice(startIdx),
        discMessage,
      ]);
      const finalInterruptions = interruptionCountRef.current;
      const startedAt = sessionStartedAtRef.current;
      const endedAt = new Date().toISOString();
      const durationSecs = startedAt
        ? Math.max(
            0,
            Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000)
          )
        : 0;
      const pendingCreate = historyCreatingRef.current;
      const existingId = activeHistorySessionIdRef.current;
      const currentUserId = configRef.current.userId.trim() || "default";

      activeHistorySessionIdRef.current = null;
      historyCreatingRef.current = null;
      sessionStartedAtRef.current = null;
      pendingTextQueueRef.current = [];
      setSessionMode(null);

      const finalize = (sessionId: string | null) => {
        if (!sessionId) return;
        updateHistorySessionApi(sessionId, {
          userId: currentUserId,
          status: details.reason === "error" ? "error" : "completed",
          endedAt,
          durationSecs,
          interruptionCount: finalInterruptions,
          endReason: detailText,
          messages: finalMessages,
        })
          .then(() => setHistoryRefreshSignal((n) => n + 1))
          .catch(() => {});
      };

      if (existingId) {
        finalize(existingId);
      } else if (pendingCreate) {
        pendingCreate.then(finalize);
      }

      setMessages((prev) => [...prev, discMessage]);
      pushEvent(
        details.reason === "error" ? "error" : "status",
        detailText
      );
    },
    [pushEvent]
  );

  const handleMessage = useCallback(
    (payload: MessagePayload) => {
      const role: "user" | "agent" = payload.role === "user" ? "user" : "agent";
      if (role === "agent") {
        streamBufferRef.current = "";
        setStreamingAgentText("");
      }

      setMessages((prev) => [
        ...prev,
        {
          id: createId(`msg_${role}`),
          role,
          content: payload.message,
          timestamp: new Date(),
          eventId: payload.event_id,
        },
      ]);
      pushEvent(
        "message",
        role === "user" ? "User turn transcribed" : "Agent turn completed",
        payload.message.slice(0, 60)
      );
    },
    [pushEvent]
  );

  const handleModeChange = useCallback(
    ({ mode }: { mode: "speaking" | "listening" }) => {
      pushEvent("mode", mode === "speaking" ? "Agent speaking" : "Listening");
    },
    [pushEvent]
  );

  const handleInterruption = useCallback(() => {
    setInterruptionCount((c) => c + 1);
    setInterruptedFlash(true);
    if (interruptTimerRef.current) {
      window.clearTimeout(interruptTimerRef.current);
    }
    interruptTimerRef.current = window.setTimeout(() => {
      setInterruptedFlash(false);
    }, 1800);

    // Commit any partial streaming agent text as interrupted
    const partial = streamBufferRef.current.trim();
    streamBufferRef.current = "";
    setStreamingAgentText("");

    setMessages((prev) => {
      const next = [...prev];
      if (partial) {
        next.push({
          id: createId("msg_agent_int"),
          role: "agent",
          content: `${partial}…`,
          timestamp: new Date(),
          interrupted: true,
        });
      } else {
        // Flag the most recent agent bubble as interrupted
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === "agent") {
            next[i] = { ...next[i], interrupted: true };
            break;
          }
        }
      }
      next.push({
        id: createId("sys_int"),
        role: "system",
        systemKind: "interruption",
        content: "Interrupted — handing turn back to you",
        timestamp: new Date(),
      });
      return next;
    });

    pushEvent("interruption", "User interrupted agent (barge-in)");
  }, [pushEvent]);

  const handleAgentResponseCorrection = useCallback(
    (event: {
      original_agent_response?: string;
      corrected_agent_response?: string;
    }) => {
      const corrected = event?.corrected_agent_response;
      const original = event?.original_agent_response;
      if (!corrected) return;

      setMessages((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === "agent") {
            next[i] = {
              ...next[i],
              originalContent: original ?? next[i].content,
              content: corrected,
              corrected: true,
              interrupted: true,
            };
            break;
          }
        }
        return next;
      });
      pushEvent("correction", "Agent response trimmed after interruption");
    },
    [pushEvent]
  );

  const handleAgentChatResponsePart = useCallback(
    (part: { type?: string; text?: string }) => {
      if (part.type === "start") {
        streamBufferRef.current = "";
        setStreamingAgentText("");
      } else if (part.type === "delta" && part.text) {
        streamBufferRef.current += part.text;
        setStreamingAgentText(streamBufferRef.current);
      } else if (part.type === "stop") {
        // Final message will be committed via onMessage
      }
    },
    []
  );

  const handleVadScore = useCallback(({ vadScore: score }: { vadScore: number }) => {
    setVadScore(score);
  }, []);

  const handlePing = useCallback((event: { ping_ms?: number | null }) => {
    if (typeof event?.ping_ms === "number") {
      setPingMs(Math.round(event.ping_ms));
    }
  }, []);

  const handleContextUsage = useCallback(
    (event: {
      model?: string;
      context_tokens?: number;
      context_limit_tokens?: number;
    }) => {
      if (
        typeof event.context_tokens === "number" &&
        typeof event.context_limit_tokens === "number"
      ) {
        setContextUsage({
          model: event.model,
          used: event.context_tokens,
          limit: event.context_limit_tokens,
        });
      }
    },
    []
  );

  const handleStatusChange = useCallback(
    ({ status: nextStatus }: { status: string }) => {
      pushEvent("status", `Status: ${nextStatus}`);
    },
    [pushEvent]
  );

  const handleDebug = useCallback(
    (info: unknown) => {
      if (info && typeof info === "object" && "type" in info) {
        const type = String((info as { type?: unknown }).type ?? "");
        if (type === "send_message_error" || type.includes("error")) {
          pushEvent("error", `Debug: ${type}`, JSON.stringify(info).slice(0, 140));
        }
      }
    },
    [pushEvent]
  );

  const handleError = useCallback(
    (message: string) => {
      setSessionError(message);
      pushEvent("error", "Conversation error", message);
    },
    [pushEvent]
  );

  return (
    <ConversationProvider
      onConnect={handleConnect}
      onDisconnect={handleDisconnect}
      onMessage={handleMessage}
      onModeChange={handleModeChange}
      onStatusChange={handleStatusChange}
      onInterruption={handleInterruption}
      onAgentResponseCorrection={handleAgentResponseCorrection}
      onAgentChatResponsePart={handleAgentChatResponsePart}
      onVadScore={handleVadScore}
      onPing={handlePing}
      onContextUsage={handleContextUsage}
      onDebug={handleDebug}
      onError={handleError}
    >
      <VoiceStudioInner
        config={config}
        envKeyConfigured={envKeyConfigured}
        onUpdateConfig={handleUpdateConfig}
        agentDetail={agentDetail}
        onSelectAgentDetail={setAgentDetail}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === "dark" ? "light" : "dark"))
        }
        messages={messages}
        setMessages={setMessages}
        streamingAgentText={streamingAgentText}
        setStreamingAgentText={setStreamingAgentText}
        vadScore={vadScore}
        interruptionCount={interruptionCount}
        interruptedFlash={interruptedFlash}
        pingMs={pingMs}
        contextUsage={contextUsage}
        conversationId={conversationId}
        events={events}
        pushEvent={pushEvent}
        sessionError={sessionError}
        setSessionError={setSessionError}
        resetTelemetry={resetTelemetry}
        historyRefreshSignal={historyRefreshSignal}
        historyCount={historyCount}
        onHistoryCountChange={setHistoryCount}
        onHistoryRefresh={() => setHistoryRefreshSignal((n) => n + 1)}
        sessionMode={sessionMode}
        setSessionMode={setSessionMode}
        pendingTextQueueRef={pendingTextQueueRef}
        sessionStartIndexRef={sessionStartIndexRef}
        messagesRef={messagesRef}
      />
    </ConversationProvider>
  );
}
