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
  originalContent?: string;
  timestamp: string;
  eventId?: number;
  interrupted?: boolean;
  corrected?: boolean;
  feedback?: "like" | "dislike";
  systemKind?: "connected" | "disconnected" | "interruption" | "info" | "error";
}

export type HistorySessionStatus = "active" | "completed" | "error";

export interface HistorySession {
  id: string;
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
