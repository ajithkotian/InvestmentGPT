import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  Database,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { cn, formatRelativeTime } from "@/lib/utils";
import type {
  ElevenLabsKbDocument,
  ElevenLabsKbOverview,
  KbArticle,
  KbArticleSource,
  KbSourceDef,
  UbsSourceSyncStatus,
} from "@/types/voice";
import {
  addLocalKbArticle,
  computeRagIndex,
  deleteElevenLabsKbDoc,
  deleteLocalKbArticle,
  enforceStrictGroundingOnAgent,
  fetchElevenLabsKbOverview,
  fetchLocalKbArticles,
  submitArticleToElevenLabs,
  submitUrlToElevenLabs,
  toggleAgentDocumentAttachment,
  triggerUbsSync,
  uploadLocalDocToElevenLabs,
} from "@/lib/kb-api";
import { Button } from "@/components/ui/button";
import { logClientFlow } from "@/lib/logger";

interface KnowledgeBasePageProps {
  open: boolean;
  onClose: () => void;
  agentId: string;
  agentName: string;
  sessionApiKey?: string;
  hasApiAccess: boolean;
}

type KbTab = "insights" | "upload" | "elevenlabs";

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isLikelyNonUbsDoc(name: string): boolean {
  return /\b(ocbc|blackrock|bii|jpmorgan|goldman|morgan stanley|citibank|hsbc)\b/i.test(
    name
  );
}

