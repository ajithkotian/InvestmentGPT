import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileAudio,
  Headphones,
  KeyRound,
  Loader2,
  Mic,
  Pause,
  Play,
  Podcast,
  RefreshCw,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import { cn, formatDuration } from "@/lib/utils";
import type {
  GeminiModelOption,
  GeminiVoiceOption,
  PodcastEpisode,
  PodcastSourceOption,
  PodcastStyle,
} from "@/types/voice";
import {
  deletePodcastEpisodeApi,
  fetchPodcastConfig,
  fetchPodcastEpisodes,
  fetchPodcastSources,
  generatePodcastAudioApi,
  generatePodcastScriptApi,
  getPodcastAudioUrl,
  previewGeminiVoiceApi,
} from "@/lib/podcast-api";
import { Button } from "@/components/ui/button";
import { logClientFlow } from "@/lib/logger";

interface PodcastStudioPageProps {
  open: boolean;
  onClose: () => void;
  agentId: string;
  agentName: string;
  activeUserId?: string;
  elevenLabsApiKey?: string;
  onEpisodeCreated?: () => void;
}

const TOPIC_SUGGESTIONS = [
  "2027 Equity & Sector Outlook",
  "Gold vs Copper Commodities",
  "British Pound & Currency Views",
  "AI Infrastructure Opportunities",
  "Eurozone Valuations & Earnings",
  "Key Portfolio Risks in 2027",
];

const STYLE_OPTIONS: { value: PodcastStyle; label: string; desc: string }[] = [
  {
    value: "deep_dive",
    label: "Deep Dive",
    desc: "NotebookLM-style curious banter",
  },
  {
    value: "executive_brief",
    label: "Executive Brief",
    desc: "Crisp institutional summary",
  },
  {
    value: "debate",
    label: "Debate",
    desc: "Bull case vs key risks",
  },
  {
    value: "qa",
    label: "Q&A Explainer",
    desc: "Smart investor questions",
  },
];

const TONE_OPTIONS = [
  "Warm, conversational, and insightful",
  "Analytical, calm, and institutional",
  "Energetic, curious, and engaging",
  "Measured, formal, and concise",
];

