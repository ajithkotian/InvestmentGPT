import React, { useRef, useState } from "react";
import {
  Keyboard,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Loader2,
  X,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LiveWaveform } from "@/components/ui/live-waveform";
import { Button } from "@/components/ui/button";

export interface ConversationBarProps {
  connected: boolean;
  connecting: boolean;
  sessionMode?: "voice" | "text" | null;
  agentName?: string;
  isMuted: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  volume: number;
  getInputVolume?: () => number;
  getOutputVolume?: () => number;
  canStart: boolean;
  onStart: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleSpeakerMute: () => void;
  onSendMessage: (text: string) => void;
  onUserActivity: () => void;
  className?: string;
}

export function ConversationBar({
  connected,
  connecting,
  sessionMode = null,
  agentName,
  isMuted,
  isSpeaking,
  isListening,
  volume,
  getInputVolume,
  getOutputVolume,
  canStart,
  onStart,
  onEnd,
  onToggleMute,
  onToggleSpeakerMute,
  onSendMessage,
  onUserActivity,
  className,
}: ConversationBarProps) {
  const [textOpen, setTextOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isTextOnly = connected && sessionMode === "text";

  const handleToggleText = () => {
    setTextOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => inputRef.current?.focus(), 60);
      }
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || (!connected && !canStart)) return;
    onSendMessage(trimmed);
    setDraft("");
    inputRef.current?.focus();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
    if (connected) {
      onUserActivity();
    }
  };

  const activeWaveformColor = isSpeaking
    ? "#38bdf8"
    : isMuted || isTextOnly
    ? "#71717a"
    : "#34d399";

  return (
    <div
      className={cn(
        "flex w-full max-w-2xl flex-col gap-2.5",
        className
      )}
    >
      {/* Expandable text message composer (auto-starts ElevenLabs text chat if disconnected) */}
      {textOpen && (
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 rounded-2xl border border-border bg-card/90 p-2 shadow-xl backdrop-blur-xl animate-fade-in-up"
        >
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={handleInputChange}
            disabled={!connected && !canStart}
            placeholder={
              !connected && !canStart
                ? "Configure an Agent ID in Workspace to start chatting…"
                : isTextOnly
                ? `Message ${agentName || "your agent"}…`
                : connected
                ? "Type a message (agent waits while you type)…"
                : `Message ${agentName || "your agent"} (starts ElevenLabs text chat)…`
            }
            className="h-9 flex-1 bg-transparent px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
          />
          <Button
            type="submit"
            size="sm"
            disabled={!draft.trim() || (!connected && !canStart)}
            className="rounded-xl"
          >
            {connecting && !connected ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>{connecting && !connected ? "Sending…" : "Send"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setTextOpen(false)}
            aria-label="Close text input"
          >
            <X className="h-4 w-4" />
          </Button>
        </form>
      )}

      {/* Main ElevenLabs-style floating ConversationBar */}
      <div className="flex items-center gap-2 rounded-2xl border border-border/90 bg-card/85 p-2 shadow-2xl shadow-black/20 backdrop-blur-xl">
        {/* Call toggle button */}
        {!connected ? (
          <Button
            type="button"
            onClick={onStart}
            disabled={connecting || !canStart}
            size="lg"
            className="h-11 shrink-0 rounded-xl px-5 font-medium"
          >
            {connecting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Connecting…</span>
              </>
            ) : (
              <>
                <Phone className="h-4 w-4" />
                <span>Start call</span>
              </>
            )}
          </Button>
        ) : (
          <Button
            type="button"
            variant="destructive"
            onClick={onEnd}
            size="lg"
            className="h-11 shrink-0 rounded-xl px-5 font-medium"
          >
            <PhoneOff className="h-4 w-4" />
            <span>{isTextOnly ? "End chat" : "End"}</span>
          </Button>
        )}

        {/* Inline live waveform */}
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-xl border border-border/60 bg-background/50 px-3">
          {isTextOnly ? (
            <span className="w-full text-center text-xs font-medium text-muted-foreground">
              ElevenLabs text chat active
            </span>
          ) : (
            <LiveWaveform
              active={connected && (isSpeaking || (!isMuted && isListening))}
              processing={connecting}
              mode="scrolling"
              height={30}
              barWidth={2.5}
              barGap={2}
              barColor={activeWaveformColor}
              getVolume={isSpeaking ? getOutputVolume : getInputVolume}
              fadeEdges
            />
          )}
        </div>

        {/* Mic mute toggle */}
        <Button
          type="button"
          variant={isMuted && connected && !isTextOnly ? "destructive" : "outline"}
          size="icon"
          onClick={onToggleMute}
          disabled={!connected || isTextOnly}
          title={
            isTextOnly
              ? "Microphone unused in text chat mode"
              : isMuted
              ? "Unmute microphone (M)"
              : "Mute microphone (M)"
          }
          aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
          className="h-11 w-11 shrink-0 rounded-xl"
        >
          {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </Button>

        {/* Speaker mute quick toggle */}
        <Button
          type="button"
          variant={volume === 0 ? "secondary" : "outline"}
          size="icon"
          onClick={onToggleSpeakerMute}
          title={volume === 0 ? "Unmute speaker" : "Mute speaker"}
          aria-label={volume === 0 ? "Unmute speaker" : "Mute speaker"}
          className="h-11 w-11 shrink-0 rounded-xl"
        >
          {volume === 0 ? (
            <VolumeX className="h-4 w-4 text-amber-400" />
          ) : (
            <Volume2 className="h-4 w-4" />
          )}
        </Button>

        {/* Toggle text input */}
        <Button
          type="button"
          variant={textOpen ? "default" : "outline"}
          size="icon"
          onClick={handleToggleText}
          title="Toggle text input"
          aria-label="Toggle text input"
          className="h-11 w-11 shrink-0 rounded-xl"
        >
          <Keyboard className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
