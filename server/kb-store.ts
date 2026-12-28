import fs from "fs";
import path from "path";
import crypto from "crypto";
import https from "https";
import { logFlow } from "./logger";

export const UBS_SOURCE_URLS = [
  {
    id: "ubs_daily",
    label: "UBS CIO House View Daily",
    url: "https://www.ubs.com/global/en/wealthmanagement/insights/chief-investment-office/house-view/daily.html",
  },
  {
    id: "ubs_insights",
    label: "UBS Wealth Management Insights",
    url: "https://www.ubs.com/global/en/wealthmanagement/insights.html",
  },
] as const;

export type KbArticleSource = "ubs_daily" | "ubs_insights" | "manual_url" | "manual_text";

export interface KbArticleRecord {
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

interface KbArticleDatabase {
  version: 1;
  articles: KbArticleRecord[];
  lastSyncResults: UbsSourceSyncStatus[];
}

const DB_DIR = path.resolve(process.cwd(), "data");
const DB_PATH = path.join(DB_DIR, "kb-articles.json");

function readStore(): KbArticleDatabase {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return { version: 1, articles: [], lastSyncResults: [] };
    }
    const raw = fs.readFileSync(DB_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<KbArticleDatabase>;
    return {
      version: 1,
      articles: Array.isArray(parsed.articles) ? parsed.articles : [],
      lastSyncResults: Array.isArray(parsed.lastSyncResults)
        ? parsed.lastSyncResults
        : [],
    };
  } catch {
    return { version: 1, articles: [], lastSyncResults: [] };
  }
}

function writeStore(db: KbArticleDatabase): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(db, null, 2);
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf8");
  try {
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    fs.writeFileSync(DB_PATH, serialized, "utf8");
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

function generateArticleId(): string {
  if (typeof crypto.randomUUID === "function") {
    return `art_${crypto.randomUUID()}`;
  }
  return `art_${Date.now()}_${crypto.randomBytes(5).toString("hex")}`;
}

export function normalizeCanonicalUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const u = new URL(rawUrl.trim());
    u.hash = "";
    // Strip common tracking query params
    for (const key of Array.from(u.searchParams.keys())) {
      if (/^(utm_|icid|cid|gclid|fbclid)/i.test(key)) {
        u.searchParams.delete(key);
      }
    }
    const pathname = u.pathname.replace(/\/+$/, "") || "/";
    return `${u.protocol}//${u.hostname.toLowerCase()}${pathname}${u.search}`.toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeContentHash(text: string): string {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function fetchUrlText(
  targetUrl: string,
  redirectsLeft = 3
): Promise<{ statusCode: number; body: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      targetUrl,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      (res) => {
        const statusCode = res.statusCode ?? 500;
        if (
          statusCode >= 300 &&
          statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          res.resume();
          fetchUrlText(nextUrl, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode,
            body: Buffer.concat(chunks).toString("utf8"),
            contentType:
              typeof res.headers["content-type"] === "string"
                ? res.headers["content-type"]
                : "text/html",
          });
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error("Request timed out after 15 seconds"));
    });
  });
}

function extractArticlesFromHtml(
  html: string,
  baseUrl: string,
  source: "ubs_daily" | "ubs_insights",
  sourceLabel: string
): Array<{ title: string; url: string; summary: string; content: string }> {
  const seen = new Set<string>();
  const results: Array<{ title: string; url: string; summary: string; content: string }> = [];

  // Extract structured article links within UBS wealthmanagement/insights
  const anchorRegex =
    /<a\s+[^>]*href="([^"]*\/wealthmanagement\/insights[^"]*\.html[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null && results.length < 40) {
    const rawHref = match[1];
    const innerText = stripHtmlTags(match[2]);
    if (innerText.length < 18 || innerText.length > 220) continue;
    try {
      const fullUrl = new URL(rawHref, baseUrl).toString();
      const canonical = normalizeCanonicalUrl(fullUrl);
      if (!canonical || seen.has(canonical)) continue;
      seen.add(canonical);
      results.push({
        title: innerText,
        url: fullUrl,
        summary: `Linked from ${sourceLabel}`,
        content: `${innerText}\n\nSource: ${fullUrl}\nFetched from: ${sourceLabel}`,
      });
    } catch {
      // Skip malformed URLs
    }
  }

  // Fallback: capture the page itself if it has readable body text
  if (results.length === 0) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : sourceLabel;
    const bodyText = stripHtmlTags(html);
    if (bodyText.length > 150) {
      results.push({
        title,
        url: baseUrl,
        summary: bodyText.slice(0, 220),
        content: bodyText.slice(0, 18000),
      });
    }
  }

  return results;
}

export function listKbArticles(): {
  articles: KbArticleRecord[];
  lastSyncResults: UbsSourceSyncStatus[];
  sources: typeof UBS_SOURCE_URLS;
} {
  const db = readStore();
  return {
    articles: db.articles.sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt)),
    lastSyncResults: db.lastSyncResults,
    sources: UBS_SOURCE_URLS,
  };
}