export function PodcastStudioPage({
  open,
  onClose,
  agentId,
  agentName,
  activeUserId,
  elevenLabsApiKey,
  onEpisodeCreated,
}: PodcastStudioPageProps) {
  const [geminiKeyConfigured, setGeminiKeyConfigured] = useState(false);
  const [sessionGeminiKey, setSessionGeminiKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [voices, setVoices] = useState<GeminiVoiceOption[]>([]);
  const [scriptModels, setScriptModels] = useState<GeminiModelOption[]>([]);
  const [ttsModels, setTtsModels] = useState<GeminiModelOption[]>([]);
  const [sources, setSources] = useState<PodcastSourceOption[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);

  // Studio configuration state
  const [topic, setTopic] = useState("2027 Market Outlook & Top Themes");
  const [style, setStyle] = useState<PodcastStyle>("deep_dive");
  const [tone, setTone] = useState(TONE_OPTIONS[0]);
  const [durationMinutes, setDurationMinutes] = useState(2);
  const [host1Name, setHost1Name] = useState("Maya");
  const [host1Voice, setHost1Voice] = useState("Kore");
  const [host2Name, setHost2Name] = useState("Alex");
  const [host2Voice, setHost2Voice] = useState("Charon");
  const [scriptModel, setScriptModel] = useState("gemini-3.5-flash-lite");
  const [ttsModel, setTtsModel] = useState("gemini-3.1-flash-tts-preview");

  // Draft script state (editable before audio synthesis)
  const [draftTitle, setDraftTitle] = useState("");
  const [draftScript, setDraftScript] = useState("");
  const [draftSourceNames, setDraftSourceNames] = useState<string[]>([]);

  // Generation & player state
  const [generatingStep, setGeneratingStep] = useState<
    null | "script" | "audio"
  >(null);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [activeEpisode, setActiveEpisode] = useState<PodcastEpisode | null>(
    null
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const hasGeminiKey =
    geminiKeyConfigured || sessionGeminiKey.trim().length > 0;

  const loadAll = useCallback(async () => {
    try {
      const [cfg, srcData, epList] = await Promise.all([
        fetchPodcastConfig(),
        fetchPodcastSources(agentId, elevenLabsApiKey),
        fetchPodcastEpisodes(),
      ]);
      setGeminiKeyConfigured(cfg.geminiKeyConfigured);
      setVoices(cfg.voices);
      setScriptModels(cfg.scriptModels);
      setTtsModels(cfg.ttsModels);
      setSources(srcData.sources);
      setEpisodes(epList);

      // Default select attached agent docs + local UBS articles
      setSelectedSourceIds((prev) => {
        if (prev.length > 0) {
          return prev.filter((id) => srcData.sources.some((s) => s.id === id));
        }
        const preferred = srcData.sources
          .filter((s) => s.kind === "article" || s.attachedToAgent)
          .map((s) => s.id);
        return preferred;
      });

      setActiveEpisode((prev) => {
        if (prev && epList.some((e) => e.id === prev.id)) return prev;
        return epList[0] ?? null;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load Podcast Studio."
      );
    }
  }, [agentId, elevenLabsApiKey]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    void loadAll();
  }, [open, loadAll]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, activeEpisode?.id]);

  // Pause audio when closing page
  useEffect(() => {
    if (!open && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }
  }, [open]);

  if (!open) return null;

  const toggleSource = (id: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePreviewVoice = async (voiceName: string, speakerName: string) => {
    if (!hasGeminiKey) {
      setError(
        "Configure your Podcast API key in Podcast Studio settings or .env.local to preview voices."
      );
      return;
    }
    setPreviewingVoice(voiceName);
    setError(null);
    try {
      const res = await previewGeminiVoiceApi({
        geminiApiKey: sessionGeminiKey,
        ttsModel,
        voiceName,
        speakerName,
      });
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      const audio = new Audio(
        `data:${res.mimeType};base64,${res.audioBase64}`
      );
      previewAudioRef.current = audio;
      await audio.play();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to preview voice."
      );
    } finally {
      setPreviewingVoice(null);
    }
  };

  const handleGenerateScriptOnly = async () => {
    if (!hasGeminiKey) {
      setError(
        "Configure your Podcast API key in Podcast Studio settings or .env.local first."
      );
      return;
    }
    if (selectedSourceIds.length === 0) {
      setError(
        "Select at least one Knowledge Base source to ground the dialogue."
      );
      return;
    }
    setGeneratingStep("script");
    setError(null);
    setNotice(null);
    logClientFlow("info", "PODCAST", "script.clicked", {
      topic: topic.trim(),
      style,
      durationMinutes,
      sourceCount: selectedSourceIds.length,
    });
    try {
      const res = await generatePodcastScriptApi({
        geminiApiKey: sessionGeminiKey,
        elevenLabsApiKey,
        scriptModel,
        topic: topic.trim(),
        style,
        tone,
        durationMinutes,
        host1Name: host1Name.trim() || "Maya",
        host2Name: host2Name.trim() || "Alex",
        selectedSourceIds,
        agentId,
      });
      setDraftTitle(res.title);
      setDraftScript(res.scriptText);
      setDraftSourceNames(res.sourceNames);
      setNotice(
        `Script ready: "${res.title}" (${res.lines.length} dialogue turns). Review or tweak below, then click Synthesize Audio.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate script."
      );
    } finally {
      setGeneratingStep(null);
    }
  };

  const handleSynthesizeAudio = async (override?: {
    title: string;
    scriptText: string;
    sourceNames: string[];
  }) => {
    const titleToUse = override?.title ?? draftTitle;
    const scriptToUse = override?.scriptText ?? draftScript;
    const sourcesToUse = override?.sourceNames ?? draftSourceNames;

    if (!scriptToUse.trim()) {
      setError("Generate or write a dialogue script first.");
      return;
    }

    setGeneratingStep("audio");
    setError(null);
    logClientFlow("info", "PODCAST", "audio.clicked", {
      title: titleToUse || topic.trim(),
      host1Voice,
      host2Voice,
      ttsModel,
    });
    try {
      const ep = await generatePodcastAudioApi({
        geminiApiKey: sessionGeminiKey,
        userId: activeUserId?.trim() || "default",
        scriptModel,
        ttsModel,
        title: titleToUse || topic.trim() || "InvestorGPT Podcast",
        topic: topic.trim(),
        style,
        tone,
        durationMinutes,
        host1Name: host1Name.trim() || "Maya",
        host1Voice,
        host2Name: host2Name.trim() || "Alex",
        host2Voice,
        sourceNames: sourcesToUse,
        scriptText: scriptToUse,
      });
      setEpisodes((prev) => [ep, ...prev]);
      setActiveEpisode(ep);
      setCurrentTime(0);
      setIsPlaying(false);
      onEpisodeCreated?.();
      setNotice(
        `Podcast "${ep.title}" generated (${formatDuration(
          ep.estimatedDurationSecs
        )}) using ${ep.host1Voice} & ${ep.host2Voice} and saved to History.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to synthesize podcast audio."
      );
    } finally {
      setGeneratingStep(null);
    }
  };

  const handleOneClickGenerate = async () => {
    if (!hasGeminiKey) {
      setError(
        "Configure your Podcast API key in Podcast Studio settings or .env.local first."
      );
      return;
    }
    if (selectedSourceIds.length === 0) {
      setError(
        "Select at least one Knowledge Base source to ground the dialogue."
      );
      return;
    }
    setGeneratingStep("script");
    setError(null);
    setNotice(null);
    logClientFlow("info", "PODCAST", "script.clicked", {
      topic: topic.trim(),
      style,
      durationMinutes,
      sourceCount: selectedSourceIds.length,
    });
    try {
      const scriptRes = await generatePodcastScriptApi({
        geminiApiKey: sessionGeminiKey,
        elevenLabsApiKey,
        scriptModel,
        topic: topic.trim(),
        style,
        tone,
        durationMinutes,
        host1Name: host1Name.trim() || "Maya",
        host2Name: host2Name.trim() || "Alex",
        selectedSourceIds,
        agentId,
      });
      setDraftTitle(scriptRes.title);
      setDraftScript(scriptRes.scriptText);
      setDraftSourceNames(scriptRes.sourceNames);
      await handleSynthesizeAudio({
        title: scriptRes.title,
        scriptText: scriptRes.scriptText,
        sourceNames: scriptRes.sourceNames,
      });
    } catch (err) {
      setGeneratingStep(null);
      setError(
        err instanceof Error ? err.message : "Failed to generate podcast."
      );
    }
  };

  const handleDeleteEpisode = async (id: string) => {
    try {
      await deletePodcastEpisodeApi(id);
      setConfirmDeleteId(null);
      onEpisodeCreated?.();
      setEpisodes((prev) => {
        const next = prev.filter((e) => e.id !== id);
        if (activeEpisode?.id === id) {
          setActiveEpisode(next[0] ?? null);
          setIsPlaying(false);
          setCurrentTime(0);
        }
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete episode."
      );
    }
  };

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el || !activeEpisode) return;
    if (el.paused) {
      void el.play();
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    setCurrentTime(next);
    if (audioRef.current) {
      audioRef.current.currentTime = next;
    }
  };

  const isBusy = generatingStep !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-0 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-7xl flex-col overflow-hidden border border-border bg-card shadow-2xl animate-fade-in-up sm:h-[92vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/35 bg-violet-500/12 text-violet-400">
              <Podcast className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground sm:text-base">
                  AI Podcast Studio
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-400">
                  AI Speech Studio
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {episodes.length} episodes
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Generate ~{durationMinutes}-minute NotebookLM-style dialogues
                grounded in your {agentName} Knowledge Base
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={loadAll}
              title="Refresh sources and episodes"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close podcast studio"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Notices */}
        {(error || notice) && (
          <div
            className={cn(
              "flex shrink-0 items-start justify-between gap-3 border-b px-5 py-2.5 text-xs",
              error
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            )}
          >
            <div className="flex items-start gap-2">
              {error ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{error || notice}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
              className="opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main 2-column Studio Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* LEFT: Configurator */}
          <div className="custom-scrollbar w-full shrink-0 space-y-5 overflow-y-auto border-b border-border bg-background/30 p-4 sm:p-5 lg:h-full lg:w-[440px] lg:border-b-0 lg:border-r">
            {/* Gemini API Key */}
            <div className="space-y-2 rounded-xl border border-border bg-card/60 p-3.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-violet-400" />
                  <span>Podcast API Key</span>
                </label>
                {geminiKeyConfigured && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    From .env.local
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={sessionGeminiKey}
                  onChange={(e) => setSessionGeminiKey(e.target.value)}
                  placeholder={
                    geminiKeyConfigured
                      ? "Using server key from .env.local (override optional)"
                      : "Enter API key for podcast generation"
                  }
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 pr-12 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground hover:text-foreground"
                >
                  {showKey ? "Hide" : "Show"}
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Used strictly by the local server middleware to generate scripts
                and multi-speaker speech. Can also be set in{" "}
                <code className="font-mono">.env.local</code>.
              </p>
            </div>

            {/* Topic focus */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">
                Episode Topic
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Gold vs Copper outlook for 2027"
                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="flex flex-wrap gap-1.5">
                {TOPIC_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setTopic(s)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] transition-colors",
                      topic === s
                        ? "border-teal-500/50 bg-teal-500/15 text-teal-300"
                        : "border-border bg-card/50 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {/* Knowledge Base Source Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Knowledge Base Sources ({selectedSourceIds.length} selected)
                </label>
              </div>
              {sources.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                  No Knowledge Base sources found yet. Add UBS articles or
                  upload documents in the <strong>Knowledge</strong> page.
                </p>
              ) : (
                <div className="custom-scrollbar max-h-36 space-y-1.5 overflow-y-auto pr-1">
                  {sources.map((src) => {
                    const checked = selectedSourceIds.includes(src.id);
                    return (
                      <label
                        key={src.id}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors",
                          checked
                            ? "border-teal-500/40 bg-teal-500/10"
                            : "border-border bg-card/40 hover:bg-muted/40"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSource(src.id)}
                            className="shrink-0 rounded border-border"
                          />
                          <span className="truncate text-[11px] text-foreground">
                            {src.name}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-muted px-1.5 py-[1px] font-mono text-[9px] uppercase text-muted-foreground">
                          {src.kind === "article"
                            ? "UBS"
                            : src.attachedToAgent
                            ? "Attached"
                            : "KB"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Style, Tone & Duration */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStyle(opt.value)}
                    className={cn(
                      "rounded-xl border p-2.5 text-left transition-all",
                      style === opt.value
                        ? "border-violet-500/50 bg-violet-500/12"
                        : "border-border bg-card/40 hover:bg-muted/40"
                    )}
                  >
                    <p className="text-xs font-medium text-foreground">
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {opt.desc}
                    </p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Duration
                  </label>
                  <div className="flex rounded-lg border border-border bg-background p-0.5">
                    {[1, 2, 3].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMinutes(m)}
                        className={cn(
                          "flex-1 rounded-md py-1 text-[11px] font-medium transition-colors",
                          durationMinutes === m
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {m} min
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Speaking Tone
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="h-[30px] w-full rounded-lg border border-border bg-background px-2 text-[11px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {TONE_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Host Voices Configuration */}
            <div className="space-y-2.5 rounded-xl border border-border bg-card/50 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Mic className="h-3.5 w-3.5 text-teal-400" />
                <span>Podcast Hosts &amp; Voices</span>
              </div>

              {/* Host 1 */}
              <div className="grid grid-cols-[1fr_1.3fr_auto] items-end gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] text-teal-400">Host 1</label>
                  <input
                    type="text"
                    value={host1Name}
                    onChange={(e) => setHost1Name(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-muted-foreground">
                    Voice
                  </label>
                  <select
                    value={host1Voice}
                    onChange={(e) => setHost1Voice(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label} · {v.tone} ({v.genderHint})
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => handlePreviewVoice(host1Voice, host1Name)}
                  disabled={previewingVoice === host1Voice || isBusy}
                  title="Preview Host 1 voice"
                >
                  {previewingVoice === host1Voice ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>

              {/* Host 2 */}
              <div className="grid grid-cols-[1fr_1.3fr_auto] items-end gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] text-violet-400">Host 2</label>
                  <input
                    type="text"
                    value={host2Name}
                    onChange={(e) => setHost2Name(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-muted-foreground">
                    Voice
                  </label>
                  <select
                    value={host2Voice}
                    onChange={(e) => setHost2Voice(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label} · {v.tone} ({v.genderHint})
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => handlePreviewVoice(host2Voice, host2Name)}
                  disabled={previewingVoice === host2Voice || isBusy}
                  title="Preview Host 2 voice"
                >
                  {previewingVoice === host2Voice ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>

              {/* Models */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="space-y-1">
                  <label className="text-[10px] text-muted-foreground">
                    Script Model
                  </label>
                  <select
                    value={scriptModel}
                    onChange={(e) => setScriptModel(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-[11px] text-foreground"
                  >
                    {scriptModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-muted-foreground">
                    Speech Model
                  </label>
                  <select
                    value={ttsModel}
                    onChange={(e) => setTtsModel(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-[11px] text-foreground"
                  >
                    {ttsModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                onClick={handleOneClickGenerate}
                disabled={isBusy}
                className="h-10 w-full gap-2 rounded-xl bg-gradient-to-r from-teal-500 to-violet-600 text-white hover:opacity-95"
              >
                {generatingStep === "script" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Writing dialogue script…</span>
                  </>
                ) : generatingStep === "audio" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Synthesizing voices…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Generate {durationMinutes}-Min Podcast</span>
                  </>
                )}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleGenerateScriptOnly}
                  disabled={isBusy}
                  className="gap-1.5 rounded-xl"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>Script Only</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSynthesizeAudio()}
                  disabled={isBusy || !draftScript.trim()}
                  className="gap-1.5 rounded-xl"
                >
                  <FileAudio className="h-3.5 w-3.5" />
                  <span>Synthesize Audio</span>
                </Button>
              </div>
            </div>
          </div>

          {/* RIGHT: Player, Script Editor & Episode Library */}
          <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6">
            {/* Active Audio Player Card */}
            <div className="rounded-2xl border border-border bg-gradient-to-br from-teal-500/8 via-card to-violet-500/10 p-5 shadow-lg">
              {activeEpisode ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-teal-500/35 bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-400">
                          {activeEpisode.host1Name} ({activeEpisode.host1Voice})
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          &amp;
                        </span>
                        <span className="rounded-full border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-300">
                          {activeEpisode.host2Name} ({activeEpisode.host2Voice})
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-foreground sm:text-lg">
                        {activeEpisode.title}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        Sources:{" "}
                        {activeEpisode.sourceNames.join(", ") || "Knowledge Base"}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <select
                        value={playbackRate}
                        onChange={(e) =>
                          setPlaybackRate(Number(e.target.value))
                        }
                        aria-label="Playback speed"
                        className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-[11px] text-foreground"
                      >
                        <option value={0.8}>0.8x</option>
                        <option value={1}>1.0x</option>
                        <option value={1.25}>1.25x</option>
                        <option value={1.5}>1.5x</option>
                      </select>
                      <a
                        href={getPodcastAudioUrl(activeEpisode.id)}
                        download={`${activeEpisode.title
                          .replace(/[^a-z0-9]+/gi, "-")
                          .toLowerCase()}.wav`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>WAV</span>
                      </a>
                    </div>
                  </div>

                  {/* Animated equalizer bars while playing */}
                  <div className="flex h-10 items-center justify-center gap-1 rounded-xl border border-border/60 bg-background/50 px-4">
                    {Array.from({ length: 32 }).map((_, i) => {
                      const height = isPlaying
                        ? 18 + Math.round(Math.abs(Math.sin(i * 0.7 + currentTime * 6)) * 75)
                        : 14 + Math.round(Math.sin(i * 0.5) * 10);
                      return (
                        <div
                          key={i}
                          className="w-1 rounded-full bg-gradient-to-t from-teal-400 to-violet-500 transition-all duration-150"
                          style={{
                            height: `${height}%`,
                            opacity: isPlaying ? 0.95 : 0.35,
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Transport controls */}
                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      size="icon"
                      onClick={handleTogglePlay}
                      className="h-10 w-10 shrink-0 rounded-full bg-teal-500 text-slate-950 hover:bg-teal-400"
                    >
                      {isPlaying ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px]" />
                      )}
                    </Button>
                    <span className="w-11 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatDuration(currentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={
                        audioDuration ||
                        activeEpisode.estimatedDurationSecs ||
                        120
                      }
                      step={0.1}
                      value={currentTime}
                      onChange={handleSeek}
                      className="h-1.5 min-w-0 flex-1 cursor-pointer accent-teal-400"
                    />
                    <span className="w-11 shrink-0 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatDuration(
                        audioDuration || activeEpisode.estimatedDurationSecs
                      )}
                    </span>
                  </div>

                  <audio
                    ref={audioRef}
                    key={activeEpisode.id}
                    src={getPodcastAudioUrl(activeEpisode.id)}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    onTimeUpdate={(e) =>
                      setCurrentTime(e.currentTarget.currentTime)
                    }
                    onLoadedMetadata={(e) =>
                      setAudioDuration(e.currentTarget.duration || 0)
                    }
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/10 text-violet-400">
                    <Headphones className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    Your AI Podcast Player
                  </p>
                  <p className="max-w-md text-xs text-muted-foreground">
                    Choose a topic, select your Knowledge Base sources, pick two
                    two voices, and click{" "}
                    <strong>Generate 2-Min Podcast</strong>.
                  </p>
                </div>
              )}
            </div>

            {/* Editable Script / Active Episode Transcript */}
            <div className="space-y-2.5 rounded-2xl border border-border bg-background/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {draftScript
                    ? "Editable Draft Script"
                    : activeEpisode
                    ? "Episode Dialogue Transcript"
                    : "Dialogue Script"}
                </h3>
                {activeEpisode && draftScript && (
                  <button
                    type="button"
                    onClick={() => setDraftScript("")}
                    className="text-[11px] text-teal-400 hover:underline"
                  >
                    View active episode transcript
                  </button>
                )}
              </div>

              {draftScript ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Episode title"
                    className="h-9 w-full rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground"
                  />
                  <textarea
                    rows={10}
                    value={draftScript}
                    onChange={(e) => setDraftScript(e.target.value)}
                    className="custom-scrollbar w-full rounded-xl border border-border bg-card p-3 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              ) : activeEpisode && activeEpisode.lines.length > 0 ? (
                <div className="custom-scrollbar max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {activeEpisode.lines.map((line, idx) => {
                    const isHost1 =
                      line.speaker.toLowerCase() ===
                      activeEpisode.host1Name.toLowerCase();
                    return (
                      <div
                        key={idx}
                        className={cn(
                          "rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed",
                          isHost1
                            ? "border-teal-500/25 bg-teal-500/8"
                            : "border-violet-500/25 bg-violet-500/8"
                        )}
                      >
                        <p
                          className={cn(
                            "mb-0.5 text-[10px] font-semibold uppercase tracking-wide",
                            isHost1 ? "text-teal-400" : "text-violet-300"
                          )}
                        >
                          {line.speaker}{" "}
                          <span className="font-mono font-normal opacity-65">
                            (
                            {isHost1
                              ? activeEpisode.host1Voice
                              : activeEpisode.host2Voice}
                            )
                          </span>
                        </p>
                        <p className="text-foreground/90">{line.text}</p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Generated dialogue will appear here — you can edit every line
                  before synthesizing speech.
                </p>
              )}
            </div>

            {/* Saved Episodes Library */}
            {episodes.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Saved Episodes ({episodes.length})
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {episodes.map((ep) => {
                    const selected = activeEpisode?.id === ep.id;
                    return (
                      <div
                        key={ep.id}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border p-3 transition-all",
                          selected
                            ? "border-teal-500/50 bg-teal-500/10"
                            : "border-border bg-background/40 hover:bg-muted/40"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveEpisode(ep);
                            setDraftScript("");
                            setCurrentTime(0);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-foreground">
                            {ep.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-2.5 w-2.5" />
                              {formatDuration(ep.estimatedDurationSecs)}
                            </span>
                            <span>
                              {ep.host1Voice} &amp; {ep.host2Voice}
                            </span>
                          </div>
                        </button>
                        {confirmDeleteId === ep.id ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteEpisode(ep.id)}
                              className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] text-red-300"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setConfirmDeleteId(ep.id)}
                            className="shrink-0 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
