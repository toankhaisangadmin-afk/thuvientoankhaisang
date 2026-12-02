import "dotenv/config";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  registerParityLibraryRoutes,
  type ParityLibraryStore,
} from "./src/infrastructure/cloudflare/libraryParityExpress";
import {
  AI_GUARDRAIL_SYSTEM_RULE,
  isSafeHttpOrRelativeUrl,
  isValidEmailAddress,
  sanitizeAdminReportInput,
  sanitizeAiMarkdownOutput,
  sanitizeAiStructuredValue,
  sanitizePromptText,
  sanitizeSingleLineHeaderText,
  validateAiGradeResult,
  validateAiPracticeGradeResult,
  wrapUntrustedBlock,
} from "./src/core/ai-security";
import {
  DEFAULT_FEATURE_ENTITLEMENTS,
  evaluateFeatureAccess,
  getFeatureTierFromConfig,
  normalizeFeatureEntitlementConfig,
  type FeatureEntitlementConfig,
  type FeatureKey,
} from "./src/core/feature-entitlements";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const ROOT_ADMIN_EMAIL = "toankhaisangadmin@gmail.com";
const ROOT_ADMIN_EMAILS = [
  "toankhaisangadmin@gmail.com",
  "toankhaisang@gmail.com",
] as const;

function isRootAdminEmail(email?: string | null): boolean {
  const normalized = (email || "").trim().toLowerCase();
  return (ROOT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

function isVerifiedRootAdmin(
  user?: { email?: string | null; emailVerified?: boolean | null } | null,
): boolean {
  return Boolean(user && user.emailVerified && isRootAdminEmail(user.email));
}
const FIREBASE_PROJECT_ID = process.env.GOOGLE_FIREBASE_PROJECT_ID || "gen-lang-client-0581314937";
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".mp3",
  ".wav",
  ".m4a",
  ".pdf",
]);

const rateBucketMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxPerMinute: number): boolean {
  const now = Date.now();
  const entry = rateBucketMap.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBucketMap.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMinute) return false;
  entry.count += 1;
  return true;
}

const EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32).toString("hex");
function getEmbedSigningSecret(): string {
  return process.env.EMBED_SIGNING_SECRET || EPHEMERAL_HMAC_SECRET;
}

const DATA_DIR = path.resolve(__dirname, "data");
const EDGE_STORE_PATH = path.resolve(DATA_DIR, "edge-parity-store.json");
const R2_MIRROR_DIR = path.resolve(DATA_DIR, "r2-mirror");

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

interface AiTutorRequestBody {
  prompt?: string;
  question?: {
    id?: string;
    content?: string;
    grade?: string;
    chapter?: string;
    topic?: string;
    questionCategory?: string;
    difficulty?: string;
  };
  followUpMessage?: string;
  conversationHistory?: ChatTurn[];
}

interface AiRemixRequestBody {
  sourceQuestion: {
    subjectId: string;
    grade?: string;
    chapter?: string;
    topic?: string;
    questionCategory?: string;
    difficulty?: string;
    format?: "mcq" | "true_false" | "short_answer";
    content: string;
    options?: Array<{ id: string; text: string }>;
    correctOptionId?: string;
    statements?: Array<{ id: string; text: string; isTrue: boolean }>;
    shortAnswerValue?: string;
    explanation?: string;
  };
  remixMode: "parameter_variant" | "cross_topic_synthesis" | "format_transform";
  targetFormat?: "mcq" | "true_false" | "short_answer";
  targetDifficulty?: "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";
  secondTopic?: string;
  teacherNote?: string;
}

interface AiGradeRequestBody {
  assignmentTitle: string;
  studentName: string;
  essayExplanation: string;
  autoScore10: number;
  questionsSummary: Array<{
    index: number;
    content: string;
    studentAnswer: string;
    canonicalAnswer: string;
    canonicalExplanation: string;
  }>;
}

interface ParentDispatchRequestBody {
  reportId: string;
  studentName: string;
  classroomName: string;
  avgScore10: number;
  teacherComment: string;
  strengths?: string;
  weaknesses?: string;
  parentEmail?: string;
  parentZalo?: string;
  parentMessenger?: string;
  reportUrl: string;
}

interface EdgeLiveSession {
  id: string;
  tenantId: string;
  classroomId: string;
  classroomName: string;
  title: string;
  subjectName: string;
  teacherUid: string;
  teacherName: string;
  provider: "google_meet" | "zoom" | "youtube_live";
  meetingUrl: string;
  meetingCode?: string;
  hasPasscode?: boolean;
  calendarEventId?: string;
  isLivestream: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  status: "scheduled" | "live" | "ended";
  attendeeCount: number;
  attendees: Array<{ studentId: string; studentName: string; checkedInAt: string }>;
  createdAt: string;
}

interface EdgeParityStore {
  tenantsCount: number;
  learnersCount: number;
  examsCount: number;
  questionsCount: number;
  mediaAssets: Array<{
    id: string;
    objectKey: string;
    sourceUrl: string;
    r2Url: string;
    sha256: string;
    sizeBytes: number;
    contentType: string;
    mirroredAt: string;
  }>;
  pendingExternalUrls: string[];
  liveSessions: EdgeLiveSession[];
  qrInvites: Array<{
    token: string;
    tenantId: string;
    studentCode: string;
    classCodeHash: string;
    studentName: string;
    expiresAt: string;
    createdByUid: string;
    usedByUid?: string;
    usedAt?: string;
  }>;
  settledInvoices: Record<
    string,
    { invoiceId: string; transactionRef: string; amountVnd: number; settledAt: string }
  >;
  aiCache: Record<
    string,
    {
      reply: string;
      model: string;
      hitCount: number;
      tokensSaved: number;
      createdAt: string;
    }
  >;
  workspaceSyncMaps?: Record<string, Record<string, unknown>>;
  offlineSubmissions?: Record<
    string,
    {
      idempotencyKey: string;
      userUid: string;
      examId: string;
      examTitle: string;
      score10: number;
      totalQuestions: number;
      completedAt: string;
      syncedAt: string;
    }
  >;
  lessonPlans?: Array<Record<string, unknown>>;
  sharedResources?: Record<string, Record<string, unknown>>;
  edgeItems?: Array<{
    id: number;
    title: string;
    description: string;
    image_url: string;
    status: string;
    created_at: string;
  }>;
  canonicalLibrary?: ParityLibraryStore;
  featureConfig?: FeatureEntitlementConfig;
  registeredMembers?: Record<
    string,
    {
      uid: string;
      email: string;
      displayName: string;
      personaMode: "student" | "teacher" | "volunteer";
      registeredRole: "student" | "teacher";
      schoolName: string;
      gradeOrSubject: string;
      phone: string;
      verificationDetail: string;
      accessStatus: "pending" | "approved" | "revoked";
      planTier: "free" | "paid";
      identityStatus: "unverified" | "pending_review" | "verified" | "rejected";
      registrationCompleted: boolean;
      approvedBy?: string;
      approvedAt?: string;
      updatedAt: string;
    }
  >;
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function loadEdgeStore(): EdgeParityStore {
  const defaultStore: EdgeParityStore = {
    tenantsCount: 1,
    learnersCount: 0,
    examsCount: 0,
    questionsCount: 0,
    mediaAssets: [],
    pendingExternalUrls: [],
    liveSessions: [],
    qrInvites: [],
    settledInvoices: {},
    aiCache: {},
    workspaceSyncMaps: {},
    offlineSubmissions: {},
    lessonPlans: [],
    sharedResources: {},
    edgeItems: [],
  };

  try {
    if (!fs.existsSync(EDGE_STORE_PATH)) {
      return defaultStore;
    }
    const raw = fs.readFileSync(EDGE_STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<EdgeParityStore>;
    return {
      ...defaultStore,
      ...parsed,
      mediaAssets: Array.isArray(parsed.mediaAssets) ? parsed.mediaAssets : [],
      pendingExternalUrls: Array.isArray(parsed.pendingExternalUrls)
        ? parsed.pendingExternalUrls
        : [],
      liveSessions: Array.isArray(parsed.liveSessions)
        ? parsed.liveSessions
        : defaultStore.liveSessions,
      qrInvites: Array.isArray(parsed.qrInvites) ? parsed.qrInvites : [],
      settledInvoices: parsed.settledInvoices || {},
      aiCache: parsed.aiCache || {},
      workspaceSyncMaps: parsed.workspaceSyncMaps || {},
      offlineSubmissions: parsed.offlineSubmissions || {},
      lessonPlans: Array.isArray(parsed.lessonPlans) ? parsed.lessonPlans : [],
      sharedResources: parsed.sharedResources || {},
      canonicalLibrary: parsed.canonicalLibrary || {
        exams: [],
        questions: [],
        links: [],
        batches: [],
        bootstrapped: false,
      },
      featureConfig: normalizeFeatureEntitlementConfig(parsed.featureConfig),
      registeredMembers: parsed.registeredMembers || {},
    };
  } catch {
    return defaultStore;
  }
}

function saveEdgeStore(store: EdgeParityStore): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(EDGE_STORE_PATH, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.warn("[EdgeStore] Failed to persist local edge store:", err);
  }
}

function extractUrlsFromText(text: unknown): string[] {
  if (typeof text !== "string" || !text) return [];
  const matches = text.match(
    /https:\/\/[^\s)"'<>]+\.(?:png|jpe?g|webp|gif|svg|mp3|wav|m4a)(?:\?[^\s)"'<>]*)?/gi,
  );
  return matches ? matches.filter(isSafeHttpsUrl) : [];
}

function scanSeedCountsAndMedia(): {
  examsCount: number;
  questionsCount: number;
  learnersCount: number;
  externalUrls: string[];
} {
  const urls = new Set<string>();
  let examsCount = 0;
  let questionsCount = 0;
  const learnersCount = 0;

  const azotaPath = path.resolve(__dirname, "src/modules/azota-lms/azota-seed-data.json");
  if (fs.existsSync(azotaPath)) {
    try {
      const azota = JSON.parse(fs.readFileSync(azotaPath, "utf-8")) as {
        examLibrary?: Array<{
          questions?: Array<{
            content?: string;
            explanation?: string;
            imageUrl?: string;
            imageUrls?: string[];
            explanationImageUrls?: string[];
          }>;
        }>;
        exams?: Array<{
          questions?: Array<{
            content?: string;
            explanation?: string;
            imageUrl?: string;
            imageUrls?: string[];
            explanationImageUrls?: string[];
          }>;
        }>;
      };
      const exams = Array.isArray(azota.examLibrary)
        ? azota.examLibrary
        : Array.isArray(azota.exams)
          ? azota.exams
          : [];
      examsCount = exams.length;
      for (const ex of exams) {
        const qs = Array.isArray(ex.questions) ? ex.questions : [];
        questionsCount += qs.length;
        for (const q of qs) {
          extractUrlsFromText(q.content).forEach((u) => urls.add(u));
          extractUrlsFromText(q.explanation).forEach((u) => urls.add(u));
          if (q.imageUrl && isSafeHttpsUrl(q.imageUrl)) urls.add(q.imageUrl);
          if (Array.isArray(q.imageUrls)) {
            q.imageUrls.forEach((u) => {
              if (isSafeHttpsUrl(u)) urls.add(u);
            });
          }
          if (Array.isArray(q.explanationImageUrls)) {
            q.explanationImageUrls.forEach((u) => {
              if (isSafeHttpsUrl(u)) urls.add(u);
            });
          }
        }
      }
    } catch {
      // ignore malformed seed read
    }
  }

  return {
    examsCount,
    questionsCount,
    learnersCount,
    externalUrls: Array.from(urls),
  };
}

let cachedJwks: Array<{ kid: string; n: string; e: string }> = [];
let cachedJwksAt = 0;

async function verifyBearerUser(
  authHeader: string | undefined,
): Promise<{ uid: string; email: string; emailVerified: boolean; name: string } | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8")) as {
      kid?: string;
      alg?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8")) as {
      sub?: string;
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (header.alg !== "RS256" || !header.kid || !payload.sub || !payload.exp) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;

