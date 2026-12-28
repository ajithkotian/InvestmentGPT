import { useEffect, useRef, useState } from "react";
import {
  AudioWaveform,
  Check,
  Copy,
  Download,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  Zap,
} from "lucide-react";
import { cn, formatTimestamp } from "@/lib/utils";
import type { TranscriptMessage } from "@/types/voice";
import { Message, MessageAvatar, MessageContent } from "@/components/ui/message";
import { Response } from "@/components/ui/response";
import { Button } from "@/components/ui/button";

interface TranscriptPanelProps {
  messages: TranscriptMessage[];
  agentName: string;
  streamingAgentText?: string;
  isUserSpeaking?: boolean;
  isAgentSpeaking?: boolean;
  canSendFeedback?: boolean;
  onFeedback?: (messageId: string, like: boolean, eventId?: number) => void;
  onClear?: () => void;
  className?: string;
}

export function TranscriptPanel({
  messages,
  agentName,
  streamingAgentText,
  isUserSpeaking = false,
  isAgentSpeaking = false,
  canSendFeedback = false,
  onFeedback,
  onClear,
  className,
}: TranscriptPanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: "smooth",
    });
  }, [messages.length, streamingAgentText, isUserSpeaking]);

  const handleCopyOne = async (msg: TranscriptMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard might be unavailable in insecure contexts
    }
  };

  const handleCopyTranscript = async () => {
    const lines = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        const who = m.role === "user" ? "You" : agentName;
        const flag = m.interrupted ? " [interrupted]" : "";
        return `[${formatTimestamp(m.timestamp)}] ${who}${flag}: ${m.content}`;
      });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleExport = () => {
    const payload = {
      agentName,
      exportedAt: new Date().toISOString(),
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
        originalContent: m.originalContent,
        timestamp: m.timestamp.toISOString(),
        interrupted: m.interrupted,
        corrected: m.corrected,
        feedback: m.feedback,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voice-transcript-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const conversationCount = messages.filter((m) => m.role !== "system").length;

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 flex-col border-l border-border bg-card/45 backdrop-blur-xl",
        className
      )}
    >
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Conversation
          </h2>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {conversationCount}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleCopyTranscript}
            disabled={conversationCount === 0}
            title="Copy transcript"
            aria-label="Copy transcript"
          >
            {copiedAll ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleExport}
            disabled={conversationCount === 0}
            title="Export JSON transcript"
            aria-label="Export JSON transcript"
          >
            <Download className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClear}
            disabled={messages.length === 0}
            title="Clear transcript"
            aria-label="Clear transcript"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Scrollable transcript body */}
      <div
        ref={scrollRef}
        className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 && !streamingAgentText ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-muted/60 text-muted-foreground">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Ready for live conversation
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Connect to your ElevenLabs agent and speak naturally using your
                speakers or headphones. You can interrupt the agent mid-sentence
                at any time.
              </p>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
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
                        {formatTimestamp(msg.timestamp)}
                      </span>
                    </div>
                  </Message>
                );
              }

              const isUser = msg.role === "user";

              return (
                <Message key={msg.id} from={isUser ? "user" : "assistant"}>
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
                    <div className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground/80">
                        {isUser ? "You" : agentName}
                      </span>
                      <span className="font-mono text-[10px]">
                        {formatTimestamp(msg.timestamp)}
                      </span>
                      {msg.interrupted && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-[1px] text-[10px] font-medium text-amber-400">
                          <Zap className="h-2.5 w-2.5" />
                          Interrupted
                        </span>
                      )}
                      {msg.corrected && !msg.interrupted && (
                        <span className="rounded bg-violet-500/15 px-1.5 py-[1px] text-[10px] font-medium text-violet-300">
                          Adjusted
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

                    {/* Actions row */}
                    <div className="flex items-center gap-0.5 px-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => handleCopyOne(msg)}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                        title="Copy message"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>

                      {!isUser && canSendFeedback && onFeedback && (
                        <>
                          <button
                            type="button"
                            onClick={() => onFeedback(msg.id, true, msg.eventId)}
                            className={cn(
                              "rounded p-1 transition-colors hover:bg-accent",
                              msg.feedback === "like"
                                ? "text-emerald-400"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                            title="Helpful response"
                          >
                            <ThumbsUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onFeedback(msg.id, false, msg.eventId)}
                            className={cn(
                              "rounded p-1 transition-colors hover:bg-accent",
                              msg.feedback === "dislike"
                                ? "text-red-400"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                            title="Needs improvement"
                          >
                            <ThumbsDown className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </Message>
              );
            })}

            {/* Live streaming agent text preview */}
            {streamingAgentText && (
              <Message from="assistant">
                <MessageAvatar variant="assistant">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                </MessageAvatar>
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <div className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground/80">
                      {agentName}
                    </span>
                    <span className="shimmer-text text-[10px]">
                      {isAgentSpeaking ? "Speaking…" : "Streaming…"}
                    </span>
                  </div>
                  <MessageContent from="assistant" className="opacity-90">
                    <Response>{streamingAgentText}</Response>
                  </MessageContent>
                </div>
              </Message>
            )}

            {/* Live user speaking indicator */}
            {isUserSpeaking && (
              <Message from="user">
                <MessageAvatar variant="user">
                  <User className="h-3.5 w-3.5" />
                </MessageAvatar>
                <div className="flex items-center gap-1.5 rounded-2xl rounded-tr-sm border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-400">
                  <span className="flex gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400" />
                  </span>
                  <span className="ml-1 font-medium">Listening to you…</span>
                </div>
              </Message>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