export function KnowledgeBasePage({
  open,
  onClose,
  agentId,
  agentName,
  sessionApiKey,
  hasApiAccess,
}: KnowledgeBasePageProps) {
  const [tab, setTab] = useState<KbTab>("insights");

  // Local deduplicated articles & UBS sources state
  const [sources, setSources] = useState<KbSourceDef[]>([]);
  const [syncResults, setSyncResults] = useState<UbsSourceSyncStatus[]>([]);
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [syncingUbs, setSyncingUbs] = useState(false);
  const [submittingArticleId, setSubmittingArticleId] = useState<string | null>(
    null
  );
  const [previewArticle, setPreviewArticle] = useState<KbArticle | null>(null);

  // Manual article paste form
  const [articleTitle, setArticleTitle] = useState("");
  const [articleUrl, setArticleUrl] = useState("");
  const [articleDate, setArticleDate] = useState("");
  const [articleSource, setArticleSource] =
    useState<KbArticleSource>("ubs_daily");
  const [articleBody, setArticleBody] = useState("");
  const [savingArticle, setSavingArticle] = useState(false);
  const [autoSyncAfterAdd, setAutoSyncAfterAdd] = useState(true);

  // Direct URL submit form
  const [directUrl, setDirectUrl] = useState("");
  const [directUrlName, setDirectUrlName] = useState("");
  const [submittingUrl, setSubmittingUrl] = useState(false);

  // Local document upload state
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [autoAttachUpload, setAutoAttachUpload] = useState(true);
  const [uploadingFile, setUploadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ElevenLabs Knowledge Base state
  const [overview, setOverview] = useState<ElevenLabsKbOverview | null>(null);
  const [loadingEl, setLoadingEl] = useState(false);
  const [togglingDocId, setTogglingDocId] = useState<string | null>(null);
  const [indexingDocId, setIndexingDocId] = useState<string | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(
    null
  );
  const [enforcingGrounding, setEnforcingGrounding] = useState(false);

  // Feedback notices
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadLocal = useCallback(async () => {
    try {
      const data = await fetchLocalKbArticles();
      setArticles(data.articles);
      setSyncResults(data.lastSyncResults);
      setSources(data.sources);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load local articles."
      );
    }
  }, []);

  const loadElevenLabs = useCallback(async () => {
    if (!hasApiAccess || !agentId.trim()) return;
    setLoadingEl(true);
    try {
      const data = await fetchElevenLabsKbOverview(agentId.trim(), sessionApiKey);
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load Knowledge Base."
      );
    } finally {
      setLoadingEl(false);
    }
  }, [agentId, hasApiAccess, sessionApiKey]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    void loadLocal();
    if (hasApiAccess) void loadElevenLabs();
  }, [open, hasApiAccess, loadLocal, loadElevenLabs]);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const handleSyncUbs = async () => {
    setSyncingUbs(true);
    setError(null);
    setNotice(null);
    logClientFlow("info", "KB", "ubs_sync.clicked");
    try {
      const res = await triggerUbsSync();
      setSyncResults(res.results);
      setArticles(res.articles);
      const okCount = res.results.filter((r) => r.status === "ok").length;
      const blockedCount = res.results.filter(
        (r) => r.status === "blocked"
      ).length;
      if (okCount > 0 && blockedCount === 0) {
        const added = res.results.reduce((s, r) => s + r.addedCount, 0);
        const dupes = res.results.reduce((s, r) => s + r.duplicateCount, 0);
        flashNotice(
          `Synced ${okCount} UBS feeds (${added} new articles, ${dupes} duplicates skipped).`
        );
      } else if (blockedCount > 0) {
        setError(
          `UBS blocked automated HTTP requests (HTTP 403 Access Denied). You can open the links below in your browser and paste article text or upload saved PDFs — deduplication runs automatically.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to sync UBS sources."
      );
    } finally {
      setSyncingUbs(false);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!articleTitle.trim() || !articleBody.trim()) return;
    setSavingArticle(true);
    setError(null);
    setNotice(null);
    try {
      const result = await addLocalKbArticle({
        title: articleTitle.trim(),
        url: articleUrl.trim() || undefined,
        publishedAt: articleDate.trim() || undefined,
        source: articleSource,
        content: articleBody.trim(),
      });

      if (result.duplicate) {
        flashNotice(
          `Duplicate skipped — "${result.article.title}" is already in your article library.`
        );
      } else {
        setArticleTitle("");
        setArticleUrl("");
        setArticleDate("");
        setArticleBody("");
        await loadLocal();

        if (autoSyncAfterAdd && hasApiAccess && agentId.trim()) {
          setSubmittingArticleId(result.article.id);
          const synced = await submitArticleToElevenLabs(result.article.id, {
            agentId: agentId.trim(),
            sessionApiKey,
            mode: "text",
            attachToAgent: true,
          });
          setSubmittingArticleId(null);
          await Promise.all([loadLocal(), loadElevenLabs()]);
          flashNotice(
            `Saved "${result.article.title}", submitted to Knowledge Base (${synced.documentId}), triggered RAG indexing, and attached to ${agentName}.`
          );
        } else {
          flashNotice(
            `Saved "${result.article.title}" to your deduplicated article library.`
          );
        }
      }
    } catch (err) {
      setSubmittingArticleId(null);
      setError(
        err instanceof Error ? err.message : "Failed to save article."
      );
    } finally {
      setSavingArticle(false);
    }
  };

  const handleSubmitArticle = async (
    article: KbArticle,
    mode: "text" | "url" = "text"
  ) => {
    if (!hasApiAccess || !agentId.trim()) {
      setError(
        "Configure your Workspace API key and Agent ID in Workspace settings first."
      );
      return;
    }
    setSubmittingArticleId(article.id);
    setError(null);
    setNotice(null);
    try {
      const res = await submitArticleToElevenLabs(article.id, {
        agentId: agentId.trim(),
        sessionApiKey,
        mode,
        attachToAgent: true,
      });
      await Promise.all([loadLocal(), loadElevenLabs()]);
      flashNotice(
        `Submitted "${article.title}" to Knowledge Base (${res.documentId}) · RAG: ${
          res.ragIndex?.status ?? "queued"
        } · Attached to ${agentName}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to submit article to Knowledge Base."
      );
    } finally {
      setSubmittingArticleId(null);
    }
  };

  const handleDeleteArticle = async (id: string) => {
    try {
      await deleteLocalKbArticle(id);
      if (previewArticle?.id === id) setPreviewArticle(null);
      await loadLocal();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to remove article."
      );
    }
  };

  const handleSubmitDirectUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUrl.trim()) return;
    setSubmittingUrl(true);
    setError(null);
    setNotice(null);
    try {
      const res = await submitUrlToElevenLabs({
        url: directUrl.trim(),
        name: directUrlName.trim() || undefined,
        agentId: agentId.trim(),
        sessionApiKey,
        attachToAgent: true,
      });
      setDirectUrl("");
      setDirectUrlName("");
      await Promise.all([loadLocal(), loadElevenLabs()]);
      flashNotice(
        `Submitted URL "${res.name}" to Knowledge Base (${res.documentId}) · RAG: ${
          res.ragIndex?.status ?? "queued"
        }.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to submit URL to Knowledge Base."
      );
    } finally {
      setSubmittingUrl(false);
    }
  };

  const handleUploadFile = async () => {
    if (!selectedFile) return;
    if (!hasApiAccess || !agentId.trim()) {
      setError(
        "Configure your Workspace API key and Agent ID in Workspace settings first."
      );
      return;
    }
    if (selectedFile.size > 25 * 1024 * 1024) {
      setError("File exceeds 25 MB limit.");
      return;
    }
    setUploadingFile(true);
    setError(null);
    setNotice(null);
    logClientFlow("info", "KB", "file_upload.start", {
      fileName: selectedFile.name,
      sizeBytes: selectedFile.size,
      autoAttach: autoAttachUpload,
    });
    try {
      const res = await uploadLocalDocToElevenLabs(selectedFile, {
        name: uploadName.trim() || selectedFile.name,
        agentId: agentId.trim(),
        sessionApiKey,
        attachToAgent: autoAttachUpload,
      });
      setSelectedFile(null);
      setUploadName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadElevenLabs();
      flashNotice(
        `Uploaded "${res.name}" to Knowledge Base (${res.documentId}) · RAG: ${
          res.ragIndex?.status ?? "queued"
        }${res.attached ? ` · Attached to ${agentName}` : ""}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload document."
      );
    } finally {
      setUploadingFile(false);
    }
  };

  const handleToggleAttach = async (doc: ElevenLabsKbDocument) => {
    if (!agentId.trim()) return;
    setTogglingDocId(doc.id);
    setError(null);
    setNotice(null);
    try {
      await toggleAgentDocumentAttachment({
        agentId: agentId.trim(),
        docId: doc.id,
        docName: doc.name,
        docType: doc.type,
        attach: !doc.attachedToAgent,
        sessionApiKey,
      });
      await loadElevenLabs();
      flashNotice(
        !doc.attachedToAgent
          ? `Attached "${doc.name}" to ${agentName} (RAG config preserved).`
          : `Detached "${doc.name}" from ${agentName} (RAG config preserved).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update attachment."
      );
    } finally {
      setTogglingDocId(null);
    }
  };

  const handleComputeIndex = async (doc: ElevenLabsKbDocument) => {
    setIndexingDocId(doc.id);
    setError(null);
    setNotice(null);
    try {
      const res = await computeRagIndex(doc.id, {
        agentId: agentId.trim(),
        sessionApiKey,
      });
      flashNotice(
        `RAG index for "${doc.name}": ${res.status ?? "requested"} (${
          res.model ?? "e5_mistral_7b_instruct"
        }).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to compute RAG index."
      );
    } finally {
      setIndexingDocId(null);
    }
  };

  const handleDeleteElDoc = async (doc: ElevenLabsKbDocument) => {
    try {
      await deleteElevenLabsKbDoc(doc.id, {
        agentId: agentId.trim(),
        sessionApiKey,
      });
      setConfirmDeleteDocId(null);
      await loadElevenLabs();
      flashNotice(`Deleted "${doc.name}" from Knowledge Base.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete document."
      );
    }
  };

  const handleEnforceGrounding = async () => {
    if (!agentId.trim()) return;
    setEnforcingGrounding(true);
    setError(null);
    setNotice(null);
    logClientFlow("info", "RAG", "strict_grounding.clicked", { agentId: agentId.trim() });
    try {
      await enforceStrictGroundingOnAgent(agentId.trim(), sessionApiKey);
      await loadElevenLabs();
      flashNotice(
        `Applied strict KB-only guardrails to ${agentName}. Answers are now restricted to attached articles and uploaded documents (RAG settings unchanged).`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to update agent guardrails."
      );
    } finally {
      setEnforcingGrounding(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setSelectedFile(file);
      if (!uploadName) setUploadName(file.name);
    }
  };

  const attachedDocs =
    overview?.documents.filter((d) => d.attachedToAgent) ?? [];
  const syncedArticleCount = articles.filter((a) => a.elevenLabsDocId).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-0 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-6xl flex-col overflow-hidden border border-border bg-card shadow-2xl animate-fade-in-up sm:h-[92vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-teal-500/35 bg-teal-500/12 text-teal-400">
              <BookOpen className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground sm:text-base">
                  Knowledge Base &amp; UBS Insights
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  <Database className="h-2.5 w-2.5" />
                  {articles.length} articles · {attachedDocs.length} attached
                </span>
                {overview?.strictGroundingEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                    <ShieldCheck className="h-2.5 w-2.5" />
                    Strict KB-Only
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Curate deduplicated UBS insights &amp; local documents for{" "}
                <strong className="text-foreground">{agentName}</strong> with
                RAG preserved
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Navigation Tabs */}
            <div className="flex items-center rounded-xl border border-border bg-muted/50 p-0.5">
              {(
                [
                  { id: "insights", label: "UBS Insights", icon: Globe },
                  { id: "upload", label: "Upload Docs", icon: CloudUpload },
                  { id: "elevenlabs", label: "Knowledge Base", icon: Database },
                ] as { id: KbTab; label: string; icon: typeof Globe }[]
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all",
                      active
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close knowledge base"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Status / Alert Banner */}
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

        {/* RAG Preservation Strip */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/40 px-5 py-2 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">RAG config:</span>
            {overview?.rag ? (
              <>
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                  enabled: {String(overview.rag.enabled)}
                </span>
                <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px]">
                  {overview.rag.embedding_model ?? "e5_mistral_7b_instruct"}
                </span>
                <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px]">
                  max_dist: {overview.rag.max_vector_distance ?? 0.6}
                </span>
                <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px]">
                  chunks: {overview.rag.max_retrieved_rag_chunks_count ?? 20}
                </span>
              </>
            ) : (
              <span className="text-[11px]">
                {hasApiAccess
                  ? "Preserved automatically on every Knowledge Base update"
                  : "Add your workspace API key in Workspace settings to sync Knowledge Base"}
              </span>
            )}
          </div>

          {hasApiAccess && agentId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleEnforceGrounding}
              disabled={enforcingGrounding}
              className="h-7 gap-1.5 rounded-lg border-teal-500/40 bg-teal-500/10 text-[11px] text-teal-300 hover:bg-teal-500/20"
            >
              {enforcingGrounding ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ShieldCheck className="h-3 w-3" />
              )}
              <span>
                {overview?.strictGroundingEnabled
                  ? "Re-apply Strict KB-Only Rules"
                  : "Enforce Strict KB-Only Answers"}
              </span>
            </Button>
          )}
        </div>

        {/* Tab Body */}
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {/* TAB 1: UBS Insights Feed & Deduplicated Article Library */}
          {tab === "insights" && (
            <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
              {/* Left: Sources & Deduplicated Articles */}
              <div className="space-y-5">
                {/* Configured UBS Source Cards */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Configured UBS Sources
                    </h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncUbs}
                      disabled={syncingUbs}
                      className="h-8 gap-1.5 rounded-lg"
                    >
                      {syncingUbs ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>Fetch &amp; Deduplicate</span>
                    </Button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {sources.map((src) => {
                      const syncInfo = syncResults.find((r) => r.id === src.id);
                      return (
                        <div
                          key={src.id}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-background/50 p-3.5"
                        >
                          <div className="space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-foreground">
                                {src.label}
                              </p>
                              {syncInfo && (
                                <span
                                  className={cn(
                                    "shrink-0 rounded-full px-1.5 py-[1px] text-[9px] font-medium uppercase",
                                    syncInfo.status === "ok"
                                      ? "bg-emerald-500/15 text-emerald-400"
                                      : syncInfo.status === "blocked"
                                      ? "bg-amber-500/15 text-amber-400"
                                      : "bg-red-500/15 text-red-400"
                                  )}
                                >
                                  {syncInfo.status === "blocked"
                                    ? `HTTP ${syncInfo.httpStatus ?? 403}`
                                    : syncInfo.status}
                                </span>
                              )}
                            </div>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 break-all text-[10px] text-teal-400 hover:underline"
                            >
                              <span className="line-clamp-1">{src.url}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                          </div>
                          {syncInfo && (
                            <p className="text-[10px] leading-relaxed text-muted-foreground">
                              {syncInfo.message}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Deduplicated Article Library */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Deduplicated Articles ({articles.length}) ·{" "}
                      {syncedArticleCount} Synced
                    </h3>
                  </div>

                  {articles.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-background/30 px-6 py-12 text-center">
                      <BookOpen className="h-6 w-6 text-muted-foreground/60" />
                      <p className="text-xs font-medium text-foreground">
                        No articles captured yet
                      </p>
                      <p className="max-w-md text-[11px] leading-relaxed text-muted-foreground">
                        Click <strong>Fetch &amp; Deduplicate</strong> above, or
                        if UBS blocks automated fetching (HTTP 403), open the
                        UBS links in your browser and paste article content in
                        the panel on the right. Duplicates are removed
                        automatically by URL, title, and content hash.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {articles.map((art) => (
                        <div
                          key={art.id}
                          className="rounded-xl border border-border bg-background/50 p-4 transition-colors hover:border-foreground/20"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-md border border-border bg-muted/60 px-1.5 py-[1px] text-[9px] font-medium uppercase text-muted-foreground">
                                  {art.sourceLabel}
                                </span>
                                {art.publishedAt && (
                                  <span className="font-mono text-[10px] text-muted-foreground">
                                    {art.publishedAt}
                                  </span>
                                )}
                                {art.elevenLabsDocId && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-[1px] text-[10px] font-medium text-emerald-400">
                                    <CheckCircle2 className="h-2.5 w-2.5" />
                                    In Knowledge Base
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setPreviewArticle(art)}
                                className="block text-left text-sm font-semibold text-foreground hover:text-teal-400"
                              >
                                {art.title}
                              </button>
                              <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                {art.summary}
                              </p>
                              {art.url && (
                                <a
                                  href={art.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] text-teal-400 hover:underline"
                                >
                                  <Link2 className="h-2.5 w-2.5" />
                                  Open original source
                                </a>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  art.elevenLabsDocId ? "outline" : "default"
                                }
                                onClick={() => handleSubmitArticle(art, "text")}
                                disabled={
                                  !hasApiAccess ||
                                  submittingArticleId === art.id
                                }
                                className="h-8 gap-1.5 rounded-lg text-[11px]"
                              >
                                {submittingArticleId === art.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3 w-3" />
                                )}
                                <span>
                                  {art.elevenLabsDocId
                                    ? "Re-submit"
                                    : "Send to KB"}
                                </span>
                              </Button>
                              <button
                                type="button"
                                onClick={() => handleDeleteArticle(art.id)}
                                className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Add UBS Article (Paste or Direct URL) */}
              <div className="space-y-4">
                <form
                  onSubmit={handleSaveArticle}
                  className="space-y-3 rounded-2xl border border-border bg-background/50 p-4"
                >
                  <div className="flex items-center gap-2">
                    <Plus className="h-4 w-4 text-teal-400" />
                    <h3 className="text-xs font-semibold text-foreground">
                      Add Article Text (Auto-Deduplicated)
                    </h3>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Paste content from UBS House View Daily or Insights (ideal
                    when UBS blocks automated HTTP scraping with 403).
                  </p>

                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={articleTitle}
                      onChange={(e) => setArticleTitle(e.target.value)}
                      placeholder="Article title (e.g. House View Daily: Sustaining resilience)"
                      required
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={articleSource}
                        onChange={(e) =>
                          setArticleSource(e.target.value as KbArticleSource)
                        }
                        className="h-9 rounded-xl border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <option value="ubs_daily">House View Daily</option>
                        <option value="ubs_insights">UBS Insights</option>
                        <option value="manual_text">Custom Article</option>
                      </select>
                      <input
                        type="text"
                        value={articleDate}
                        onChange={(e) => setArticleDate(e.target.value)}
                        placeholder="Date (optional)"
                        className="h-9 rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <input
                      type="url"
                      value={articleUrl}
                      onChange={(e) => setArticleUrl(e.target.value)}
                      placeholder="Source URL (optional, used for deduplication)"
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <textarea
                      rows={7}
                      value={articleBody}
                      onChange={(e) => setArticleBody(e.target.value)}
                      placeholder="Paste full article text here…"
                      required
                      className="custom-scrollbar w-full rounded-xl border border-border bg-card p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={autoSyncAfterAdd}
                      onChange={(e) => setAutoSyncAfterAdd(e.target.checked)}
                      className="rounded border-border"
                    />
                    Submit to Knowledge Base, index RAG &amp; attach to{" "}
                    {agentName}
                  </label>

                  <Button
                    type="submit"
                    disabled={
                      savingArticle ||
                      !articleTitle.trim() ||
                      !articleBody.trim()
                    }
                    className="w-full gap-1.5 rounded-xl"
                  >
                    {savingArticle ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {autoSyncAfterAdd && hasApiAccess
                        ? "Save & Submit to Knowledge Base"
                        : "Save to Article Library"}
                    </span>
                  </Button>
                </form>

                {/* Direct URL submit to ElevenLabs */}
                <form
                  onSubmit={handleSubmitDirectUrl}
                  className="space-y-2.5 rounded-2xl border border-border bg-background/50 p-4"
                >
                  <div className="flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-violet-400" />
                    <h3 className="text-xs font-semibold text-foreground">
                      Submit Public URL to Knowledge Base
                    </h3>
                  </div>
                  <input
                    type="url"
                    value={directUrl}
                    onChange={(e) => setDirectUrl(e.target.value)}
                    placeholder="https://..."
                    required
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <input
                    type="text"
                    value={directUrlName}
                    onChange={(e) => setDirectUrlName(e.target.value)}
                    placeholder="Display name (optional)"
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={
                      submittingUrl || !hasApiAccess || !directUrl.trim()
                    }
                    className="w-full gap-1.5 rounded-xl"
                  >
                    {submittingUrl ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Globe className="h-3.5 w-3.5" />
                    )}
                    <span>Submit URL &amp; Index RAG</span>
                  </Button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 2: Upload Local Documents */}
          {tab === "upload" && (
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="space-y-1 text-center">
                <h3 className="text-base font-semibold text-foreground">
                  Upload Local Documents
                </h3>
                <p className="text-xs text-muted-foreground">
                  Add PDFs, Word docs, Markdown, CSV, HTML, or TXT files over
                  and above the UBS insights feed. Uploaded files are indexed
                  with your agent&apos;s exact RAG embedding model and attached
                  automatically.
                </p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center transition-all",
                  dragActive
                    ? "border-teal-400 bg-teal-500/10"
                    : "border-border bg-background/40 hover:border-foreground/30 hover:bg-muted/30"
                )}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
                  <Upload className="h-5 w-5" />
                </div>
                {selectedFile ? (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      {selectedFile.name}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {formatBytes(selectedFile.size)} · Click to choose another
                      file
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      Drag &amp; drop a document, or click to browse
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Supports PDF, DOCX, TXT, MD, HTML, CSV, EPUB · Max 25 MB
                    </p>
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,.docx,.html,.htm,.csv,.epub"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setSelectedFile(file);
                      setUploadName(file.name);
                    }
                  }}
                />
              </div>

              <div className="space-y-3 rounded-2xl border border-border bg-background/50 p-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Document Name in Knowledge Base
                  </label>
                  <input
                    type="text"
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    placeholder="e.g. UBS CIO House View Weekly - Dec 2026"
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={autoAttachUpload}
                    onChange={(e) => setAutoAttachUpload(e.target.checked)}
                    className="rounded border-border"
                  />
                  Immediately attach to <strong className="text-foreground">{agentName}</strong>{" "}
                  (preserves existing RAG configuration)
                </label>

                <Button
                  type="button"
                  onClick={handleUploadFile}
                  disabled={!selectedFile || !hasApiAccess || uploadingFile}
                  className="h-10 w-full gap-2 rounded-xl"
                >
                  {uploadingFile ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Uploading &amp; Indexing RAG…</span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="h-4 w-4" />
                      <span>Upload to Knowledge Base</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* TAB 3: Live ElevenLabs Knowledge Base Documents */}
          {tab === "elevenlabs" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Workspace Knowledge Base
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Only documents toggled{" "}
                    <strong className="text-emerald-400">Attached</strong> are
                    queried by {agentName}&apos;s RAG pipeline during voice and
                    text conversations.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={loadElevenLabs}
                  disabled={loadingEl || !hasApiAccess}
                  className="gap-1.5 rounded-lg"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", loadingEl && "animate-spin")}
                  />
                  <span>Refresh</span>
                </Button>
              </div>

              {!hasApiAccess ? (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-muted-foreground">
                  Configure your Workspace API key in <strong>Workspace</strong>{" "}
                  settings (or <code className="font-mono">.env.local</code>) to
                  manage Knowledge Base documents.
                </div>
              ) : loadingEl && !overview ? (
                <div className="flex items-center justify-center gap-2 py-14 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading documents…
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(overview?.documents ?? [])
                    .filter((d) => d.type !== "folder")
                    .map((doc) => {
                      const nonUbs = isLikelyNonUbsDoc(doc.name);
                      return (
                        <div
                          key={doc.id}
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 transition-colors",
                            doc.attachedToAgent
                              ? "border-teal-500/40 bg-teal-500/5"
                              : "border-border bg-background/50"
                          )}
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <div
                              className={cn(
                                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                                doc.attachedToAgent
                                  ? "border-teal-500/35 bg-teal-500/12 text-teal-400"
                                  : "border-border bg-muted/50 text-muted-foreground"
                              )}
                            >
                              {doc.type === "url" ? (
                                <Globe className="h-4 w-4" />
                              ) : (
                                <FileText className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {doc.name}
                                </p>
                                <span className="rounded bg-muted px-1.5 py-[1px] font-mono text-[9px] uppercase text-muted-foreground">
                                  {doc.type}
                                </span>
                                {nonUbs && (
                                  <span className="rounded bg-amber-500/15 px-1.5 py-[1px] text-[10px] font-medium text-amber-400">
                                    Non-UBS source
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
                                <span>{doc.id}</span>
                                <span>·</span>
                                <span>{formatBytes(doc.sizeBytes)}</span>
                                {doc.updatedAtUnix && (
                                  <>
                                    <span>·</span>
                                    <span>
                                      {formatRelativeTime(doc.updatedAtUnix)}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleComputeIndex(doc)}
                              disabled={indexingDocId === doc.id}
                              className="h-8 gap-1 rounded-lg text-[11px]"
                              title="Trigger / verify RAG vector index"
                            >
                              {indexingDocId === doc.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              <span>Index RAG</span>
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant={
                                doc.attachedToAgent ? "default" : "outline"
                              }
                              onClick={() => handleToggleAttach(doc)}
                              disabled={togglingDocId === doc.id}
                              className="h-8 min-w-[92px] rounded-lg text-[11px]"
                            >
                              {togglingDocId === doc.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : doc.attachedToAgent ? (
                                "Attached"
                              ) : (
                                "Attach"
                              )}
                            </Button>

                            {confirmDeleteDocId === doc.id ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleDeleteElDoc(doc)}
                                  className="h-8 border-red-500/40 bg-red-500/15 text-[11px] text-red-300"
                                >
                                  Confirm
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setConfirmDeleteDocId(null)}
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
                                onClick={() => setConfirmDeleteDocId(doc.id)}
                                className="hover:text-red-400"
                                title="Delete from Knowledge Base"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Article Preview Modal */}
      {previewArticle && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setPreviewArticle(null)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="space-y-1">
                <p className="text-[10px] font-medium uppercase tracking-wider text-teal-400">
                  {previewArticle.sourceLabel}
                </p>
                <h3 className="text-base font-semibold text-foreground">
                  {previewArticle.title}
                </h3>
                {previewArticle.url && (
                  <a
                    href={previewArticle.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-teal-400 hover:underline"
                  >
                    {previewArticle.url}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setPreviewArticle(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto whitespace-pre-wrap px-5 py-4 text-xs leading-relaxed text-foreground/90">
              {previewArticle.content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