    if (Date.now() - cachedJwksAt > 3600_000 || cachedJwks.length === 0) {
      const res = await fetch(
        "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
      );
      if (res.ok) {
        const jwks = (await res.json()) as {
          keys?: Array<{ kid: string; n: string; e: string }>;
        };
        cachedJwks = jwks.keys || [];
        cachedJwksAt = Date.now();
      }
    }

    const jwk = cachedJwks.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const pubKey = crypto.createPublicKey({ key: { ...jwk, kty: "RSA" }, format: "jwk" });
    const isValid = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      pubKey,
      Buffer.from(parts[2], "base64url"),
    );
    if (!isValid) return null;

    return {
      uid: payload.sub,
      email: (payload.email || "").toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
      name: payload.name || payload.email || "Thành viên Khai Sáng",
    };
  } catch {
    return null;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  const edgeStore = loadEdgeStore();

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "toankhaisang-platform", timestamp: new Date().toISOString() });
  });

  // ===========================================================================
  // CLOUDFLARE EDGE PARITY API (/api/cf/*) — D1 / KV / R2 / LIVE SESSIONS
  // ===========================================================================

  app.get("/api/cf/snapshot", async (req, res) => {
    const tokenCheck = checkLocalAdminToken(req);
    const user = tokenCheck.valid ? null : await verifyBearerUser(req.headers.authorization);
    const isAdmin = tokenCheck.valid || isVerifiedRootAdmin(user);
    if (!isAdmin) {
      res.status(403).json({ error: "Chỉ Quản trị viên mới có quyền xem thông số hệ thống." });
      return;
    }

    const mirroredSet = new Set(edgeStore.mediaAssets.map((a) => a.sourceUrl));
    const pendingCount = edgeStore.pendingExternalUrls.filter((u) => !mirroredSet.has(u)).length;
    const cacheEntries = Object.values(edgeStore.aiCache);
    const totalHits = cacheEntries.reduce((s, c) => s + c.hitCount, 0);
    const estimatedTokensSaved = cacheEntries.reduce((s, c) => s + c.tokensSaved, 0);

    res.json({
      mode: "edge_parity_local",
      d1TablesReady: 16,
      tenantsCount: edgeStore.tenantsCount,
      learnersCount: edgeStore.learnersCount,
      examsCount: Math.max(edgeStore.examsCount, edgeStore.canonicalLibrary?.exams.length || 0),
      questionsCount: Math.max(edgeStore.questionsCount, edgeStore.canonicalLibrary?.questions.length || 0),
      mediaMirroredCount: edgeStore.mediaAssets.length,
      mediaExternalPendingCount: pendingCount,
      liveSessionsCount: edgeStore.liveSessions.length,
      aiCache: {
        totalEntries: cacheEntries.length,
        totalHits,
        estimatedTokensSaved,
        lastUpdatedAt: new Date().toISOString(),
      },
    });
  });

  app.post("/api/cf/admin/seed-d1", async (req, res) => {
    const tokenCheck = checkLocalAdminToken(req);
    const user = tokenCheck.valid ? null : await verifyBearerUser(req.headers.authorization);
    const isAdmin = tokenCheck.valid || isVerifiedRootAdmin(user);
    if (!isAdmin) {
      res.status(403).json({ error: "Chỉ Quản trị viên đã xác thực mới có quyền đồng bộ dữ liệu." });
      return;
    }

    const scan = scanSeedCountsAndMedia();
    const extraUrls = Array.isArray(req.body?.mediaUrls)
      ? (req.body.mediaUrls as unknown[]).filter(
          (u): u is string => typeof u === "string" && isSafeHttpsUrl(u),
        )
      : [];
    const mergedUrls = Array.from(new Set([...scan.externalUrls, ...extraUrls]));

    edgeStore.examsCount = Math.max(scan.examsCount, edgeStore.canonicalLibrary?.exams.length || 0);
    edgeStore.questionsCount = Math.max(
      scan.questionsCount,
      edgeStore.canonicalLibrary?.questions.length || 0,
    );
    edgeStore.pendingExternalUrls = mergedUrls;
    saveEdgeStore(edgeStore);

    res.json({
      ok: true,
      examsSeeded: edgeStore.examsCount,
      questionsSeeded: edgeStore.questionsCount,
      learnersSeeded: edgeStore.learnersCount,
      mediaRegistered: mergedUrls.length,
      message: `Đã đồng bộ ${edgeStore.examsCount} bộ đề (${edgeStore.questionsCount} câu hỏi) và ${mergedUrls.length} tài nguyên media.`,
    });
  });

  app.post("/api/cf/admin/mirror-media", async (req, res) => {
    const tokenCheck = checkLocalAdminToken(req);
    const user = tokenCheck.valid ? null : await verifyBearerUser(req.headers.authorization);
    const isAdmin = tokenCheck.valid || isVerifiedRootAdmin(user);
    if (!isAdmin) {
      res.status(403).json({ error: "Chỉ Quản trị viên đã xác thực mới có quyền đồng bộ media." });
      return;
    }

    const limit = Math.min(50, Math.max(1, Number(req.body?.limit || 30)));
    const scan = scanSeedCountsAndMedia();
    const candidatePool = Array.from(
      new Set([...edgeStore.pendingExternalUrls, ...scan.externalUrls]),
    );
    const alreadyMirrored = new Set(edgeStore.mediaAssets.map((a) => a.sourceUrl));
    const candidates = candidatePool.filter((u) => !alreadyMirrored.has(u)).slice(0, limit);

    fs.mkdirSync(R2_MIRROR_DIR, { recursive: true });
    let mirroredCount = 0;
    const skippedCount = candidatePool.length - candidates.length;
    let failedCount = 0;

    for (const sourceUrl of candidates) {
      if (!isSafeHttpsUrl(sourceUrl)) {
        failedCount++;
        continue;
      }
      try {
        const resp = await fetch(sourceUrl, {
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) {
          failedCount++;
          continue;
        }
        const respType = (resp.headers.get("content-type") || "").toLowerCase();
        if (respType && !respType.startsWith("image/") && !respType.startsWith("audio/")) {
          failedCount++;
          continue;
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.byteLength <= 0 || buf.byteLength > 10 * 1024 * 1024) {
          failedCount++;
          continue;
        }
        const sha256 = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
        const rawExt = path.extname(new URL(sourceUrl).pathname).toLowerCase();
        const safeExt = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".wav", ".m4a"].includes(
          rawExt,
        )
          ? rawExt
          : ".png";
        const filename = `${sha256}${safeExt}`;
        const localPath = path.resolve(R2_MIRROR_DIR, filename);
        if (!localPath.startsWith(R2_MIRROR_DIR + path.sep)) {
          failedCount++;
          continue;
        }
        fs.writeFileSync(localPath, buf);

        const localUrl = `/api/files/${filename}`;
        const objectKey = `exams/mirrored/${filename}`;
        edgeStore.mediaAssets.push({
          id: `asset-${sha256}`,
          objectKey,
          sourceUrl,
          r2Url: localUrl,
          sha256,
          sizeBytes: buf.byteLength,
          contentType: respType || "image/png",
          mirroredAt: new Date().toISOString(),
        });

        if (edgeStore.canonicalLibrary?.questions) {
          for (const q of edgeStore.canonicalLibrary.questions) {
            if (Array.isArray(q.mediaUrls)) {
              q.mediaUrls = q.mediaUrls.map((u) => (u === sourceUrl ? localUrl : u));
            }
            if (typeof q.content === "string" && q.content.includes(sourceUrl)) {
              q.content = q.content.split(sourceUrl).join(localUrl);
            }
          }
        }
        mirroredCount++;
      } catch {
        failedCount++;
      }
    }

    saveEdgeStore(edgeStore);
    res.json({
      ok: true,
      scannedUrls: candidatePool.length,
      mirroredCount,
      skippedCount,
      failedCount,
      sampleAssets: edgeStore.mediaAssets.slice(-5).map((a) => ({
        sourceUrl: a.sourceUrl,
        r2Url: a.r2Url,
        objectKey: a.objectKey,
      })),
      message: `Quét ${candidatePool.length} tài nguyên ngoài: đã lưu mới ${mirroredCount} tệp về kho lưu trữ nội bộ (bỏ qua ${skippedCount}, lỗi ${failedCount}).`,
    });
  });

  app.get(["/api/cf/media/:filename", "/api/files/*"], (req, res) => {
    const rawParam = req.params.filename || (req.params as Record<string, string>)["0"] || "";
    const filename = path.basename(rawParam);
    const resolved = path.resolve(R2_MIRROR_DIR, filename);
    if (!resolved.startsWith(R2_MIRROR_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: "Không tìm thấy tệp media." });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.sendFile(resolved);
  });

  // Admin Token Middleware & Edge D1/R2 Local Parity Routes (/api/auth/*, /api/items, /api/upload)
  const ADMIN_COOKIE_NAME = "tks_admin_session";
  const ADMIN_COOKIE_TTL_SEC = 8 * 3600;

  const parseReqCookie = (cookieHeader: string | undefined, name: string): string => {
    if (!cookieHeader) return "";
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return "";
  };

  const signLocalAdminCookie = (secret: string): string => {
    const exp = Math.floor(Date.now() / 1000) + ADMIN_COOKIE_TTL_SEC;
    const payload = `admin.${exp}`;
    const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 32);
    return `${ADMIN_COOKIE_NAME}=${encodeURIComponent(`${payload}.${sig}`)}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${ADMIN_COOKIE_TTL_SEC}`;
  };

  const verifyLocalAdminCookie = (cookieHeader: string | undefined, secret: string): boolean => {
    const raw = parseReqCookie(cookieHeader, ADMIN_COOKIE_NAME);
    if (!raw) return false;
    const parts = raw.split(".");
    if (parts.length !== 3 || parts[0] !== "admin") return false;
    const exp = Number(parts[1]);
    if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${parts[0]}.${parts[1]}`)
      .digest("hex")
      .slice(0, 32);
    if (parts[2].length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(parts[2]), Buffer.from(expected));
  };

  const checkLocalAdminToken = (
    req: express.Request,
  ): { configured: boolean; valid: boolean } => {
    const expected = (process.env.ADMIN_TOKEN || "").trim();
    if (!expected) return { configured: false, valid: false };
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (
        token.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
      ) {
        return { configured: true, valid: true };
      }
    }
    if (verifyLocalAdminCookie(req.headers.cookie, expected)) {
      return { configured: true, valid: true };
    }
    return { configured: true, valid: false };
  };

  const checkWarehouseAdmin = async (
    req: express.Request,
  ): Promise<{
    authorized: boolean;
    authMethod: "token" | "google" | null;
    googleAdminEmail: string | null;
    tokenConfigured: boolean;
  }> => {
    const tokenCheck = checkLocalAdminToken(req);
    if (tokenCheck.valid) {
      return {
        authorized: true,
        authMethod: "token",
        googleAdminEmail: null,
        tokenConfigured: tokenCheck.configured,
      };
    }
    const bearerUser = await verifyBearerUser(req.headers.authorization);
    if (isVerifiedRootAdmin(bearerUser)) {
      return {
        authorized: true,
        authMethod: "google",
        googleAdminEmail: bearerUser?.email || null,
        tokenConfigured: tokenCheck.configured,
      };
    }
    return {
      authorized: false,
      authMethod: null,
      googleAdminEmail: null,
      tokenConfigured: tokenCheck.configured,
    };
  };

  app.get("/api/auth/session", async (req, res) => {
    const authInfo = await checkWarehouseAdmin(req);
    res.json({
      authenticated: authInfo.authorized,
      configured: authInfo.tokenConfigured || true,
      authMethod: authInfo.authMethod,
      googleAdminEmail: authInfo.googleAdminEmail,
    });
  });

  app.post("/api/auth/logout", (_req, res) => {
    res.setHeader(
      "Set-Cookie",
      `${ADMIN_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0`,
    );
    res.json({ success: true });
  });

  app.post("/api/auth/verify", (req, res) => {
    const check = checkLocalAdminToken(req);
    if (!check.configured) {
      res.status(503).json({
        success: false,
        error: "ADMIN_TOKEN chưa được cấu hình trong .env hoặc Cloudflare Secrets.",
      });
      return;
    }
    if (!check.valid) {
      res.status(401).json({ success: false, error: "Sai Admin Token" });
      return;
    }
    const secret = (process.env.ADMIN_TOKEN || "").trim();
    res.setHeader("Set-Cookie", signLocalAdminCookie(secret));
    res.json({ success: true });
  });

  app.get("/api/items", (_req, res) => {
    const items = Array.isArray(edgeStore.edgeItems) ? edgeStore.edgeItems : [];
    res.json({ data: items });
  });

  app.post("/api/items", async (req, res) => {
    const authInfo = await checkWarehouseAdmin(req);
    if (!authInfo.authorized) {
      res.status(401).json({
        success: false,
        error: "Yêu cầu đăng nhập Gmail Quản trị (Google Auth) hoặc Mã xác thực Quản trị.",
      });
      return;
    }
    const title = String(req.body?.title || "").trim().slice(0, 200);
    if (!title) {
      res.status(400).json({ error: "Thiếu title" });
      return;
    }
    if (!Array.isArray(edgeStore.edgeItems)) edgeStore.edgeItems = [];
    const nextId =
      edgeStore.edgeItems.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
    const item = {
      id: nextId,
      title,
      description: String(req.body?.description || "").slice(0, 2000),
      image_url: String(req.body?.image_url || "").slice(0, 500),
      status: "active",
      created_at: new Date().toISOString(),
    };
    edgeStore.edgeItems = [item, ...edgeStore.edgeItems];
    saveEdgeStore(edgeStore);
    res.status(201).json({ success: true, meta: { last_row_id: nextId }, item });
  });

  app.put("/api/items", async (req, res) => {
    const authInfo = await checkWarehouseAdmin(req);
    if (!authInfo.authorized) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }
    const id = Number(req.query.id);
    const title = String(req.body?.title || "").trim().slice(0, 200);
    if (!id || !title) {
      res.status(400).json({ error: "Thiếu id hoặc title" });
      return;
    }
    edgeStore.edgeItems = (edgeStore.edgeItems || []).map((it) =>
      it.id === id
        ? {
            ...it,
            title,
            description: String(req.body?.description || "").slice(0, 2000),
            image_url: String(req.body?.image_url || "").slice(0, 500),
          }
        : it,
    );
    saveEdgeStore(edgeStore);
    res.json({ success: true });
  });

  app.delete("/api/items", async (req, res) => {
    const authInfo = await checkWarehouseAdmin(req);
    if (!authInfo.authorized) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }
    const id = Number(req.query.id);
    if (!id) {
      res.status(400).json({ error: "Thiếu id" });
      return;
    }
    edgeStore.edgeItems = (edgeStore.edgeItems || []).filter((it) => it.id !== id);
    saveEdgeStore(edgeStore);
    res.json({ success: true });
  });

  app.post(
    "/api/upload",
    express.raw({ type: "multipart/form-data", limit: "15mb" }),
    async (req, res) => {
      const authInfo = await checkWarehouseAdmin(req);
      if (!authInfo.authorized) {
        res.status(401).json({
          success: false,
          error: "Yêu cầu đăng nhập Gmail Quản trị (Google Auth) hoặc Mã xác thực Quản trị.",
        });
        return;
      }
      try {
        const webReq = new Request("http://localhost/api/upload", {
          method: "POST",
          headers: { "content-type": String(req.headers["content-type"] || "") },
          body: req.body as BodyInit,
        });
        const formData = await webReq.formData();
        const fileEntry = formData.get("file");
        if (!fileEntry || typeof fileEntry === "string") {
          res.status(400).json({ error: "Không có file" });
          return;
        }
        const file = fileEntry as File;
        const ext = path.extname(file.name).toLowerCase();
        if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
          res.status(400).json({ error: "Định dạng tệp không được hỗ trợ (chỉ cho phép PNG, JPG, WEBP, GIF, MP3, WAV, M4A, PDF)." });
          return;
        }
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || `upload${ext}`;
        const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
        const resolved = path.resolve(R2_MIRROR_DIR, filename);
        if (!resolved.startsWith(R2_MIRROR_DIR + path.sep)) {
          res.status(400).json({ error: "Invalid filename" });
          return;
        }
        const buf = Buffer.from(await file.arrayBuffer());
        if (buf.byteLength <= 0 || buf.byteLength > 10 * 1024 * 1024) {
          res.status(400).json({ error: "Dung lượng tệp vượt quá giới hạn 10MB." });
          return;
        }
        fs.mkdirSync(R2_MIRROR_DIR, { recursive: true });
        fs.writeFileSync(resolved, buf);
        const fileKey = `uploads/${filename}`;
        res.json({
          ok: true,
          success: true,
          key: fileKey,
          objectKey: fileKey,
          url: `/api/files/${filename}`,
          contentType: file.type || "application/octet-stream",
          sizeBytes: buf.byteLength,
        });
      } catch (err) {
        res.status(400).json({
          success: false,
          error: err instanceof Error ? err.message : "Upload failed",
        });
      }
    },
  );

  // Standardized Federated Library Parity Routes (/api/cf/library/*)
  registerParityLibraryRoutes({
    app,
    rootDir: __dirname,
    getStore: () => {
      if (!edgeStore.canonicalLibrary) {
        edgeStore.canonicalLibrary = {
          exams: [],
          questions: [],
          links: [],
          batches: [],
          bootstrapped: false,
        };
      }
      return edgeStore.canonicalLibrary;
    },
    saveStore: () => saveEdgeStore(edgeStore),
    verifyUser: verifyBearerUser,
    isAdminTokenOrUser: (req, user) => {
      const check = checkLocalAdminToken(req);
      if (check.configured && check.valid) return true;
      return isVerifiedRootAdmin(user);
    },
  });

  // Live Classroom Sessions (Google Meet / Zoom / Livestream)
  app.get("/api/cf/live-sessions", (req, res) => {
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "";
    const classroomId = typeof req.query.classroomId === "string" ? req.query.classroomId : "";
    const sessions = edgeStore.liveSessions.filter((s) => {
      if (tenantId && s.tenantId !== tenantId) return false;
      if (classroomId && s.classroomId !== classroomId) return false;
      return true;
    });
    res.json({ sessions });
  });

  app.post("/api/cf/live-sessions", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập Google để tạo phòng học trực tuyến." });
      return;
    }
    const body = (req.body || {}) as Partial<EdgeLiveSession> & { passcode?: string };
    const meetingUrl = String(body.meetingUrl || "").trim();
    if (!isSafeHttpsUrl(meetingUrl)) {
      res.status(400).json({ error: "Liên kết phòng học phải bắt đầu bằng https:// hợp lệ." });
      return;
    }

    const session: EdgeLiveSession = {
      id: `live-${crypto.randomUUID().slice(0, 10)}`,
      tenantId: String(body.tenantId || "tks-national"),
      classroomId: String(body.classroomId || "2694109"),
      classroomName: String(body.classroomName || "Lớp học Toán Khai Sáng"),
      title: String(body.title || "Buổi học trực tuyến"),
      subjectName: String(body.subjectName || "Toán học"),
      teacherUid: user.uid,
      teacherName: String(body.teacherName || user.name),
      provider:
        body.provider === "zoom" || body.provider === "youtube_live"
          ? body.provider
          : "google_meet",
      meetingUrl,
      meetingCode: body.meetingCode ? String(body.meetingCode) : undefined,
      hasPasscode: Boolean(body.passcode),
      calendarEventId: body.calendarEventId ? String(body.calendarEventId) : undefined,
      isLivestream: Boolean(body.isLivestream),
      scheduledStart: String(body.scheduledStart || new Date().toISOString()),
      scheduledEnd: String(
        body.scheduledEnd || new Date(Date.now() + 3600 * 1000).toISOString(),
      ),
      status: "scheduled",
      attendeeCount: 0,
      attendees: [],
      createdAt: new Date().toISOString(),
    };

    edgeStore.liveSessions = [session, ...edgeStore.liveSessions];
    saveEdgeStore(edgeStore);
    res.status(201).json({ ok: true, session });
  });

  app.delete("/api/cf/live-sessions/:id", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const target = edgeStore.liveSessions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "Không tìm thấy phòng học." });
      return;
    }
    if (target.teacherUid !== user.uid && !isVerifiedRootAdmin(user)) {
      res.status(403).json({ error: "Bạn không có quyền xóa phòng học này." });
      return;
    }
    edgeStore.liveSessions = edgeStore.liveSessions.filter((s) => s.id !== req.params.id);
    saveEdgeStore(edgeStore);
    res.json({ ok: true });
  });

  app.post("/api/cf/live-sessions/:id/checkin", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Google để điểm danh tự động." });
      return;
    }
    const session = edgeStore.liveSessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: "Phòng học không tồn tại." });
      return;
    }
    const studentId = user.uid;
    const studentName = sanitizePromptText(req.body?.studentName || user.name, 120) || user.name;
    const checkedInAt = new Date().toISOString();
    if (!session.attendees.some((a) => a.studentId === studentId)) {
      session.attendees.push({ studentId, studentName, checkedInAt });
      session.attendeeCount = session.attendees.length;
      saveEdgeStore(edgeStore);
    }
    res.json({ ok: true, checkedInAt, attendeeCount: session.attendeeCount });
  });

  // Zero-OTP QR Invite Token & Child Linking
  app.post("/api/cf/vnedu/qr-invite", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Google để tạo mã mời QR." });
      return;
    }
    if (!checkRateLimit(`qr-invite:${user.uid}`, 20)) {
      res.status(429).json({ error: "Vượt giới hạn tạo mã mời trong phút." });
      return;
    }
    const studentCode = sanitizePromptText(req.body?.studentCode, 40).toUpperCase();
    const classCodeHash = sanitizePromptText(req.body?.classCodeHash || "ryo9xp", 64).toLowerCase() || "ryo9xp";
    const studentName = sanitizePromptText(req.body?.studentName, 120);
    const tenantId = sanitizePromptText(req.body?.tenantId || "tks-national", 64) || "tks-national";

    if (!studentCode) {
      res.status(400).json({ error: "Thiếu mã học sinh." });
      return;
    }

    const token = `TKS-QR-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
    const invite = {
      token,
      tenantId,
      studentCode,
      classCodeHash,
      studentName: studentName || `Học sinh ${studentCode}`,
      expiresAt,
      createdByUid: user.uid,
    };
    edgeStore.qrInvites = [invite, ...edgeStore.qrInvites.slice(0, 99)];
    saveEdgeStore(edgeStore);
    res.status(201).json({ ok: true, invite });
  });

  app.post("/api/cf/vnedu/link-by-token", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Gmail để liên kết hồ sơ con." });
      return;
    }
    if (!checkRateLimit(`qr-link:${user.uid}`, 15)) {
      res.status(429).json({ error: "Thử mã mời quá nhiều lần. Vui lòng đợi 1 phút." });
      return;
    }
    const token = sanitizePromptText(req.body?.token, 64).toUpperCase();
    const found = edgeStore.qrInvites.find((inv) => inv.token === token);
    if (!found || new Date(found.expiresAt).getTime() < Date.now()) {
      res.status(404).json({ error: "Mã mời QR không hợp lệ hoặc đã hết hạn." });
      return;
    }
    if (found.usedByUid && found.usedByUid !== user.uid) {
      res.status(409).json({ error: "Mã mời QR này đã được liên kết bởi một tài khoản phụ huynh khác." });
      return;
    }
    found.usedByUid = user.uid;
    found.usedAt = new Date().toISOString();
    saveEdgeStore(edgeStore);
    res.json({
      ok: true,
      studentCode: found.studentCode,
      classCodeHash: found.classCodeHash,
      studentName: found.studentName,
      tenantId: found.tenantId,
    });
  });

  // Server-side VietQR Settlement Verification
  app.post("/api/cf/vnedu/tuition/verify", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập để đối soát giao dịch học phí." });
      return;
    }
    const invoiceId = String(req.body?.invoiceId || "").trim();
    const amountVnd = Number(req.body?.amountVnd || 0);
    const txRef = String(req.body?.transactionRef || "").trim();
    if (!invoiceId || amountVnd <= 0) {
      res.status(400).json({ error: "Thiếu thông tin hóa đơn đối soát." });
      return;
    }
    // Check if settled by real webhook OR confirmed by verified admin
    const existing = edgeStore.settledInvoices[invoiceId];
    if (existing) {
      res.json({ ok: true, status: "paid", ...existing });
      return;
    }
    if (isVerifiedRootAdmin(user)) {
      const settled = {
        invoiceId,
        transactionRef: txRef || `ADMIN-VERIFIED-${Date.now().toString().slice(-6)}`,
        amountVnd,
        settledAt: new Date().toISOString(),
      };
      edgeStore.settledInvoices[invoiceId] = settled;
      saveEdgeStore(edgeStore);
      res.json({ ok: true, status: "paid", ...settled });
      return;
    }
    res.status(202).json({
      error:
        "Giao dịch đang chờ webhook ngân hàng VietQR đối soát tự động hoặc Kế toán trường xác nhận.",
    });
  });

  app.post("/api/cf/webhooks/vietqr", (req, res) => {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!secret) {
      res.status(503).json({ error: "PAYMENT_WEBHOOK_SECRET chưa được cấu hình." });
      return;
    }
    const sig = String(req.headers["x-webhook-signature"] || "");
    const raw = JSON.stringify(req.body || {});
    const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    if (
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      res.status(403).json({ error: "Chữ ký webhook thanh toán không hợp lệ." });
      return;
    }
    const invoiceId = String(req.body?.invoiceId || "");
    const transactionRef = String(req.body?.transactionRef || "");
    const amountVnd = Number(req.body?.amountVnd || 0);
    const settled = {
      invoiceId,
      transactionRef,
      amountVnd,
      settledAt: new Date().toISOString(),
    };
    edgeStore.settledInvoices[invoiceId] = settled;
    saveEdgeStore(edgeStore);
    res.json({ ok: true, ...settled });
  });

  app.post("/api/cf/embed/token", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const tenantId = String(req.body?.tenantId || "tks-national");
    const module =
      req.body?.module === "eureka_exam" ||
      req.body?.module === "azota_exam" ||
      req.body?.module === "live_classroom"
        ? req.body.module
        : "vnedu_parent";
    const targetOrigin = String(req.body?.targetOrigin || "");
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
    const payloadStr = `${tenantId}|${module}|${targetOrigin}|${expiresAt}`;
    const sig = crypto
      .createHmac("sha256", getEmbedSigningSecret())
      .update(payloadStr)
      .digest("hex")
      .slice(0, 32);

    res.json({
      ok: true,
      config: {
        tenantId,
        module,
        targetOrigin,
        embedToken: `${Buffer.from(payloadStr).toString("base64url")}.${sig}`,
        expiresAt,
      },
    });
  });

  app.get("/api/cf/workspace/sync-map", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const maps = edgeStore.workspaceSyncMaps || {};
    const syncMap = maps[user.uid] || {
      classroomToCourse: {},
      studentToGoogleUser: {},
      assignmentToCourseWork: {},
    };
    res.json({ ok: true, syncMap });
  });

  app.put("/api/cf/workspace/sync-map", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    if (!edgeStore.workspaceSyncMaps) edgeStore.workspaceSyncMaps = {};
    const syncMap = (req.body?.syncMap || {}) as Record<string, unknown>;
    edgeStore.workspaceSyncMaps[user.uid] = syncMap;
    saveEdgeStore(edgeStore);
    res.json({ ok: true });
  });

  app.post("/api/cf/submissions/sync", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const idempotencyKey = String(req.body?.idempotencyKey || "").trim().slice(0, 140);
    const examId = String(req.body?.examId || "").trim().slice(0, 140);
    if (!idempotencyKey || !examId) {
      res.status(400).json({ error: "Thiếu idempotencyKey hoặc examId." });
      return;
    }
    if (!edgeStore.offlineSubmissions) edgeStore.offlineSubmissions = {};
    const existing = edgeStore.offlineSubmissions[idempotencyKey];
    if (existing) {
      res.json({ ok: true, syncedAt: existing.syncedAt });
      return;
    }
    const syncedAt = new Date().toISOString();
    edgeStore.offlineSubmissions[idempotencyKey] = {
      idempotencyKey,
      userUid: user.uid,
      examId,
      examTitle: String(req.body?.examTitle || "Bài thi Toán Khai Sáng").slice(0, 240),
      score10: Math.max(0, Math.min(10, Number(req.body?.score10 || 0))),
      totalQuestions: Math.max(0, Number(req.body?.totalQuestions || 0)),
      completedAt: String(req.body?.completedAt || syncedAt),
      syncedAt,
    };
    saveEdgeStore(edgeStore);
    res.json({ ok: true, syncedAt });
  });

  // Lesson Plans CV 5512 Phu Luc IV CRUD
  app.get("/api/cf/lesson-plans", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập để xem kho giáo án." });
      return;
    }
    const list = (edgeStore.lessonPlans || []).filter(
      (lp) => lp.authorUid === user.uid || isVerifiedRootAdmin(user),
    );
    res.json({ ok: true, lessonPlans: list });
  });

  app.post("/api/cf/lesson-plans", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập để lưu giáo án." });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const planId = String(body.id || `lp-${crypto.randomUUID().slice(0, 10)}`);
    const now = new Date().toISOString();
    if (!Array.isArray(edgeStore.lessonPlans)) edgeStore.lessonPlans = [];
    const existingIdx = edgeStore.lessonPlans.findIndex((p) => p.id === planId);
    if (
      existingIdx >= 0 &&
      edgeStore.lessonPlans[existingIdx].authorUid !== user.uid &&
      !isVerifiedRootAdmin(user)
    ) {
      res.status(403).json({ error: "Bạn không có quyền sửa giáo án này." });
      return;
    }
    const record: Record<string, unknown> = {
      ...body,
      id: planId,
      authorUid: user.uid,
      authorName: String(body.authorName || user.name),
      createdAt:
        existingIdx >= 0
          ? edgeStore.lessonPlans[existingIdx].createdAt || now
          : String(body.createdAt || now),
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      edgeStore.lessonPlans[existingIdx] = record;
    } else {
      edgeStore.lessonPlans = [record, ...edgeStore.lessonPlans];
    }
    saveEdgeStore(edgeStore);
    res.status(201).json({ ok: true, lessonPlan: record });
  });

  app.delete("/api/cf/lesson-plans/:id", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const list = edgeStore.lessonPlans || [];
    const target = list.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "Không tìm thấy giáo án." });
      return;
    }
    if (target.authorUid !== user.uid && !isVerifiedRootAdmin(user)) {
      res.status(403).json({ error: "Không có quyền xóa giáo án này." });
      return;
    }
    edgeStore.lessonPlans = list.filter((p) => p.id !== req.params.id);
    saveEdgeStore(edgeStore);
    res.json({ ok: true });
  });

  // Viral Colleague & Student Shared Resources (1-Click Remix Link + QR)
  app.post("/api/cf/share", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Google để tạo liên kết chia sẻ." });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const title = String(body.title || "Tài nguyên Toán Khai Sáng").trim().slice(0, 200);
    const resourceType =
      body.resourceType === "exam_matrix" || body.resourceType === "material"
        ? body.resourceType
        : "lesson_plan";
    const shareSlug =
      String(body.shareSlug || "").trim() ||
      `tks-${resourceType === "lesson_plan" ? "ga" : resourceType === "exam_matrix" ? "de" : "tl"}-${crypto
        .randomBytes(4)
        .toString("hex")}`;

    if (!edgeStore.sharedResources) edgeStore.sharedResources = {};
    const existing = edgeStore.sharedResources[shareSlug];
    if (existing && existing.authorUid !== user.uid && !isVerifiedRootAdmin(user)) {
      res.status(403).json({ error: "Liên kết chia sẻ này thuộc sở hữu giáo viên khác." });
      return;
    }

    const now = new Date().toISOString();
    const record: Record<string, unknown> = {
      id: existing?.id || `sr-${crypto.randomUUID().slice(0, 10)}`,
      shareSlug,
      resourceType,
      authorUid: user.uid,
      authorName: String(body.authorName || user.name),
      title,
      subjectName: String(body.subjectName || "Toán học"),
      gradeLevel: String(body.gradeLevel || "Lớp 12"),
      summary: String(body.summary || "").slice(0, 500),
      payload: (body.payload && typeof body.payload === "object" ? body.payload : {}) as Record<
        string,
        unknown
      >,
      googleDriveUrl:
        typeof body.googleDriveUrl === "string" && isSafeHttpsUrl(body.googleDriveUrl)
          ? body.googleDriveUrl
          : undefined,
      allowRemix: body.allowRemix !== false,
      viewCount: Number(existing?.viewCount || 0),
      remixCount: Number(existing?.remixCount || 0),
      createdAt: String(existing?.createdAt || now),
    };
    edgeStore.sharedResources[shareSlug] = record;
    saveEdgeStore(edgeStore);
    res.status(201).json({ ok: true, resource: record });
  });

  app.get("/api/cf/share/:slug", (req, res) => {
    const slug = String(req.params.slug || "").trim();
    const map = edgeStore.sharedResources || {};
    const item = map[slug];
    if (!item) {
      res.status(404).json({ error: "Không tìm thấy học liệu hoặc giáo án chia sẻ này." });
      return;
    }
    item.viewCount = Number(item.viewCount || 0) + 1;
    saveEdgeStore(edgeStore);
    res.json({ ok: true, resource: item });
  });

  app.post("/api/cf/share/:slug/remix", (req, res) => {
    const slug = String(req.params.slug || "").trim();
    const map = edgeStore.sharedResources || {};
    const item = map[slug];
    if (!item) {
      res.status(404).json({ error: "Không tìm thấy tài nguyên chia sẻ để nhân bản." });
      return;
    }
    if (item.allowRemix === false) {
      res.status(403).json({ error: "Tác giả chỉ bật chế độ xem, chưa cho phép nhân bản." });
      return;
    }
    item.remixCount = Number(item.remixCount || 0) + 1;
    saveEdgeStore(edgeStore);
    res.json({ ok: true, resource: item });
  });

  // ===========================================================================
  // MEMBER REGISTRATION, IDENTITY VERIFICATION & FREE/PAID FEATURE CONFIG
  // ===========================================================================

  const verifyTurnstileServer = async (token: unknown, remoteIp?: string): Promise<boolean> => {
    const secret = (process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || "").trim();
    if (!secret) return true;
    const responseToken = typeof token === "string" ? token.trim() : "";
    if (!responseToken) return false;
    try {
      const form = new URLSearchParams();
      form.set("secret", secret);
      form.set("response", responseToken);
      if (remoteIp) form.set("remoteip", remoteIp);
      const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: form,
      });
      if (!r.ok) return false;
      const data = (await r.json()) as { success?: boolean };
      return Boolean(data.success);
    } catch {
      return false;
    }
  };

  const enforceExpressFeatureAccess = (
    featureKey: FeatureKey,
    req: express.Request,
    user: { uid: string; email: string; emailVerified: boolean; name: string } | null,
    res: express.Response,
  ): boolean => {
    const tokenCheck = checkLocalAdminToken(req);
    if (tokenCheck.valid || isVerifiedRootAdmin(user)) return true;

    const config = normalizeFeatureEntitlementConfig(
      edgeStore.featureConfig || DEFAULT_FEATURE_ENTITLEMENTS,
    );
    const tierRequired = getFeatureTierFromConfig(featureKey, config);
    if (tierRequired === "disabled") {
      res.status(403).json({
        error: "Tính năng này hiện đang được Quản trị viên tạm đóng.",
        code: "feature_disabled",
      });
      return false;
    }

    if (!user) return true;
    const member = edgeStore.registeredMembers?.[user.uid];
    if (!member) return true;

    const evalRes = evaluateFeatureAccess({
      featureKey,
      profile: {
        personaMode: member.personaMode,
        accountStatus: member.accessStatus === "revoked" ? "suspended" : "active",
        accessStatus: member.accessStatus,
        planTier: member.planTier,
      },
      isAdmin: false,
      config,
    });
    if (!evalRes.allowed) {
      res.status(403).json({
        error: evalRes.reason || "Tài khoản chưa được cấp quyền sử dụng tính năng này.",
        code: evalRes.code,
        requiredTier: evalRes.tierRequired,
      });
      return false;
    }
    return true;
  };

  app.get("/api/cf/feature-config", (_req, res) => {
    const config = normalizeFeatureEntitlementConfig(
      edgeStore.featureConfig || DEFAULT_FEATURE_ENTITLEMENTS,
    );
    res.json({ ok: true, config });
  });

  app.put("/api/cf/admin/feature-config", async (req, res) => {
    const tokenCheck = checkLocalAdminToken(req);
    const user = tokenCheck.valid ? null : await verifyBearerUser(req.headers.authorization);
    const isAdmin = tokenCheck.valid || isVerifiedRootAdmin(user);
    if (!isAdmin) {
      res.status(403).json({ error: "Chỉ Quản trị viên mới có quyền cấu hình gói tính năng." });
      return;
    }
    const prev = normalizeFeatureEntitlementConfig(
      edgeStore.featureConfig || DEFAULT_FEATURE_ENTITLEMENTS,
    );
    const normalized = normalizeFeatureEntitlementConfig(req.body || {});
    normalized.version = (prev.version || 1) + 1;
    normalized.updatedAt = new Date().toISOString();
    normalized.updatedBy = user?.email || user?.name || "Admin";
    edgeStore.featureConfig = normalized;
    saveEdgeStore(edgeStore);
    res.json({ ok: true, config: normalized });
  });

  app.get("/api/cf/member/me", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const member = edgeStore.registeredMembers?.[user.uid] || null;
    res.json({ ok: true, member });
  });

  app.post("/api/cf/member/register", async (req, res) => {
    const user = await verifyBearerUser(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Google." });
      return;
    }
    if (!user.emailVerified) {
      res.status(403).json({ error: "Tài khoản Google chưa xác minh email (emailVerified)." });
      return;
    }
    const body = (req.body || {}) as {
      displayName?: string;
      role?: string;
      schoolName?: string;
      gradeOrSubject?: string;
      phone?: string;
      nationalOrTeacherCode?: string;
      verificationDetail?: string;
      turnstileToken?: string;
    };
    const turnstileOk = await verifyTurnstileServer(body.turnstileToken, req.ip);
    if (!turnstileOk) {
      res.status(403).json({ error: "Xác thực chống bot Turnstile chưa đạt. Vui lòng thử lại." });
      return;
    }
    if (!edgeStore.registeredMembers) edgeStore.registeredMembers = {};
    const existing = edgeStore.registeredMembers[user.uid];
    if (existing?.accessStatus === "revoked") {
      res.status(403).json({ error: "Tài khoản này đã bị Quản trị viên thu hồi quyền truy cập." });
      return;
    }

    const role = body.role === "teacher" ? "teacher" : "student";
    const rootAdmin = isRootAdminEmail(user.email);
    const nextAccess = rootAdmin
      ? "approved"
      : existing?.accessStatus === "approved"
        ? "approved"
        : "pending";
    const nextPlan = rootAdmin ? "paid" : existing?.planTier === "paid" ? "paid" : "free";
    const nextIdentity = rootAdmin
      ? "verified"
      : existing?.identityStatus === "verified"
        ? "verified"
        : "pending_review";
    const now = new Date().toISOString();

    edgeStore.registeredMembers[user.uid] = {
      uid: user.uid,
      email: user.email,
      displayName: sanitizePromptText(body.displayName || user.name, 120) || user.name,
      personaMode: role,
      registeredRole: role,
      schoolName: sanitizePromptText(body.schoolName, 160),
      gradeOrSubject: sanitizePromptText(body.gradeOrSubject, 120),
      phone: sanitizePromptText(body.phone, 40),
      verificationDetail: sanitizePromptText(
        `${body.nationalOrTeacherCode ? `[Mã ${body.nationalOrTeacherCode}] ` : ""}${body.verificationDetail || ""}`,
        500,
      ),
      accessStatus: nextAccess,
      planTier: nextPlan,
      identityStatus: nextIdentity,
      registrationCompleted: true,
      approvedBy: existing?.approvedBy,
      approvedAt: existing?.approvedAt,
      updatedAt: now,
    };
    saveEdgeStore(edgeStore);

    res.json({
      ok: true,
      accessStatus: nextAccess,
      planTier: nextPlan,
      identityStatus: nextIdentity,
    });
  });

  app.post("/api/cf/admin/member-access", async (req, res) => {
    const tokenCheck = checkLocalAdminToken(req);
    const user = tokenCheck.valid ? null : await verifyBearerUser(req.headers.authorization);
    const isAdmin = tokenCheck.valid || isVerifiedRootAdmin(user);
    if (!isAdmin) {
      res.status(403).json({ error: "Chỉ Quản trị viên mới có quyền cấp/huỷ truy cập." });
      return;
    }
    const body = (req.body || {}) as {
      targetUid?: string;
      targetName?: string;
      targetEmail?: string;
      accessStatus?: "pending" | "approved" | "revoked";
      planTier?: "free" | "paid";
      identityStatus?: "unverified" | "pending_review" | "verified" | "rejected";
      personaMode?: "student" | "teacher" | "volunteer";
    };
    const targetUid = String(body.targetUid || "").trim();
    if (!targetUid) {
      res.status(400).json({ error: "Thiếu targetUid." });
      return;
    }
    if (!edgeStore.registeredMembers) edgeStore.registeredMembers = {};
    const existing = edgeStore.registeredMembers[targetUid];
    const now = new Date().toISOString();
    const approver = user?.email || user?.name || "Admin";

    edgeStore.registeredMembers[targetUid] = {
      uid: targetUid,
      email: String(body.targetEmail || existing?.email || `${targetUid}@toankhaisang.app`).slice(0, 200),
      displayName: String(body.targetName || existing?.displayName || "Thành viên Khai Sáng").slice(0, 120),
      personaMode: body.personaMode || existing?.personaMode || "student",
      registeredRole:
        body.personaMode === "teacher"
          ? "teacher"
          : existing?.registeredRole || "student",
      schoolName: existing?.schoolName || "",
      gradeOrSubject: existing?.gradeOrSubject || "",
      phone: existing?.phone || "",
      verificationDetail: existing?.verificationDetail || "",
      accessStatus: body.accessStatus || existing?.accessStatus || "approved",
      planTier: body.planTier || existing?.planTier || "free",
      identityStatus: body.identityStatus || existing?.identityStatus || "verified",
      registrationCompleted: existing?.registrationCompleted ?? true,
      approvedBy:
        body.accessStatus === "approved" ? approver : existing?.approvedBy,
      approvedAt:
        body.accessStatus === "approved" ? now : existing?.approvedAt,
      updatedAt: now,
    };
    saveEdgeStore(edgeStore);
    res.json({ ok: true });
  });

  // ===========================================================================
  // AI ENDPOINTS WITH TWO-TIER CACHE & TOKEN OPTIMIZATION
  // ===========================================================================

  // 1. Gia sư AI Socratic RAG 3 Nấc
  app.post("/api/ai-tutor", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("student_ai_socratic_tutor", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-tutor:${rateKey}`, 25)) {
        res.status(429).json({ error: "Bạn đang hỏi quá nhanh. Vui lòng đợi 1 phút rồi thử lại." });
        return;
      }

      const body = (req.body || {}) as AiTutorRequestBody;
      const basePrompt = sanitizePromptText(body.prompt, 4000);
      const followUp = sanitizePromptText(body.followUpMessage, 1500);

      if (!basePrompt && !followUp) {
        res.status(400).json({ error: "Thiếu nội dung câu hỏi hoặc prompt Gia sư AI." });
        return;
      }

      const safeQuestionId = sanitizePromptText(body.question?.id, 120);
      const isInitialHint = !followUp && Boolean(safeQuestionId);
      const cacheKey = crypto
        .createHash("sha256")
        .update(`${safeQuestionId}::${basePrompt}`)
        .digest("hex");

      if (isInitialHint && edgeStore.aiCache[cacheKey]) {
        const hit = edgeStore.aiCache[cacheKey];
        hit.hitCount += 1;
        hit.tokensSaved += 650;
        saveEdgeStore(edgeStore);
        res.json({ reply: sanitizeAiMarkdownOutput(hit.reply) });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = `Bạn là Gia sư Socratic chuyên sâu của nền tảng Toán Khai Sáng (toankhaisang.app).
Nguyên tắc sư phạm BẮT BUỘC:
1. Trả lời bằng tiếng Việt rõ ràng, thân thiện, chuẩn thuật ngữ SGK Việt Nam 2018 (2025–2026).
2. Khi được hỏi gợi ý lần đầu (chưa phải câu hỏi yêu cầu chốt đáp án cuối), hướng dẫn đúng 3 nấc Socratic:
   - Nấc 1 (Nhận diện giả thiết): Chỉ ra từ khóa, dữ kiện quan trọng nhất trong đề bài.
   - Nấc 2 (Câu hỏi gợi mở): Đặt 1–2 câu hỏi dẫn dắt ngắn giúp học sinh tự nhớ lại công thức/định lý của dạng toán.
   - Nấc 3 (Hướng biến đổi & Bẫy phòng thi): Nêu bước biến đổi mấu chốt và cảnh báo bẫy hay sai — KHÔNG tiết lộ thẳng chữ cái đáp án cuối (A/B/C/D) ở lượt gợi ý đầu tiên trừ khi học sinh hỏi tiếp để kiểm tra hoặc yêu cầu chốt đáp án.
3. Ở các lượt hỏi tiếp theo (follow-up), giải đáp trực tiếp vào vướng mắc học sinh vừa nêu, và nếu học sinh đã thử trả lời hoặc yêu cầu chốt thì xác nhận/chữa chi tiết bước tính.
4. Mọi biểu thức toán học PHẢI bọc trong LaTeX inline $...$ hoặc block $$...$$ chuẩn KaTeX (không dùng \\vec{{x}}, luôn dùng \\vec{x}).
${AI_GUARDRAIL_SYSTEM_RULE}`;

      const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
      if (basePrompt) {
        contents.push({
          role: "user",
          parts: [{ text: wrapUntrustedBlock("student_prompt", basePrompt, 4000) }],
        });
      }
      if (Array.isArray(body.conversationHistory)) {
        for (const turn of body.conversationHistory.slice(-10)) {
          const text = sanitizePromptText(turn?.text, 1500);
          if (!text) continue;
          const isModel = turn.role === "assistant";
          contents.push({
            role: isModel ? "model" : "user",
            parts: [{ text: isModel ? text : wrapUntrustedBlock("student_followup", text, 1500) }],
          });
        }
      }
      if (followUp) {
        contents.push({
          role: "user",
          parts: [
            {
              text: `Câu hỏi tiếp theo của học sinh:\n${wrapUntrustedBlock("student_followup", followUp, 1500)}`,
            },
          ],
        });
      }

      const useLite = Boolean(followUp && followUp.length < 180);
      const modelName = useLite ? "gemini-3.1-flash-lite" : "gemini-4-hydrogen";
      const thinkingLevel = useLite ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
      const wantsStream =
        Boolean((req.body as { stream?: boolean })?.stream) ||
        String(req.headers.accept || "").includes("text/event-stream");

      if (wantsStream) {
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");

        const streamResp = await ai.models.generateContentStream({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel },
          },
        });

        let fullText = "";
        for await (const chunk of streamResp) {
          const delta = chunk.text || "";
          if (delta) {
            fullText += delta;
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        }
        const trimmed = sanitizeAiMarkdownOutput(fullText);
        if (isInitialHint && trimmed) {
          edgeStore.aiCache[cacheKey] = {
            reply: trimmed,
            model: modelName,
            hitCount: 1,
            tokensSaved: 0,
            createdAt: new Date().toISOString(),
          };
          saveEdgeStore(edgeStore);
        }
        res.write(`data: ${JSON.stringify({ done: true, reply: trimmed })}\n\n`);
        res.end();
        return;
      }

      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
        },
      });

      const replyText = sanitizeAiMarkdownOutput(response.text || "");
      if (!replyText) {
        res.status(502).json({ error: "Gia sư AI chưa trả về nội dung hợp lệ." });
        return;
      }

      if (isInitialHint) {
        edgeStore.aiCache[cacheKey] = {
          reply: replyText,
          model: modelName,
          hitCount: 1,
          tokensSaved: 0,
          createdAt: new Date().toISOString(),
        };
        saveEdgeStore(edgeStore);
      }

      res.json({ reply: replyText });
    } catch (error) {
      console.error("[/api/ai-tutor] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi máy chủ Gia sư AI.";
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      } else {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  // 2. Xưởng Biên Soạn: Tái tạo / Biến đổi tham số / Phối trộn liên chủ đề câu hỏi
  app.post("/api/ai-remix-question", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("teacher_ai_remix", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-remix:${rateKey}`, 15)) {
        res.status(429).json({ error: "Vượt giới hạn tốc độ biên soạn AI trong phút." });
        return;
      }

      const body = (req.body || {}) as AiRemixRequestBody;
      const sourceContent = sanitizePromptText(body.sourceQuestion?.content, 4000);
      if (!sourceContent) {
        res.status(400).json({ error: "Thiếu nội dung câu hỏi gốc để tái tạo." });
        return;
      }

      const ai = getGeminiClient();
      const targetFormat = sanitizePromptText(body.targetFormat || body.sourceQuestion.format || "mcq", 32);
      const targetDifficulty = sanitizePromptText(body.targetDifficulty || body.sourceQuestion.difficulty || "van_dung", 32);
      const secondTopic = sanitizePromptText(body.secondTopic, 160);
      const teacherNote = sanitizePromptText(body.teacherNote, 1000);

      const modeInstruction =
        body.remixMode === "cross_topic_synthesis"
          ? `PHỐI TRỘN LIÊN CHỦ ĐỀ: Kết hợp dạng toán gốc ("${sanitizePromptText(body.sourceQuestion.questionCategory || body.sourceQuestion.topic || "", 120)}") với chủ đề thứ hai: "${secondTopic || "Cực trị / Xác suất"}", tạo ra câu hỏi mới có tính tích hợp liên chuyên đề chuẩn cấu trúc Bộ GD&ĐT 2025-2026.`
          : body.remixMode === "format_transform"
            ? `CHUYỂN ĐỔI ĐỊNH DẠNG: Chuyển đổi bài toán gốc sang định dạng "${targetFormat}" (nếu là true_false phải có đủ 4 mệnh đề a, b, c, d có đúng và có sai; nếu là short_answer thì đáp số là số nguyên hoặc số thập phân gọn tối đa 4 ký tự).`
            : `TÁI TẠO BIẾN THỂ MỚI: Thay đổi số liệu, hàm số hoặc ngữ cảnh thực tế nhưng giữ nguyên bản chất phương pháp giải để chống học vẹt.`;

      const prompt = `Bạn là Chuyên gia Khảo thí Biên soạn Đề thi Toán Khai Sáng (chương trình GDPT 2018, cấu trúc 2025–2026).
Hãy tạo 1 câu hỏi MỚI hoàn toàn chính xác về mặt toán học/khoa học từ câu hỏi gốc dưới đây.

NHIỆM VỤ: ${modeInstruction}
Định dạng đầu ra yêu cầu: "${targetFormat}"
Mức độ Bloom mục tiêu: "${targetDifficulty}"
${teacherNote ? `Yêu cầu bổ sung của Giáo viên:\n${wrapUntrustedBlock("teacher_note", teacherNote, 1000)}` : ""}

CÂU HỎI GỐC (${sanitizePromptText(body.sourceQuestion.subjectId, 32)} | ${sanitizePromptText(body.sourceQuestion.grade || "GRADE_12", 32)}):
${wrapUntrustedBlock("source_question", sourceContent, 4000)}
Lời giải gốc tham khảo:
${wrapUntrustedBlock("source_explanation", body.sourceQuestion.explanation || "", 4000)}

QUY TẮC BẮT BUỘC:
1. Tất cả công thức toán học viết bằng LaTeX inline $...$ chuẩn KaTeX (ví dụ $\\vec{u}$, $\\dfrac{a}{b}$).
2. Kiểm tra lại phép tính ít nhất 2 lần để đáp án đúng khớp 100% với lời giải 4 bước.
3. Nếu format="mcq": phải có đúng 4 options (id: "A","B","C","D") và correctOptionId thuộc A/B/C/D.
4. Nếu format="true_false": phải có đúng 4 statements (id: "a","b","c","d") với isTrue (boolean) và explanation ngắn gọn cho từng ý.
5. Nếu format="short_answer": phải có shortAnswerValue (chuỗi số ngắn gọn, ví dụ "12.5" hoặc "-4").`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction: `Chuyên gia Khảo thí Toán Khai Sáng.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              content: { type: Type.STRING },
              questionCategory: { type: Type.STRING },
              crossTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              options: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ["id", "text"],
                },
              },
              correctOptionId: { type: Type.STRING },
              statements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    text: { type: Type.STRING },
                    isTrue: { type: Type.BOOLEAN },
                    explanation: { type: Type.STRING },
                  },
                  required: ["id", "text", "isTrue"],
                },
              },
              shortAnswerValue: { type: Type.STRING },
              structuredExplanation: {
                type: Type.OBJECT,
                properties: {
                  givenInfo: { type: Type.STRING },
                  conceptHint: { type: Type.STRING },
                  stepByStep: { type: Type.STRING },
                  commonTrap: { type: Type.STRING },
                },
                required: ["givenInfo", "conceptHint", "stepByStep", "commonTrap"],
              },
            },
            required: ["content", "questionCategory", "crossTopics", "structuredExplanation"],
          },
        },
      });

      const parsed = sanitizeAiStructuredValue(JSON.parse(response.text || "{}"));
      res.json({ remixedQuestion: parsed });
    } catch (error) {
      console.error("[/api/ai-remix-question] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi tái tạo câu hỏi bằng AI.";
      res.status(500).json({ error: message });
    }
  });

  // 3. Chấm điểm tự động bằng AI (Pre-filtered + Validated)
  app.post("/api/ai-grade-submission", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("teacher_ai_grading", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-grade:${rateKey}`, 20)) {
        res.status(429).json({ error: "Vượt giới hạn tốc độ chấm bài AI trong phút." });
        return;
      }

      const body = (req.body || {}) as AiGradeRequestBody;
      if (!Array.isArray(body.questionsSummary) || body.questionsSummary.length === 0) {
        res.status(400).json({ error: "Thiếu dữ liệu bài làm để AI chấm điểm." });
        return;
      }

      const wrongOrOpenItems = body.questionsSummary.slice(0, 60).filter((item) => {
        const stu = String(item.studentAnswer || "").trim().replace(",", ".").toLowerCase();
        const can = String(item.canonicalAnswer || "").trim().replace(",", ".").toLowerCase();
        return !stu || !can || stu !== can;
      });
      const itemsForAi =
        wrongOrOpenItems.length > 0 ? wrongOrOpenItems.slice(0, 12) : body.questionsSummary.slice(0, 3);

      const ai = getGeminiClient();
      const summaryText = itemsForAi
        .map(
          (item) =>
            `Câu ${Number(item.index) || 1}: ${sanitizePromptText(item.content, 1000)}\n- Bài làm học sinh: ${wrapUntrustedBlock("student_answer", item.studentAnswer || "Chưa trả lời", 500)}\n- Đáp án chuẩn: ${sanitizePromptText(item.canonicalAnswer, 300)}\n- Lời giải chuẩn: ${sanitizePromptText(item.canonicalExplanation, 1000)}`,
        )
        .join("\n\n");

      const safeAutoScore = Math.min(10, Math.max(0, Number(body.autoScore10 || 0) || 0));
      const prompt = `Bạn là Trợ lý Chấm bài Học thuật của thầy cô trên Toán Khai Sáng.
Hãy đánh giá bài làm "${sanitizePromptText(body.assignmentTitle, 200)}" của học sinh "${sanitizePromptText(body.studentName, 120)}" dựa TUYỆT ĐỐI vào Kho Đáp án Chuẩn đã được giáo viên phê duyệt dưới đây.

Điểm trắc nghiệm máy đã chấm: ${safeAutoScore}/10 (Tổng ${body.questionsSummary.length} câu, trong đó ${wrongOrOpenItems.length} câu cần phân tích lỗi/tự luận).
Bài giải trình bày / giải thích tự luận thêm của học sinh:
${wrapUntrustedBlock("student_essay", body.essayExplanation || "(Học sinh không ghi thêm bài giải tự luận)", 4000)}

CÁC CÂU CẦN PHÂN TÍCH & ĐÁP ÁN CHUẨN THẦY DUYỆT:
${summaryText}

Hãy chấm điểm gợi ý (aiScore10 từ 0 đến 10), chỉ ra rõ điểm mạnh, lỗi sai tư duy cần khắc phục và lời khuyên bước tiếp theo. Mọi công thức toán viết bằng LaTeX $...$.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction: `Trợ lý Chấm bài Học thuật. Chấm điểm khách quan đúng đáp án chuẩn.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiScore10: { type: Type.NUMBER },
              feedbackMarkdown: { type: Type.STRING },
            },
            required: ["aiScore10", "feedbackMarkdown"],
          },
        },
      });

      const parsed = validateAiGradeResult(JSON.parse(response.text || "{}"), safeAutoScore);
      res.json(parsed);
    } catch (error) {
      console.error("[/api/ai-grade-submission] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi AI chấm bài.";
      res.status(500).json({ error: message });
    }
  });

  // 3b. Chấm điểm đối chiếu Đáp án Thầy/Cô vs AI + Lời khen & Động viên cho bài luyện tập
  app.post("/api/ai-grade-practice", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("student_ai_dual_grade", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-practice-grade:${rateKey}`, 20)) {
        res.status(429).json({ error: "Vượt giới hạn tốc độ chấm bài AI trong phút." });
        return;
      }

      const body = (req.body || {}) as {
        examTitle?: string;
        subjectName?: string;
        studentName?: string;
        mode?: string;
        teacherScore10?: number;
        totalQuestions?: number;
        totalPointsEarned?: number;
        partStats?: {
          mcqCorrect?: number;
          mcqTotal?: number;
          tfPoints?: number;
          tfTotal?: number;
          shortCorrect?: number;
          shortTotal?: number;
        };
        questionsSummary?: Array<{
          index: number;
          format?: string;
          topic?: string;
          content: string;
          studentAnswer: string;
          teacherKey: string;
          teacherPoints?: number;
          explanation?: string;
        }>;
      };

      if (!Array.isArray(body.questionsSummary) || body.questionsSummary.length === 0) {
        res.status(400).json({ error: "Thiếu dữ liệu bài làm để AI chấm điểm." });
        return;
      }

      const safeTeacherScore = Math.min(10, Math.max(0, Number(body.teacherScore10 || 0) || 0));
      const totalQuestions = Math.max(
        1,
        Math.min(100, Number(body.totalQuestions || body.questionsSummary.length) || 1),
      );
      const summaryItems = body.questionsSummary.slice(0, 30);
      const formattedItems = summaryItems
        .map(
          (item) =>
            `Câu ${Number(item.index) || 1} [${sanitizePromptText(item.format || "mcq", 20)} | ${sanitizePromptText(item.topic || "Tổng hợp", 100)}]: ${sanitizePromptText(item.content, 650)}\n- Học sinh trả lời: ${wrapUntrustedBlock("student_answer", item.studentAnswer || "Chưa trả lời", 300)}\n- Đáp án chuẩn Thầy/Cô: ${sanitizePromptText(item.teacherKey, 200)} (Điểm quy chuẩn: ${Number(item.teacherPoints || 0)}/1)\n- Lời giải chuẩn: ${sanitizePromptText(item.explanation || "", 450)}`,
        )
        .join("\n\n");

      const ps = body.partStats || {};
      const ai = getGeminiClient();
      const prompt = `Bạn là Hội đồng Giám khảo AI thân thiện, chuẩn mực của Toán Khai Sáng.
Hãy thực hiện ĐÁNH GIÁ ĐỘC LẬP bài luyện tập "${sanitizePromptText(body.examTitle, 200)}" (Môn: ${sanitizePromptText(body.subjectName || "Toán học", 80)}, Chế độ: ${sanitizePromptText(body.mode || "topic", 40)}) của học sinh "${sanitizePromptText(body.studentName || "Học viên", 120)}".

THỐNG KÊ CHẤM THEO ĐÁP ÁN CHUẨN HÓA CỦA THẦY/CÔ:
- Điểm chuẩn hóa Thầy/Cô: ${safeTeacherScore.toFixed(1)}/10 (${Number(body.totalPointsEarned || 0).toFixed(2)}/${totalQuestions} điểm câu)
- Phần I (MCQ): ${Number(ps.mcqCorrect || 0)}/${Number(ps.mcqTotal || 0)} câu đúng
- Phần II (Đúng/Sai): ${Number(ps.tfPoints || 0).toFixed(2)}/${Number(ps.tfTotal || 0)} điểm
- Phần III (Trả lời ngắn): ${Number(ps.shortCorrect || 0)}/${Number(ps.shortTotal || 0)} câu đúng

CHI TIẾT BÀI LÀM (${summaryItems.length}/${totalQuestions} câu):
${formattedItems}

YÊU CẦU CHẤM ĐIỂM & ĐỐI CHIẾU:
1. Chấm điểm AI độc lập (aiScore10 từ 0.0 đến 10.0, làm tròn 1 chữ số thập phân) dựa trên tính chính xác từng câu, mức độ hiểu bản chất (ví dụ viết đáp án tương đương như dấu phẩy/dấu chấm hoặc đúng nhiều ý Đúng/Sai). Nếu hoàn toàn khớp quy tắc chấm chuẩn, aiScore10 nên sát hoặc bằng ${safeTeacherScore.toFixed(1)}.
2. Viết agreementSummary (2-3 câu ngắn gọn tiếng Việt) so sánh kết quả AI chấm với điểm Đáp án chuẩn hóa của Thầy/Cô (${safeTeacherScore.toFixed(1)}/10), chỉ rõ điểm khớp hoặc lý do chênh lệch nhẹ nếu có.
3. Viết praiseMessage: lời khen ngợi chân thành, cụ thể về những điểm học sinh làm tốt trong bài này.
4. Viết encouragementMessage: lời động viên ấm áp, truyền cảm hứng tiếp tục cố gắng.
5. Viết studyNextStep: 1 gợi ý ôn tập trọng tâm tiếp theo.
6. questionHighlights: tối đa 5 câu tiêu biểu (câu làm sai, câu đúng một phần Đúng/Sai hoặc câu khó làm tốt) với index, status ("aligned" | "partial_credit" | "needs_review"), note ngắn gọn.
Dùng LaTeX $...$ nếu có công thức toán.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction: `Giám khảo AI Toán Khai Sáng. Chấm điểm công tâm, so sánh rõ với đáp án chuẩn thầy cô, luôn kèm lời khen ngợi và động viên tích cực.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiScore10: { type: Type.NUMBER },
              agreementSummary: { type: Type.STRING },
              praiseMessage: { type: Type.STRING },
              encouragementMessage: { type: Type.STRING },
              studyNextStep: { type: Type.STRING },
              questionHighlights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.NUMBER },
                    status: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                  required: ["index", "status", "note"],
                },
              },
            },
            required: ["aiScore10", "agreementSummary", "praiseMessage", "encouragementMessage"],
          },
        },
      });

      const parsed = validateAiPracticeGradeResult(JSON.parse(response.text || "{}"), safeTeacherScore);
      res.json(parsed);
    } catch (error) {
      console.error("[/api/ai-grade-practice] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi AI chấm điểm bài luyện tập.";
      res.status(502).json({ error: message });
    }
  });

  // 4. Cổng gửi báo cáo Phụ huynh
  app.post("/api/parent-report/dispatch", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`parent-dispatch:${rateKey}`, 10)) {
        res.status(429).json({ error: "Gửi phiếu liên lạc quá nhanh. Vui lòng đợi 1 phút." });
        return;
      }

      const body = (req.body || {}) as ParentDispatchRequestBody;
      const studentName = sanitizeSingleLineHeaderText(body.studentName, 120);
      const classroomName = sanitizeSingleLineHeaderText(body.classroomName, 120);
      if (!body.reportId || !studentName) {
        res.status(400).json({ error: "Thiếu thông tin phiếu báo cáo học sinh." });
        return;
      }

      const parentEmail = String(body.parentEmail || "").trim();
      if (parentEmail && !isValidEmailAddress(parentEmail)) {
        res.status(400).json({ error: "Địa chỉ email phụ huynh không hợp lệ." });
        return;
      }
      const safeReportUrl = isSafeHttpOrRelativeUrl(body.reportUrl)
        ? String(body.reportUrl).trim()
        : "";
      const avgScore10 = Math.min(10, Math.max(0, Number(body.avgScore10 || 0) || 0));
      const strengths = sanitizePromptText(body.strengths, 1000);
      const weaknesses = sanitizePromptText(body.weaknesses, 1000);
      const teacherComment = sanitizePromptText(body.teacherComment, 3000);

      const subject = sanitizeSingleLineHeaderText(
        `[Toán Khai Sáng] Phiếu đánh giá học tập của em ${studentName}${classroomName ? ` - ${classroomName}` : ""}`,
        180,
      );
      const messageText = `Kính gửi Phụ huynh em ${studentName}${classroomName ? ` (${classroomName})` : ""},\n• Điểm trung bình hiện tại: ${avgScore10}/10\n${strengths ? `• Điểm mạnh: ${strengths}\n` : ""}${weaknesses ? `• Cần rèn thêm: ${weaknesses}\n` : ""}• Nhận xét của Thầy/Cô: ${teacherComment}\n${safeReportUrl ? `• Xem phiếu chi tiết tại: ${safeReportUrl}` : ""}`;

      let emailDispatched = false;
      const resendKey = process.env.RESEND_API_KEY;
      const resendFrom = process.env.RESEND_FROM_EMAIL;
      if (resendKey && resendFrom && parentEmail && isValidEmailAddress(parentEmail)) {
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [parentEmail],
            subject,
            text: messageText,
          }),
        });
        emailDispatched = resp.ok;
      }

      const mailtoUrl = `mailto:${encodeURIComponent(parentEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;

      res.json({
        emailDispatched,
        mailtoUrl,
        zaloMessage: messageText,
        messengerMessage: messageText,
      });
    } catch (error) {
      console.error("[/api/parent-report/dispatch] Error:", error);
      res.status(500).json({ error: "Không thể khởi tạo gói tin báo cáo phụ huynh." });
    }
  });

  // 5. AI Soạn Giáo Án Chuẩn Công Văn 5512 (Phụ lục IV)
  app.post("/api/ai-lesson-plan", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("teacher_ai_lesson_5512", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-lesson:${rateKey}`, 10)) {
        res.status(429).json({ error: "Vượt giới hạn tốc độ soạn giáo án AI trong phút." });
        return;
      }

      const body = (req.body || {}) as {
        subjectName?: string;
        gradeLevel?: string;
        textbookSeries?: string;
        lessonTitle?: string;
        durationPeriods?: number;
        teacherNote?: string;
      };
      const lessonTitle = sanitizePromptText(body.lessonTitle, 200);
      if (!lessonTitle) {
        res.status(400).json({ error: "Vui lòng nhập Tên bài học để AI soạn giáo án CV 5512." });
        return;
      }
      const subjectName = sanitizePromptText(body.subjectName || "Toán học", 80) || "Toán học";
      const gradeLevel = sanitizePromptText(body.gradeLevel || "Lớp 12", 40) || "Lớp 12";
      const textbookSeries = sanitizePromptText(body.textbookSeries || "Kết nối tri thức với cuộc sống", 120) || "Kết nối tri thức với cuộc sống";
      const durationPeriods = Math.max(1, Math.min(6, Number(body.durationPeriods || 2) || 2));
      const teacherNote = sanitizePromptText(body.teacherNote, 1000);

      const cacheKey = crypto
        .createHash("sha256")
        .update(
          `cv5512::${subjectName.toLowerCase()}::${gradeLevel.toLowerCase()}::${textbookSeries.toLowerCase()}::${lessonTitle.toLowerCase()}::${durationPeriods}::${teacherNote.toLowerCase()}`,
        )
        .digest("hex");

      const cachedEntry = edgeStore.aiCache[cacheKey];
      if (cachedEntry) {
        cachedEntry.hitCount += 1;
        cachedEntry.tokensSaved += 1800;
        saveEdgeStore(edgeStore);
        const parsedCached = sanitizeAiStructuredValue(
          JSON.parse(cachedEntry.reply) as Record<string, unknown>,
        );
        res.json({
          lessonPlan: {
            ...parsedCached,
            subjectName,
            gradeLevel,
            textbookSeries,
            lessonTitle,
            durationPeriods,
          },
        });
        return;
      }

      const ai = getGeminiClient();
      const prompt = `Bạn là Chuyên gia Sư phạm & Tổ trưởng Chuyên môn tại Việt Nam.
Hãy soạn KẾ HOẠCH BÀI DẠY (Giáo án) chuẩn **Phụ lục IV - Công văn 5512/BGDĐT-GDTrH** (chỉ tập trung nội dung giảng dạy cốt lõi cho giáo viên đứng lớp, ngắn gọn, thực chiến, dùng được ngay, không rườm rà thủ tục hành chính).

THÔNG TIN BÀI DẠY:
- Môn học: ${subjectName}
- Khối lớp: ${gradeLevel}
- Bộ sách giáo khoa (GDPT 2018): ${textbookSeries}
- Tên bài học: ${lessonTitle}
- Thời lượng: ${durationPeriods} tiết (${durationPeriods * 45} phút)
${teacherNote ? `- Lưu ý thêm của giáo viên:\n${wrapUntrustedBlock("teacher_note", teacherNote, 1000)}` : ""}

YÊU CẦU ĐẦU RA CHUẨN MỰC:
1. Phần Mục tiêu gồm 3 ý tách bạch: Kiến thức, Năng lực (năng lực đặc thù + năng lực chung), Phẩm chất.
2. Phần Thiết bị dạy học & học liệu (ngắn gọn, thực tế).
3. Tiến trình dạy học đúng **4 Hoạt động CV 5512**:
   - Hoạt động 1: Khởi động / Mở đầu (tình huống thực tiễn gợi hứng thú)
   - Hoạt động 2: Hình thành kiến thức mới (khám phá khái niệm/định lý/công thức)
   - Hoạt động 3: Luyện tập (ví dụ + bài tập vận dụng tại lớp)
   - Hoạt động 4: Vận dụng & Mở rộng (bài toán thực tế / tự học)
   Mỗi hoạt động gồm: mục tiêu, nội dung nhiệm vụ, sản phẩm dự kiến và tổ chức thực hiện (giao việc - thực hiện - báo cáo - kết luận).
4. Phần Dặn dò / Hướng dẫn tự học về nhà.
5. Tạo kèm đúng **3 câu hỏi trắc nghiệm 4 lựa chọn** bám sát bài học vừa soạn (quickQuizSeeds) để giáo viên bấm 1 chạm chuyển ngay thành Đề kiểm tra 15 phút / CBT giao lớp.
6. Công thức toán/khoa học viết bằng LaTeX inline $...$ chuẩn KaTeX.`;

      const stageSchema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          durationMin: { type: Type.NUMBER },
          goal: { type: Type.STRING },
          content: { type: Type.STRING },
          expectedProduct: { type: Type.STRING },
          organization: { type: Type.STRING },
        },
        required: ["title", "durationMin", "goal", "content", "expectedProduct", "organization"],
      };

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction: `Chuyên gia Sư phạm CV 5512.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              objectives: {
                type: Type.OBJECT,
                properties: {
                  knowledge: { type: Type.STRING },
                  competencies: { type: Type.STRING },
                  qualities: { type: Type.STRING },
                },
                required: ["knowledge", "competencies", "qualities"],
              },
              equipment: { type: Type.STRING },
              activities: {
                type: Type.OBJECT,
                properties: {
                  khoiDong: stageSchema,
                  hinhThanhKienThuc: stageSchema,
                  luyenTap: stageSchema,
                  vanDung: stageSchema,
                },
                required: ["khoiDong", "hinhThanhKienThuc", "luyenTap", "vanDung"],
              },
              homework: { type: Type.STRING },
              quickQuizSeeds: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    content: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ["id", "text"],
                      },
                    },
                    correctOptionId: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["content", "options", "correctOptionId", "explanation"],
                },
              },
            },
            required: ["objectives", "equipment", "activities", "homework", "quickQuizSeeds"],
          },
        },
      });

      const parsed = sanitizeAiStructuredValue(
        JSON.parse((response.text || "").trim() || "{}") as Record<string, unknown>,
      );
      edgeStore.aiCache[cacheKey] = {
        reply: JSON.stringify(parsed),
        model: "gemini-4-hydrogen",
        hitCount: 1,
        tokensSaved: 0,
        createdAt: new Date().toISOString(),
      };
      saveEdgeStore(edgeStore);

      res.json({
        lessonPlan: {
          ...parsed,
          subjectName,
          gradeLevel,
          textbookSeries,
          lessonTitle,
          durationPeriods,
        },
      });
    } catch (error) {
      console.error("[/api/ai-lesson-plan] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi AI soạn giáo án CV 5512.";
      res.status(500).json({ error: message });
    }
  });

  // 6. AI Tổng Hợp Báo Cáo BGH / Tổ Chuyên Môn / Biên Bản Họp Phụ Huynh
  app.post("/api/ai-admin-report", async (req, res) => {
    try {
      const user = await verifyBearerUser(req.headers.authorization);
      if (!enforceExpressFeatureAccess("teacher_ai_admin_report", req, user, res)) {
        return;
      }
      const rateKey = user?.uid || req.ip || "anon";
      if (!checkRateLimit(`ai-report:${rateKey}`, 10)) {
        res.status(429).json({ error: "Vượt giới hạn tốc độ tổng hợp báo cáo AI trong phút." });
        return;
      }

      const cleanInput = sanitizeAdminReportInput(req.body);
      const { reportType, classroomName, academicYear, semester, teacherName, stats, teacherNotes } =
        cleanInput;

      const cacheKey = crypto
        .createHash("sha256")
        .update(
          `report::${reportType}::${classroomName}::${academicYear}::${semester}::${JSON.stringify(stats)}::${teacherNotes}`,
        )
        .digest("hex");

      const hit = edgeStore.aiCache[cacheKey];
      if (hit) {
        hit.hitCount += 1;
        hit.tokensSaved += 900;
        saveEdgeStore(edgeStore);
        const parsed = sanitizeAiStructuredValue(
          JSON.parse(hit.reply) as Record<string, unknown>,
        );
        res.json({ report: parsed });
        return;
      }

      const ai = getGeminiClient();
      const reportTypeTitle =
        reportType === "ban_giam_hieu_ky"
          ? "BÁO CÁO CHẤT LƯỢNG GIẢNG DẠY GỬI BAN GIÁM HIỆU (Theo TT 22/2021 & TT 89/2026)"
          : reportType === "bien_ban_hop_phu_huynh"
            ? "BIÊN BẢN & THÔNG BÁO SƠ KẾT GỬI PHỤ HUYNH HỌC SINH"
            : "BÁO CÁO SINH HOẠT TỔ CHUYÊN MÔN HÀNG TUẦN";

      const prompt = `Bạn là Thư ký Tổ Chuyên môn & Trợ lý Hành chính Giáo dục chuẩn Việt Nam.
Hãy viết nhanh, súc tích, chuẩn văn phong hành chính giáo dục Việt Nam tài liệu: **${reportTypeTitle}**.

DỮ LIỆU THỰC TẾ ĐO ĐƯỢC TỪ LỚP HỌC:
- Lớp: ${classroomName} | Năm học: ${academicYear} | Học kỳ: ${semester}
- Giáo viên phụ trách: ${teacherName}
- Sĩ số lớp: ${stats.totalStudents} | Lượt bài đã chấm/nộp: ${stats.submittedCount}
- Điểm trung bình hiện tại: ${stats.avgScore10}/10
- Phân loại mức độ (TT 22 / TT 27): Tốt: ${stats.excellentCount} | Khá: ${stats.goodCount} | Đạt: ${stats.passCount} | Chưa đạt (cần phụ đạo): ${stats.failCount}
- Chủ đề / Dạng bài học sinh hay sai nhất: ${stats.weakTopics.join(", ") || "Chưa ghi nhận lỗ hổng lớn"}
${teacherNotes ? `- Ghi chú riêng của thầy/cô:\n${wrapUntrustedBlock("teacher_notes", teacherNotes, 1200)}` : ""}

YÊU CẦU:
- Không bịa đặt số liệu ngoài dữ liệu đã cung cấp.
- Xuất kèm 1 đoạn tin nhắn ngắn gọn thân thiện (parentBroadcastMessage) để giáo viên copy gửi thẳng vào nhóm Zalo/Classroom cho Phụ huynh hoặc Tổ trưởng.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: prompt,
        config: {
          systemInstruction: `Thư ký Tổ Chuyên môn.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              periodLabel: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              metricsHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
              weakTopicsAnalysis: { type: Type.STRING },
              actionPlan: { type: Type.STRING },
              parentBroadcastMessage: { type: Type.STRING },
            },
            required: [
              "title",
              "periodLabel",
              "executiveSummary",
              "metricsHighlights",
              "weakTopicsAnalysis",
              "actionPlan",
              "parentBroadcastMessage",
            ],
          },
        },
      });

      const parsed = sanitizeAiStructuredValue(
        JSON.parse((response.text || "").trim() || "{}") as Record<string, unknown>,
      );
      edgeStore.aiCache[cacheKey] = {
        reply: JSON.stringify(parsed),
        model: "gemini-3.1-flash-lite",
        hitCount: 1,
        tokensSaved: 0,
        createdAt: new Date().toISOString(),
      };
      saveEdgeStore(edgeStore);

      res.json({
        report: {
          ...parsed,
          reportType,
          classroomName,
        },
      });
    } catch (error) {
      console.error("[/api/ai-admin-report] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi AI tổng hợp báo cáo.";
      res.status(500).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    // Serve a WebSocket-free @vite/client shim because AI Studio / Cloud Run preview
    // runs with HMR disabled and rejects WebSocket upgrades to Vite HMR.
    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript");
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export class ErrorOverlay extends HTMLElement {
  close() { this.remove(); }
}
`);
    });

    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Toán Khai Sáng server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