export function addKbArticle(input: {
  title: string;
  url?: string | null;
  content: string;
  summary?: string;
  source?: KbArticleSource;
  sourceLabel?: string;
  publishedAt?: string;
}): { article: KbArticleRecord; duplicate: boolean } {
  const db = readStore();
  const title = input.title.trim();
  const content = input.content.trim();
  const canonicalUrl = normalizeCanonicalUrl(input.url);
  const titleKey = normalizeTitleKey(title);
  const canonicalKey = canonicalUrl || `title:${titleKey}`;
  const contentHash = computeContentHash(`${title}\n${content}`);

  const existing = db.articles.find(
    (a) =>
      (canonicalUrl && normalizeCanonicalUrl(a.url) === canonicalUrl) ||
      a.canonicalKey === canonicalKey ||
      a.contentHash === contentHash ||
      (titleKey.length > 8 && normalizeTitleKey(a.title) === titleKey)
  );

  if (existing) {
    logFlow("warn", "KB", "article.duplicate_skipped", {
      title,
      existingId: existing.id,
      canonicalKey,
    });
    return { article: existing, duplicate: true };
  }

  const now = new Date().toISOString();
  const cleanSummary =
    input.summary?.trim() ||
    content.replace(/\s+/g, " ").trim().slice(0, 240);

  const source: KbArticleSource = input.source ?? (canonicalUrl ? "manual_url" : "manual_text");
  const sourceLabel =
    input.sourceLabel?.trim() ||
    (source === "ubs_daily"
      ? "UBS CIO House View Daily"
      : source === "ubs_insights"
      ? "UBS Wealth Management Insights"
      : source === "manual_url"
      ? "Imported Article URL"
      : "Manual Article");

  const record: KbArticleRecord = {
    id: generateArticleId(),
    title,
    url: input.url?.trim() || null,
    canonicalKey,
    contentHash,
    source,
    sourceLabel,
    summary: cleanSummary,
    content,
    publishedAt: input.publishedAt?.trim() || undefined,
    fetchedAt: now,
    elevenLabsDocId: null,
    elevenLabsDocType: null,
    ragStatus: null,
    attachedToAgent: false,
  };

  db.articles.unshift(record);
  writeStore(db);
  logFlow("info", "KB", "article.added", {
    id: record.id,
    source: record.source,
    title: record.title,
    contentChars: record.content.length,
  });
  return { article: record, duplicate: false };
}

export function updateKbArticleLink(
  id: string,
  patch: Partial<
    Pick<
      KbArticleRecord,
      "elevenLabsDocId" | "elevenLabsDocType" | "ragStatus" | "attachedToAgent"
    >
  >
): KbArticleRecord | null {
  const db = readStore();
  const idx = db.articles.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  db.articles[idx] = { ...db.articles[idx], ...patch };
  writeStore(db);
  return db.articles[idx];
}

export function getKbArticle(id: string): KbArticleRecord | null {
  const db = readStore();
  return db.articles.find((a) => a.id === id) ?? null;
}

export function deleteKbArticle(id: string): boolean {
  const db = readStore();
  const before = db.articles.length;
  db.articles = db.articles.filter((a) => a.id !== id);
  if (db.articles.length === before) return false;
  writeStore(db);
  return true;
}

export async function syncUbsSources(): Promise<{
  results: UbsSourceSyncStatus[];
  articles: KbArticleRecord[];
}> {
  const results: UbsSourceSyncStatus[] = [];
  const checkedAt = new Date().toISOString();

  for (const src of UBS_SOURCE_URLS) {
    const startMs = Date.now();
    logFlow("info", "KB", "ubs_sync.fetch_start", { source: src.id, url: src.url });
    try {
      const res = await fetchUrlText(src.url);
      if (res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 429) {
        logFlow(
          "warn",
          "KB",
          "ubs_sync.blocked",
          { source: src.id, httpStatus: res.statusCode },
          { durationMs: Date.now() - startMs, message: "Source blocked automated fetch" }
        );
        results.push({
          id: src.id,
          label: src.label,
          url: src.url,
          status: "blocked",
          httpStatus: res.statusCode,
          message: `UBS returned HTTP ${res.statusCode} (Access Denied / bot protection). Open the page in your browser and paste article text or upload saved PDFs below.`,
          foundCount: 0,
          addedCount: 0,
          duplicateCount: 0,
          checkedAt,
        });
        continue;
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        results.push({
          id: src.id,
          label: src.label,
          url: src.url,
          status: "error",
          httpStatus: res.statusCode,
          message: `Unexpected HTTP ${res.statusCode} from UBS.`,
          foundCount: 0,
          addedCount: 0,
          duplicateCount: 0,
          checkedAt,
        });
        continue;
      }

      const extracted = extractArticlesFromHtml(
        res.body,
        src.url,
        src.id,
        src.label
      );
      let addedCount = 0;
      let duplicateCount = 0;
      for (const item of extracted) {
        const outcome = addKbArticle({
          title: item.title,
          url: item.url,
          summary: item.summary,
          content: item.content,
          source: src.id,
          sourceLabel: src.label,
        });
        if (outcome.duplicate) duplicateCount += 1;
        else addedCount += 1;
      }

      logFlow(
        "info",
        "KB",
        "ubs_sync.source_done",
        {
          source: src.id,
          httpStatus: res.statusCode,
          found: extracted.length,
          added: addedCount,
          duplicates: duplicateCount,
        },
        { durationMs: Date.now() - startMs }
      );
      results.push({
        id: src.id,
        label: src.label,
        url: src.url,
        status: "ok",
        httpStatus: res.statusCode,
        message: `Fetched ${extracted.length} items (${addedCount} new, ${duplicateCount} duplicates skipped).`,
        foundCount: extracted.length,
        addedCount,
        duplicateCount,
        checkedAt,
      });
    } catch (err) {
      logFlow(
        "error",
        "KB",
        "ubs_sync.error",
        { source: src.id },
        {
          durationMs: Date.now() - startMs,
          message: err instanceof Error ? err.message : "Failed to reach UBS.",
        }
      );
      results.push({
        id: src.id,
        label: src.label,
        url: src.url,
        status: "error",
        message: err instanceof Error ? err.message : "Failed to reach UBS.",
        foundCount: 0,
        addedCount: 0,
        duplicateCount: 0,
        checkedAt,
      });
    }
  }

  const db = readStore();
  db.lastSyncResults = results;
  writeStore(db);

  return {
    results,
    articles: db.articles.sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt)),
  };
}
