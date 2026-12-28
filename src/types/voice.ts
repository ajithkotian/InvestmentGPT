export type ConnectionProtocol = "webrtc" | "websocket";
export type AuthMode = "public" | "private";
export type TurnPhase =
  | "idle"
  | "connecting"
  | "listening"
  | "user-speaking"
  | "thinking"
  | "agent-speaking"
  | "interrupted"
  | "error";

export type OrbAgentState = null | "thinking" | "listening" | "talking";

export interface TranscriptMessage {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  originalContent?: string;
  timestamp: Date;
  eventId?: number;
  interrupted?: boolean;
  corrected?: boolean;
  feedback?: "like" | "dislike";
  systemKind?: "connected" | "disconnected" | "interruption" | "info" | "error";
}

export interface AgentSummary {
  agent_id: string;
  name: string;
  created_at_unix_secs?: number;
  updated_at_unix_secs?: number;
  archived?: boolean;
  access_info?: {
    is_creator?: boolean;
    creator_name?: string;
    role?: string;
  };
  tags?: string[];
}

export interface AgentDetail {
  agent_id: string;
  name: string;
  conversation_config?: {
    agent?: {
      first_message?: string;
      language?: string;
      dynamic_variables?: {
        dynamic_variable_placeholders?: Record<
          string,
          string | number | boolean
        >;
      };
      prompt?: {
        prompt?: string;
        llm?: string;
      };
    };
    turn?: {
      turn_timeout?: number;
      mode?: string;
      turn_eagerness?: string;
    };
    tts?: {
      voice_id?: string;
      model_id?: string;
    };
    conversation?: {
      max_duration_seconds?: number;
    };
  };
  platform_settings?: {
    auth?: {
      enable_auth?: boolean;
    };
  };
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface TelemetryEvent {
  id: string;
  timestamp: Date;
  type:
    | "status"
    | "mode"
    | "interruption"
    | "vad"
    | "correction"
    | "message"
    | "device"
    | "error"
    | "activity";
  label: string;
  detail?: string;
}

export interface WorkspaceConfig {
  agentId: string;
  agentName: string;
  authMode: AuthMode;
  connectionType: ConnectionProtocol;
  userId: string;
  sessionApiKey: string;
  rememberApiKeyInSession: boolean;
  dynamicVariablesJson: string;
  startMuted: boolean;
  enableInterruptionsCue: boolean;
}

export interface HistoryMessage {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  speakerName?: string;
  originalContent?: string;
  timestamp: string;
  eventId?: number;
  interrupted?: boolean;
  corrected?: boolean;
  feedback?: "like" | "dislike";
  systemKind?: "connected" | "disconnected" | "interruption" | "info" | "error";
}

export type HistorySessionStatus = "active" | "completed" | "error";
export type HistorySessionKind = "conversation" | "podcast";

export interface HistoryPodcastMeta {
  host1Name: string;
  host1Voice: string;
  host2Name: string;
  host2Voice: string;
  style: string;
  tone: string;
  topic: string;
  sourceNames: string[];
  scriptModel: string;
  ttsModel: string;
  audioBytes: number;
}

export interface HistorySession {
  id: string;
  kind?: HistorySessionKind;
  podcastEpisodeId?: string | null;
  podcastMeta?: HistoryPodcastMeta | null;
  conversationId: string | null;
  userId: string;
  agentId: string;
  agentName: string;
  title: string;
  connectionType: ConnectionProtocol;
  status: HistorySessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSecs: number;
  interruptionCount: number;
  endReason?: string;
  messages: HistoryMessage[];
  updatedAt: string;
}

export interface HistorySessionSummary {
  id: string;
  kind: HistorySessionKind;
  podcastEpisodeId?: string | null;
  podcastMeta?: HistoryPodcastMeta | null;
  conversationId: string | null;
  userId: string;
  agentId: string;
  agentName: string;
  title: string;
  connectionType: ConnectionProtocol;
  status: HistorySessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSecs: number;
  interruptionCount: number;
  endReason?: string;
  messageCount: number;
  userMessageCount: number;
  agentMessageCount: number;
  preview: string;
  updatedAt: string;
}

export interface HistoryUserSummary {
  userId: string;
  sessionCount: number;
  totalMessages: number;
  totalInterruptions: number;
  lastActiveAt: string;
}

export type KbArticleSource =
  | "ubs_daily"
  | "ubs_insights"
  | "manual_url"
  | "manual_text";

export interface KbSourceDef {
  id: string;
  label: string;
  url: string;
}

export interface KbArticle {
  id: string;
  title: string;
  url: string | null;
  canonicalKey: string;
  contentHash: string;
  source: KbArticleSource;
  sourceLabel: string;
  summary: string;
  content: string;
  publishedAt?: string;
  fetchedAt: string;
  elevenLabsDocId: string | null;
  elevenLabsDocType: "url" | "text" | "file" | null;
  ragStatus: string | null;
  attachedToAgent: boolean;
}

export interface UbsSourceSyncStatus {
  id: string;
  label: string;
  url: string;
  status: "ok" | "blocked" | "error";
  httpStatus?: number;
  message: string;
  foundCount: number;
  addedCount: number;
  duplicateCount: number;
  checkedAt: string;
}

export interface ElevenLabsRagConfig {
  enabled: boolean;
  embedding_model?: string;
  optional_rag_enabled?: boolean;
  max_vector_distance?: number;
  max_documents_length?: number;
  max_retrieved_rag_chunks_count?: number;
  include_source_urls?: boolean;
  [key: string]: unknown;
}

export interface ElevenLabsKbDocument {
  id: string;
  name: string;
  type: "file" | "url" | "text" | "folder" | string;
  sizeBytes?: number;
  createdAtUnix?: number;
  updatedAtUnix?: number;
  attachedToAgent: boolean;
  usageMode?: string;
}

export interface ElevenLabsKbOverview {
  agentId: string;
  agentName: string;
  documents: ElevenLabsKbDocument[];
  rag: ElevenLabsRagConfig | null;
  attachedCount: number;
  strictGroundingEnabled: boolean;
  promptPreview: string;
}

export interface GeminiVoiceOption {
  id: string;
  label: string;
  tone: string;
  genderHint: string;
}

export interface GeminiModelOption {
  id: string;
  label: string;
}

export interface PodcastDialogueLine {
  speaker: string;
  text: string;
}

export type PodcastStyle = "deep_dive" | "executive_brief" | "debate" | "qa";

export interface PodcastSourceOption {
  id: string;
  kind: "elevenlabs" | "article";
  name: string;
  attachedToAgent?: boolean;
  sizeBytes?: number;
}

export interface PodcastEpisode {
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
