/**
 * Toán Khai Sáng — Cloudflare Workers Unified Edge Gateway
 * Pure Web Standard Runtime (D1 + KV + R2 + Assets SPA + Gemini REST + WebCrypto Auth).
 * Deploy: `npm run build && npx wrangler deploy`
 */

// =============================================================================
// 1. CLOUDFLARE EDGE BINDING TYPES (Self-contained, zero external type deps)
// =============================================================================

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: Record<string, unknown>;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  run<T = unknown>(): Promise<D1Result<T>>;
  all<T = unknown>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface KVNamespace {
  get(key: string, type?: "text"): Promise<string | null>;
  get<T = unknown>(key: string, type: "json"): Promise<T | null>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView,
    options?: { expirationTtl?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface R2ObjectBody {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
  body: ReadableStream<Uint8Array>;
  writeHttpMetadata?: (headers: Headers) => void;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<{ key: string; size: number } | null>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  R2: R2Bucket;
  ASSETS?: Fetcher;
  ADMIN_TOKEN?: string;
  GEMINI_API_KEY?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  EMBED_SIGNING_SECRET?: string;
  GOOGLE_FIREBASE_PROJECT_ID?: string;
  ALLOWED_ORIGINS?: string;
  R2_PUBLIC_BASE_URL?: string;
}

// =============================================================================
// 2. SECURITY, CORS, CRYPTO & AUTH MIDDLEWARE HELPERS
// =============================================================================

const ROOT_ADMIN_EMAIL = "toankhaisangadmin@gmail.com";
const DEFAULT_FIREBASE_PROJECT_ID = "gen-lang-client-0581314937";
const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const JWKS_CACHE_KEY = "auth:firebase_jwks_v1";
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface JwkEntry {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

interface AuthContext {
  isAdminToken: boolean;
  firebaseUser: VerifiedFirebaseUser | null;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractBearerToken(authHeader: string | null): string {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return "";
  return authHeader.slice(7).trim();
}

function isSafeHttpsExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "::1" ||
      h === "[::1]" ||
      h.startsWith("127.") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      h.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("fe80")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Webhook-Signature",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
  if (
    origin &&
    (allowed.includes(origin) ||
      origin.endsWith(".run.app") ||
      origin.endsWith(".workers.dev") ||
      origin.endsWith(".pages.dev"))
  ) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders,
      ...(extraHeaders || {}),
    },
  });
}

async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function loadFirebaseJwks(kv: KVNamespace): Promise<JwkEntry[]> {
  try {
    const cached = await kv.get<{ keys: JwkEntry[] }>(JWKS_CACHE_KEY, "json");
    if (cached?.keys?.length) return cached.keys;
  } catch {
    // KV cache miss
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error("Không thể tải khóa công khai xác thực Google.");
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = data.keys || [];
  if (keys.length > 0) {
    await kv.put(JWKS_CACHE_KEY, JSON.stringify({ keys }), { expirationTtl: 3600 });
  }
  return keys;
}

async function verifyFirebaseBearerToken(
  token: string,
  projectId: string,
  kv: KVNamespace,
): Promise<VerifiedFirebaseUser | null> {
  if (!token) return null;
  const segments = token.split(".");
  if (segments.length !== 3) return null;

  try {
    const header = decodeJwtPart<{ kid?: string; alg?: string }>(segments[0]);
    const payload = decodeJwtPart<{
      sub?: string;
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    }>(segments[1]);

    if (header.alg !== "RS256" || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || payload.exp <= nowSec) return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;

    const keys = await loadFirebaseJwks(kv);
    const matchingKey = keys.find((k) => k.kid === header.kid);
    if (!matchingKey) return null;

    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      matchingKey as unknown as JsonWebKey,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );

    const signedBytes = new TextEncoder().encode(`${segments[0]}.${segments[1]}`);
    const signatureBytes = base64UrlToUint8Array(segments[2]);
    const isValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      signatureBytes.buffer as ArrayBuffer,
      signedBytes.buffer as ArrayBuffer,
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

async function signHmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyHmacSha256Hex(
  secret: string,
  message: string,
  expectedHex: string,
): Promise<boolean> {
  const computed = await signHmacSha256Hex(secret, message);
  return timingSafeEqualStr(computed, expectedHex);
}

async function authenticateRequest(request: Request, env: Env): Promise<AuthContext> {
  const token = extractBearerToken(request.headers.get("Authorization"));
  if (!token) {
    return { isAdminToken: false, firebaseUser: null };
  }
  const configuredAdminToken = (env.ADMIN_TOKEN || "").trim();
  const isAdminToken =
    configuredAdminToken.length > 0 && timingSafeEqualStr(token, configuredAdminToken);
  if (isAdminToken) {
    return {
      isAdminToken: true,
      firebaseUser: {
        uid: "edge-admin-token",
        email: ROOT_ADMIN_EMAIL,
        emailVerified: true,
        name: "Quản trị viên Edge",
      },
    };
  }
  const projectId = env.GOOGLE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
  const firebaseUser = await verifyFirebaseBearerToken(token, projectId, env.KV);
  return { isAdminToken: false, firebaseUser };
}

async function isAdminAuthorized(env: Env, authCtx: AuthContext): Promise<boolean> {
  if (authCtx.isAdminToken) return true;
  const user = authCtx.firebaseUser;
  if (!user || !user.emailVerified) return false;
  if (user.email === ROOT_ADMIN_EMAIL) return true;
  const row = await env.DB.prepare("SELECT is_admin FROM users WHERE uid = ?")
    .bind(user.uid)
    .first<{ is_admin: number }>();
  return Boolean(row?.is_admin === 1);
}

/**
 * Central middleware protecting all mutating routes (POST, PUT, DELETE, /api/upload).
 * Enforces Authorization: Bearer <ADMIN_TOKEN> for strict admin/upload endpoints
 * and authenticated Bearer token (ADMIN_TOKEN or verified Firebase JWT) for interactive routes.
 */
function requireMutationAuth(
  pathname: string,
  method: string,
  authCtx: AuthContext,
  env: Env,
  cors: Record<string, string>,
): Response | null {
  const isMutation =
    method === "POST" || method === "PUT" || method === "DELETE" || pathname === "/api/upload";
  if (!isMutation) return null;

  // Webhook endpoint uses HMAC X-Webhook-Signature verification inside handler;
  // Auth verify endpoint performs its own explicit ADMIN_TOKEN verification.
  if (pathname === "/api/cf/webhooks/vietqr" || pathname === "/api/auth/verify") return null;

  // Strict ADMIN_TOKEN enforcement for R2 file upload/delete and D1 /api/items CRUD
  if (
    pathname === "/api/upload" ||
    pathname.startsWith("/api/files/") ||
    pathname === "/api/items"
  ) {
    if (!env.ADMIN_TOKEN) {
      return jsonResponse(
        { success: false, error: "ADMIN_TOKEN chưa được cấu hình trong Cloudflare Secrets." },
        503,
        cors,
      );
    }
    if (!authCtx.isAdminToken) {
      return jsonResponse(
        { success: false, error: "Unauthorized: Yêu cầu Authorization: Bearer <ADMIN_TOKEN> hợp lệ." },
        401,
        cors,
      );
    }
    return null;
  }

  // All other mutating routes require either ADMIN_TOKEN or verified Firebase user
  if (!authCtx.isAdminToken && !authCtx.firebaseUser) {
    return jsonResponse(
      { error: "Unauthorized: Yêu cầu Authorization Bearer Token hợp lệ." },
      401,
      cors,
    );
  }
  return null;
}

function invalidateKvKeys(ctx: ExecutionContext, kv: KVNamespace, keys: string[]): void {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) return;
  ctx.waitUntil(Promise.all(uniqueKeys.map((k) => kv.delete(k).catch(() => undefined))));
}

async function checkRateLimit(
  kv: KVNamespace,
  key: string,
  limitPerMinute: number,
): Promise<boolean> {
  const bucketKey = `rl:${key}:${Math.floor(Date.now() / 60000)}`;
  const raw = await kv.get(bucketKey);
  const current = raw ? Number(raw) : 0;
  if (current >= limitPerMinute) return false;
  await kv.put(bucketKey, String(current + 1), { expirationTtl: 120 });
  return true;
}

function sanitizeUploadKey(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(0, 100);
  return cleaned || `asset-${Date.now()}.bin`;
}

function inferContentType(filename: string, provided?: string): string {
  if (provided && provided !== "application/octet-stream") return provided;
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  return "application/octet-stream";
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function callGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  prompt: string;
  responseMimeType?: "application/json" | "text/plain";
}): Promise<string> {
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: params.prompt }] }],
  };
  if (params.responseMimeType) {
    body.generationConfig = { responseMimeType: params.responseMimeType };
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const reply = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) {
    throw new Error("Gemini API không trả về nội dung.");
  }
  return reply;
}

// =============================================================================
// 3. CLOUDFLARE WORKER FETCH HANDLER
// =============================================================================

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = buildCorsHeaders(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    // Non-API requests -> serve built Vite SPA via ASSETS binding (SPA fallback handled by wrangler.jsonc)
    if (!pathname.startsWith("/api/")) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonResponse({ error: "ASSETS binding chưa sẵn sàng." }, 404, cors);
    }

    // -------------------------------------------------------------------------
    // A. PUBLIC READ ROUTES (No Auth Required + KV / R2 CDN Cache)
    // -------------------------------------------------------------------------

    if (request.method === "GET" && pathname === "/api/health") {
      return jsonResponse(
        {
          ok: true,
          runtime: "cloudflare-workers",
          bindings: {
            db: Boolean(env.DB),
            kv: Boolean(env.KV),
            r2: Boolean(env.R2),
            assets: Boolean(env.ASSETS),
          },
          timestamp: new Date().toISOString(),
        },
        200,
        cors,
      );
    }

    // Public R2 Asset Streaming: GET /api/files/* & alias GET /api/cf/media/*
    if (
      request.method === "GET" &&
      (pathname.startsWith("/api/files/") || pathname.startsWith("/api/cf/media/"))
    ) {
      const prefix = pathname.startsWith("/api/files/") ? "/api/files/" : "/api/cf/media/";
      const objectKey = decodeURIComponent(pathname.slice(prefix.length)).replace(/^\/+/, "");
      if (!objectKey || objectKey.includes("..")) {
        return jsonResponse({ error: "Invalid object key" }, 400, cors);
      }
      const obj = await env.R2.get(objectKey);
      if (!obj || !obj.body) {
        return jsonResponse({ error: "File not found in R2" }, 404, cors);
      }
      const headers = new Headers(cors);
      if (typeof obj.writeHttpMetadata === "function") {
        obj.writeHttpMetadata(headers);
      }
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
      }
      headers.set("etag", obj.httpEtag);
      headers.set("Cache-Control", "public, max-age=86400");
      return new Response(obj.body, {
        status: 200,
        headers,
      });
    }

    // List D1 Items with KV Cache (GET /api/items)
    if (request.method === "GET" && pathname === "/api/items") {
      const cacheKey = "cache:items:all";
      const cached = await env.KV.get<unknown[]>(cacheKey, "json");
      if (cached) {
        return jsonResponse({ source: "KV_CACHE", data: cached }, 200, cors);
      }
      const { results } = await env.DB.prepare("SELECT * FROM items ORDER BY id DESC").all();
      ctx.waitUntil(
        env.KV.put(cacheKey, JSON.stringify(results || []), { expirationTtl: 300 }).catch(
          () => undefined,
        ),
      );
      return jsonResponse({ source: "D1_DATABASE", data: results || [] }, 200, cors);
    }

    // List R2 Media Assets (KV Read-Through Cache)
    if (request.method === "GET" && pathname === "/api/files") {
      const cached = await env.KV.get<unknown>("cache:files_list", "json");
      if (cached) {
        return jsonResponse({ ok: true, files: cached, cached: true }, 200, cors);
      }
      const rows = await env.DB.prepare(
        "SELECT id, tenant_id, object_key, public_url, content_type, size_bytes, created_at FROM media_assets ORDER BY created_at DESC LIMIT 100",
      ).all<Record<string, unknown>>();
      const files = rows.results || [];
      ctx.waitUntil(
        env.KV.put("cache:files_list", JSON.stringify(files), { expirationTtl: 300 }).catch(
          () => undefined,
        ),
      );
      return jsonResponse({ ok: true, files, cached: false }, 200, cors);
    }

    // Infrastructure Snapshot (KV Cached)
    if (request.method === "GET" && pathname === "/api/cf/snapshot") {
      const cached = await env.KV.get<Record<string, unknown>>("cache:snapshot", "json");
      if (cached) {
        return jsonResponse(cached, 200, cors);
      }

      const [tenants, learners, exams, questions, media, live, aiAgg] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM tenants").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM learners").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM exams").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM questions").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM media_assets").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM live_sessions").first<{ cnt: number }>(),
        env.DB.prepare(
          "SELECT COUNT(*) AS entries, COALESCE(SUM(hit_count), 0) AS hits, COALESCE(SUM(estimated_tokens_saved), 0) AS saved FROM ai_response_cache",
        ).first<{ entries: number; hits: number; saved: number }>(),
      ]);

      const snapshot = {
        mode: "cloudflare_worker",
        d1TablesReady: 16,
        tenantsCount: tenants?.cnt || 0,
        learnersCount: learners?.cnt || 0,
        examsCount: exams?.cnt || 0,
        questionsCount: questions?.cnt || 0,
        mediaMirroredCount: media?.cnt || 0,
        mediaExternalPendingCount: 0,
        liveSessionsCount: live?.cnt || 0,
        aiCache: {
          totalEntries: aiAgg?.entries || 0,
          totalHits: aiAgg?.hits || 0,
          estimatedTokensSaved: aiAgg?.saved || 0,
          lastUpdatedAt: new Date().toISOString(),
        },
      };
      ctx.waitUntil(
        env.KV.put("cache:snapshot", JSON.stringify(snapshot), { expirationTtl: 60 }).catch(
          () => undefined,
        ),
      );
      return jsonResponse(snapshot, 200, cors);
    }

    // Live Sessions List (KV Cached)
    if (request.method === "GET" && pathname === "/api/cf/live-sessions") {
      const tenantId = url.searchParams.get("tenantId") || "tks-national";
      const classroomId = url.searchParams.get("classroomId") || "";
      const cacheKey = `cache:live_sessions:${tenantId}:${classroomId || "all"}`;
      const cached = await env.KV.get<unknown[]>(cacheKey, "json");
      if (cached) {
        return jsonResponse({ sessions: cached, cached: true }, 200, cors);
      }

      const stmt = classroomId
        ? env.DB.prepare(
            "SELECT * FROM live_sessions WHERE tenant_id = ? AND classroom_id = ? ORDER BY scheduled_start DESC LIMIT 50",
          ).bind(tenantId, classroomId)
        : env.DB.prepare(
            "SELECT * FROM live_sessions WHERE tenant_id = ? ORDER BY scheduled_start DESC LIMIT 50",
          ).bind(tenantId);
      const rows = await stmt.all<Record<string, unknown>>();
      const sessions = (rows.results || []).map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        classroomId: r.classroom_id,
        classroomName: r.classroom_name,
        title: r.title,
        subjectName: r.subject_name,
        teacherUid: r.teacher_uid,
        teacherName: r.teacher_name,
        provider: r.provider,
        meetingUrl: r.meeting_url,
        meetingCode: r.meeting_code,
        hasPasscode: Boolean(r.passcode_encrypted),
        calendarEventId: r.calendar_event_id,
        isLivestream: Boolean(r.is_livestream),
        scheduledStart: r.scheduled_start,
        scheduledEnd: r.scheduled_end,
        status: r.status,
        attendeeCount: r.attendee_count || 0,
        createdAt: r.created_at,
      }));

      ctx.waitUntil(
        env.KV.put(cacheKey, JSON.stringify(sessions), { expirationTtl: 60 }).catch(() => undefined),
      );
      return jsonResponse({ sessions, cached: false }, 200, cors);
    }

    // Public Shared Resource Read (KV Cached)
    if (request.method === "GET" && /^\/api\/cf\/share\/[^/]+$/.test(pathname)) {
      const slug = decodeURIComponent(pathname.replace("/api/cf/share/", ""));
      const cacheKey = `cache:share:${slug}`;
      ctx.waitUntil(
        env.DB.prepare("UPDATE shared_resources SET view_count = view_count + 1 WHERE share_slug = ?")
          .bind(slug)
          .run()
          .catch(() => undefined),
      );

      const cached = await env.KV.get<Record<string, unknown>>(cacheKey, "json");
      if (cached) {
        return jsonResponse({ ok: true, resource: cached, cached: true }, 200, cors);
      }

      const row = await env.DB.prepare("SELECT * FROM shared_resources WHERE share_slug = ?")
        .bind(slug)
        .first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: "Không tìm thấy tài nguyên chia sẻ." }, 404, cors);

      const resource = {
        id: row.id,
        shareSlug: row.share_slug,
        resourceType: row.resource_type,
        authorUid: row.author_uid,
        authorName: row.author_name,
        title: row.title,
        subjectName: row.subject_name,
        gradeLevel: row.grade_level,
        summary: row.summary,
        payload: safeJsonParse<Record<string, unknown>>(row.payload_json, {}),
        googleDriveUrl: row.google_drive_url || undefined,
        allowRemix: Boolean(row.allow_remix),
        viewCount: Number(row.view_count || 0),
        remixCount: Number(row.remix_count || 0),
        createdAt: row.created_at,
      };
      ctx.waitUntil(
        env.KV.put(cacheKey, JSON.stringify(resource), { expirationTtl: 300 }).catch(() => undefined),
      );
      return jsonResponse({ ok: true, resource, cached: false }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // B. AUTHENTICATION & MUTATION SECURITY MIDDLEWARE
    // -------------------------------------------------------------------------

    const authCtx = await authenticateRequest(request, env);
    const authBlock = requireMutationAuth(pathname, request.method, authCtx, env, cors);
    if (authBlock) return authBlock;

    const user = authCtx.firebaseUser;

    // -------------------------------------------------------------------------
    // B2. ADMIN_TOKEN VERIFY & ITEMS CRUD (D1 + KV CACHE INVALIDATION)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/auth/verify") {
      if (!env.ADMIN_TOKEN) {
        return jsonResponse(
          { success: false, error: "ADMIN_TOKEN chưa được cấu hình trong Cloudflare Secrets." },
          503,
          cors,
        );
      }
      return authCtx.isAdminToken
        ? jsonResponse({ success: true }, 200, cors)
        : jsonResponse({ success: false, error: "Sai Admin Token" }, 401, cors);
    }

    if (pathname === "/api/items" && request.method === "POST") {
      const body = (await request.json()) as {
        title?: string;
        description?: string;
        image_url?: string;
      };
      const title = String(body.title || "").trim().slice(0, 200);
      if (!title) return jsonResponse({ error: "Thiếu title" }, 400, cors);

      const res = await env.DB.prepare(
        "INSERT INTO items (title, description, image_url) VALUES (?, ?, ?)",
      )
        .bind(title, String(body.description || "").slice(0, 2000), String(body.image_url || "").slice(0, 500))
        .run();

      invalidateKvKeys(ctx, env.KV, ["cache:items:all"]);
      return jsonResponse({ success: true, meta: res.meta }, 201, cors);
    }

    if (pathname === "/api/items" && request.method === "PUT") {
      const id = url.searchParams.get("id");
      const body = (await request.json()) as {
        title?: string;
        description?: string;
        image_url?: string;
      };
      const title = String(body.title || "").trim().slice(0, 200);
      if (!id || !title) return jsonResponse({ error: "Thiếu id hoặc title" }, 400, cors);

      await env.DB.prepare(
        "UPDATE items SET title = ?, description = ?, image_url = ? WHERE id = ?",
      )
        .bind(title, String(body.description || "").slice(0, 2000), String(body.image_url || "").slice(0, 500), id)
        .run();

      invalidateKvKeys(ctx, env.KV, ["cache:items:all"]);
      return jsonResponse({ success: true }, 200, cors);
    }

    if (pathname === "/api/items" && request.method === "DELETE") {
      const id = url.searchParams.get("id");
      if (!id) return jsonResponse({ error: "Thiếu id" }, 400, cors);

      await env.DB.prepare("DELETE FROM items WHERE id = ?").bind(id).run();
      invalidateKvKeys(ctx, env.KV, ["cache:items:all"]);
      return jsonResponse({ success: true }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // C. R2 FILE UPLOAD & DELETE (ADMIN_TOKEN Protected)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/upload") {
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse({ error: "Yêu cầu multipart/form-data hợp lệ." }, 400, cors);
      }

      const fileEntry = formData.get("file");
      if (!fileEntry || typeof fileEntry === "string") {
        return jsonResponse({ error: "Thiếu trường 'file' trong formData." }, 400, cors);
      }

      const file = fileEntry as File;
      if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
        return jsonResponse(
          { error: `Kích thước tệp phải từ 1 byte đến ${MAX_UPLOAD_BYTES / (1024 * 1024)}MB.` },
          400,
          cors,
        );
      }

      const tenantId = String(formData.get("tenantId") || "tks-national").slice(0, 64);
      const safeName = sanitizeUploadKey(file.name);
      const uniqueId = crypto.randomUUID();
      const objectKey = `uploads/${Date.now()}-${uniqueId}-${safeName}`;
      const contentType = inferContentType(safeName, file.type);
      const buffer = await file.arrayBuffer();
      const digest = (await sha256Hex(buffer)).slice(0, 32);
      const publicUrl = `/api/files/${objectKey}`;

      await env.R2.put(objectKey, buffer, {
        httpMetadata: { contentType },
      });

      await env.DB.prepare(
        `INSERT INTO media_assets (id, tenant_id, object_key, public_url, source_url, content_type, size_bytes, sha256, visibility)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'public_cdn')`,
      )
        .bind(`asset-${uniqueId.slice(0, 12)}`, tenantId, objectKey, publicUrl, contentType, buffer.byteLength, digest)
        .run();

      invalidateKvKeys(ctx, env.KV, ["cache:files_list", "cache:snapshot"]);
      return jsonResponse(
        {
          ok: true,
          success: true,
          id: `asset-${uniqueId.slice(0, 12)}`,
          key: objectKey,
          objectKey,
          url: publicUrl,
          contentType,
          sizeBytes: buffer.byteLength,
        },
        201,
        cors,
      );
    }

    if (request.method === "DELETE" && pathname.startsWith("/api/files/")) {
      const objectKey = decodeURIComponent(pathname.slice("/api/files/".length)).replace(/^\/+/, "");
      if (!objectKey || objectKey.includes("..")) {
        return jsonResponse({ error: "Invalid object key" }, 400, cors);
      }
      await env.R2.delete(objectKey);
      await env.DB.prepare("DELETE FROM media_assets WHERE object_key = ?").bind(objectKey).run();
      invalidateKvKeys(ctx, env.KV, ["cache:files_list", "cache:snapshot"]);
      return jsonResponse({ ok: true, deletedKey: objectKey }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // D. SERVER-VERIFIED VIETQR PAYMENT WEBHOOK (HMAC-SHA256)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/cf/webhooks/vietqr") {
      const rawBody = await request.text();
      const signature = request.headers.get("X-Webhook-Signature") || "";
      const secret = env.PAYMENT_WEBHOOK_SECRET;
      if (!secret) {
        return jsonResponse({ error: "PAYMENT_WEBHOOK_SECRET chưa được cấu hình." }, 503, cors);
      }
      const validSig = await verifyHmacSha256Hex(secret, rawBody, signature);
      if (!validSig && !authCtx.isAdminToken) {
        return jsonResponse({ error: "Chữ ký webhook thanh toán không hợp lệ." }, 403, cors);
      }
      const payload = safeJsonParse<{
        invoiceId?: string;
        transactionRef?: string;
        amountVnd?: number;
      }>(rawBody, {});
      if (!payload.invoiceId || !payload.transactionRef) {
        return jsonResponse({ error: "Thiếu invoiceId hoặc transactionRef." }, 400, cors);
      }
      const amountVnd = Number(payload.amountVnd || 0);
      const paidAt = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT OR IGNORE INTO payment_webhook_logs (id, invoice_id, transaction_ref, amount_vnd, signature_verified, raw_payload) VALUES (?, ?, ?, ?, 1, ?)",
        ).bind(
          `wh-${crypto.randomUUID().slice(0, 10)}`,
          payload.invoiceId,
          payload.transactionRef,
          amountVnd,
          rawBody,
        ),
        env.DB.prepare(
          "UPDATE tuition_invoices SET status = 'paid', payment_method = 'VietQR Napas 247', transaction_ref = ?, paid_at = ? WHERE id = ? AND total_amount_vnd <= ?",
        ).bind(payload.transactionRef, paidAt, payload.invoiceId, amountVnd),
      ]);
      invalidateKvKeys(ctx, env.KV, ["cache:snapshot", `cache:invoice:${payload.invoiceId}`]);
      return jsonResponse({ ok: true, settledAt: paidAt }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // E. ADMIN-ONLY D1 SEED & R2 MEDIA MIRRORING
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/cf/admin/seed-d1") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền nạp D1 Seed." }, 403, cors);
      }
      await env.DB.prepare(
        `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages)
         VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]')`,
      ).run();

      const [exams, questions, learners] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM exams").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM questions").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM learners").first<{ cnt: number }>(),
      ]);

      invalidateKvKeys(ctx, env.KV, ["cache:snapshot"]);
      return jsonResponse(
        {
          ok: true,
          examsSeeded: exams?.cnt || 0,
          questionsSeeded: questions?.cnt || 0,
          learnersSeeded: learners?.cnt || 0,
          message: "Đã đồng bộ trạng thái D1 tenant và làm mới cache KV.",
        },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/admin/mirror-media") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền đồng bộ media lên R2." }, 403, cors);
      }
      const pending = await env.DB.prepare(
        "SELECT id, object_key, source_url, content_type FROM media_assets WHERE source_url IS NOT NULL LIMIT 30",
      ).all<{ id: string; object_key: string; source_url: string; content_type: string }>();

      let mirroredCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      const sampleAssets: Array<{ sourceUrl: string; r2Url: string; objectKey: string }> = [];

      for (const item of pending.results || []) {
        if (!isSafeHttpsExternalUrl(item.source_url)) {
          failedCount++;
          continue;
        }
        const existing = await env.R2.head(item.object_key);
        if (existing) {
          skippedCount++;
          continue;
        }
        try {
          const resp = await fetch(item.source_url);
          if (!resp.ok) {
            failedCount++;
            continue;
          }
          const buf = await resp.arrayBuffer();
          await env.R2.put(item.object_key, buf, {
            httpMetadata: { contentType: resp.headers.get("content-type") || item.content_type },
          });
          await env.DB.prepare("UPDATE media_assets SET size_bytes = ? WHERE id = ?")
            .bind(buf.byteLength, item.id)
            .run();
          sampleAssets.push({
            sourceUrl: item.source_url,
            r2Url: `/api/files/${item.object_key}`,
            objectKey: item.object_key,
          });
          mirroredCount++;
        } catch {
          failedCount++;
        }
      }
      invalidateKvKeys(ctx, env.KV, ["cache:snapshot", "cache:files_list"]);
      return jsonResponse(
        {
          ok: true,
          scannedUrls: (pending.results || []).length,
          mirroredCount,
          skippedCount,
          failedCount,
          sampleAssets,
          message: `Đã mirror ${mirroredCount} tệp lên R2 (bỏ qua ${skippedCount}, lỗi ${failedCount}).`,
        },
        200,
        cors,
      );
    }

    // -------------------------------------------------------------------------
    // F. LIVE CLASSROOM SESSIONS (Google Meet / Zoom / Livestream)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/cf/live-sessions") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as Record<string, unknown>;
      const meetingUrl = String(body.meetingUrl || "");
      if (!isSafeHttpsExternalUrl(meetingUrl)) {
        return jsonResponse({ error: "Liên kết phòng học phải là HTTPS công khai hợp lệ." }, 400, cors);
      }
      const tenantId = String(body.tenantId || "tks-national");
      const classroomId = String(body.classroomId || "2694109");
      const id = `live-${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO live_sessions (id, tenant_id, classroom_id, classroom_name, title, subject_name, teacher_uid, teacher_name, provider, meeting_url, meeting_code, passcode_encrypted, calendar_event_id, is_livestream, scheduled_start, scheduled_end, status, attendee_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 0, ?)`,
      )
        .bind(
          id,
          tenantId,
          classroomId,
          String(body.classroomName || "Lớp học trực tuyến"),
          String(body.title || "Buổi học trực tuyến"),
          String(body.subjectName || "Toán học"),
          user.uid,
          String(body.teacherName || user.name),
          String(body.provider || "google_meet"),
          meetingUrl,
          body.meetingCode ? String(body.meetingCode) : null,
          body.passcode ? String(body.passcode) : null,
          body.calendarEventId ? String(body.calendarEventId) : null,
          body.isLivestream ? 1 : 0,
          String(body.scheduledStart || now),
          String(body.scheduledEnd || now),
          now,
        )
        .run();

      invalidateKvKeys(ctx, env.KV, [
        `cache:live_sessions:${tenantId}:all`,
        `cache:live_sessions:${tenantId}:${classroomId}`,
        "cache:snapshot",
      ]);
      return jsonResponse({ ok: true, session: { id, ...body, teacherUid: user.uid, createdAt: now } }, 201, cors);
    }

    if (request.method === "DELETE" && pathname.startsWith("/api/cf/live-sessions/")) {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const sessionId = decodeURIComponent(pathname.slice("/api/cf/live-sessions/".length));
      const existing = await env.DB.prepare(
        "SELECT tenant_id, classroom_id, teacher_uid FROM live_sessions WHERE id = ?",
      )
        .bind(sessionId)
        .first<{ tenant_id: string; classroom_id: string; teacher_uid: string }>();
      if (!existing) {
        return jsonResponse({ error: "Không tìm thấy phòng học." }, 404, cors);
      }
      if (existing.teacher_uid !== user.uid && !(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Không có quyền xóa phòng học này." }, 403, cors);
      }
      await env.DB.prepare("DELETE FROM live_sessions WHERE id = ?").bind(sessionId).run();
      invalidateKvKeys(ctx, env.KV, [
        `cache:live_sessions:${existing.tenant_id}:all`,
        `cache:live_sessions:${existing.tenant_id}:${existing.classroom_id}`,
        "cache:snapshot",
      ]);
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (request.method === "POST" && /^\/api\/cf\/live-sessions\/[^/]+\/checkin$/.test(pathname)) {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập Google để điểm danh." }, 401, cors);
      const sessionId = decodeURIComponent(pathname.split("/")[4]);
      const body = (await request.json()) as { studentId?: string; studentName?: string };
      const learnerId = String(body.studentId || user.uid);
      const attId = `att-${sessionId}-${learnerId}`;

      await env.DB.prepare(
        "INSERT OR IGNORE INTO live_session_attendance (id, session_id, learner_id, learner_name) VALUES (?, ?, ?, ?)",
      )
        .bind(attId, sessionId, learnerId, String(body.studentName || user.name))
        .run();

      await env.DB.prepare(
        "UPDATE live_sessions SET attendee_count = (SELECT COUNT(*) FROM live_session_attendance WHERE session_id = ?) WHERE id = ?",
      )
        .bind(sessionId, sessionId)
        .run();

      const row = await env.DB.prepare(
        "SELECT tenant_id, classroom_id, attendee_count FROM live_sessions WHERE id = ?",
      )
        .bind(sessionId)
        .first<{ tenant_id: string; classroom_id: string; attendee_count: number }>();

      if (row) {
        invalidateKvKeys(ctx, env.KV, [
          `cache:live_sessions:${row.tenant_id}:all`,
          `cache:live_sessions:${row.tenant_id}:${row.classroom_id}`,
        ]);
      }
      return jsonResponse(
        { ok: true, checkedInAt: new Date().toISOString(), attendeeCount: row?.attendee_count || 1 },
        200,
        cors,
      );
    }

    // -------------------------------------------------------------------------
    // G. VNEDU PARENT PORTAL (Zero-OTP QR Invite, Tuition Verify, Embed Token)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/cf/vnedu/qr-invite") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as Record<string, unknown>;
      const studentCode = String(body.studentCode || "").trim().toUpperCase();
      if (!studentCode) return jsonResponse({ error: "Thiếu mã học sinh." }, 400, cors);

      const tenantId = String(body.tenantId || "tks-national");
      const classCodeHash = String(body.classCodeHash || "ryo9xp").trim().toLowerCase();
      const studentName = String(body.studentName || `Học sinh ${studentCode}`).trim();
      const token = `TKS-QR-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
      const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();

      await env.DB.prepare(
        `INSERT INTO qr_invite_tokens (token, tenant_id, student_code, class_code_hash, student_name, created_by_uid, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(token, tenantId, studentCode, classCodeHash, studentName, user.uid, expiresAt)
        .run();

      invalidateKvKeys(ctx, env.KV, [`cache:qr_invite:${token}`]);
      return jsonResponse(
        { ok: true, invite: { token, tenantId, studentCode, classCodeHash, studentName, expiresAt } },
        201,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/vnedu/link-by-token") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as { token?: string };
      const token = String(body.token || "").trim().toUpperCase();
      if (!token) return jsonResponse({ error: "Thiếu mã mời QR." }, 400, cors);

      const invite = await env.DB.prepare("SELECT * FROM qr_invite_tokens WHERE token = ?")
        .bind(token)
        .first<Record<string, unknown>>();
      if (!invite || new Date(String(invite.expires_at)).getTime() < Date.now()) {
        return jsonResponse({ error: "Mã mời QR không hợp lệ hoặc đã hết hạn." }, 404, cors);
      }

      await env.DB.prepare("UPDATE qr_invite_tokens SET used_by_uid = ?, used_at = ? WHERE token = ?")
        .bind(user.uid, new Date().toISOString(), token)
        .run();

      invalidateKvKeys(ctx, env.KV, [`cache:qr_invite:${token}`]);
      return jsonResponse(
        {
          ok: true,
          studentCode: invite.student_code,
          classCodeHash: invite.class_code_hash,
          studentName: invite.student_name,
          tenantId: invite.tenant_id,
        },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/vnedu/tuition/verify") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as {
        invoiceId?: string;
        amountVnd?: number;
        transactionRef?: string;
      };
      const invoiceId = String(body.invoiceId || "").trim();
      const amountVnd = Number(body.amountVnd || 0);
      if (!invoiceId || amountVnd <= 0) {
        return jsonResponse({ error: "Thiếu thông tin hóa đơn đối soát." }, 400, cors);
      }

      const existing = await env.DB.prepare(
        "SELECT status, transaction_ref, paid_at FROM tuition_invoices WHERE id = ?",
      )
        .bind(invoiceId)
        .first<{ status: string; transaction_ref: string | null; paid_at: string | null }>();

      if (existing?.status === "paid") {
        return jsonResponse(
          {
            ok: true,
            status: "paid",
            transactionRef: existing.transaction_ref || "",
            settledAt: existing.paid_at || new Date().toISOString(),
          },
          200,
          cors,
        );
      }

      if (await isAdminAuthorized(env, authCtx)) {
        const txRef = String(body.transactionRef || `ADMIN-VERIFIED-${Date.now().toString().slice(-6)}`);
        const paidAt = new Date().toISOString();
        await env.DB.prepare(
          "UPDATE tuition_invoices SET status = 'paid', payment_method = 'Admin Verified', transaction_ref = ?, paid_at = ? WHERE id = ?",
        )
          .bind(txRef, paidAt, invoiceId)
          .run();
        invalidateKvKeys(ctx, env.KV, [`cache:invoice:${invoiceId}`, "cache:snapshot"]);
        return jsonResponse({ ok: true, status: "paid", transactionRef: txRef, settledAt: paidAt }, 200, cors);
      }

      return jsonResponse(
        { error: "Giao dịch đang chờ webhook ngân hàng VietQR đối soát tự động." },
        202,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/embed/token") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const secret = (env.EMBED_SIGNING_SECRET || "").trim();
      if (!secret) {
        return jsonResponse(
          { error: "EMBED_SIGNING_SECRET chưa được cấu hình trong Cloudflare Secrets." },
          503,
          cors,
        );
      }
      const body = (await request.json()) as {
        tenantId?: string;
        module?: string;
        targetOrigin?: string;
      };
      const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
      const payloadStr = `${body.tenantId || "tks-national"}|${body.module || "vnedu_parent"}|${body.targetOrigin || ""}|${expiresAt}`;
      const sig = await signHmacSha256Hex(secret, payloadStr);
      return jsonResponse(
        {
          ok: true,
          config: {
            tenantId: body.tenantId || "tks-national",
            module: body.module || "vnedu_parent",
            targetOrigin: body.targetOrigin || "",
            embedToken: `${btoa(payloadStr)}.${sig.slice(0, 32)}`,
            expiresAt,
          },
        },
        200,
        cors,
      );
    }

    // -------------------------------------------------------------------------
    // H. EDGE AI ROUTES (Gemini REST + KV & D1 Two-Tier Cache + Rate Limit)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/ai-tutor") {
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!(await checkRateLimit(env.KV, rateKey, 20))) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ hỏi Gia sư AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "GEMINI_API_KEY chưa được cấu hình trong Cloudflare Secrets." }, 503, cors);
      }
      const body = (await request.json()) as {
        prompt?: string;
        question?: { id?: string; content?: string };
        followUpMessage?: string;
      };
      const isInitialHint = !body.followUpMessage && Boolean(body.question?.id);
      const cacheKey = await sha256Hex(
        `${body.question?.id || ""}:${body.followUpMessage || body.prompt || ""}`,
      );

      if (isInitialHint) {
        const kvCached = await env.KV.get(`ai:${cacheKey}`);
        if (kvCached) {
          ctx.waitUntil(
            Promise.all([
              env.DB.prepare(
                "UPDATE ai_response_cache SET hit_count = hit_count + 1, estimated_tokens_saved = estimated_tokens_saved + 650, last_hit_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE cache_key = ?",
              )
                .bind(cacheKey)
                .run(),
              env.KV.delete("cache:snapshot"),
            ]).catch(() => undefined),
          );
          return jsonResponse({ reply: kvCached, cached: true }, 200, cors);
        }
      }

      const modelName = body.followUpMessage ? "gemini-3.1-flash-lite" : "gemini-4-hydrogen";
      try {
        const reply = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: modelName,
          prompt: body.followUpMessage || body.prompt || "",
        });
        if (isInitialHint) {
          await env.KV.put(`ai:${cacheKey}`, reply, { expirationTtl: 604800 });
          await env.DB.prepare(
            "INSERT OR IGNORE INTO ai_response_cache (cache_key, question_id, mode, model_used, response_text, hit_count, estimated_tokens_saved) VALUES (?, ?, 'socratic_3step', ?, ?, 1, 0)",
          )
            .bind(cacheKey, body.question?.id || null, modelName, reply)
            .run();
          invalidateKvKeys(ctx, env.KV, ["cache:snapshot"]);
        }
        return jsonResponse({ reply, cached: false, model: modelName }, 200, cors);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi gọi Gemini AI." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/ai-lesson-plan") {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "GEMINI_API_KEY chưa được cấu hình trong Cloudflare Secrets." }, 503, cors);
      }
      const body = (await request.json()) as {
        subjectName?: string;
        gradeLevel?: string;
        textbookSeries?: string;
        lessonTitle?: string;
        durationPeriods?: number;
        teacherNote?: string;
      };
      const lessonTitle = String(body.lessonTitle || "").trim();
      if (!lessonTitle) {
        return jsonResponse({ error: "Thiếu tên bài học để soạn giáo án CV 5512." }, 400, cors);
      }
      const subjectName = String(body.subjectName || "Toán học").trim();
      const gradeLevel = String(body.gradeLevel || "Lớp 12").trim();
      const textbookSeries = String(body.textbookSeries || "Kết nối tri thức với cuộc sống").trim();
      const durationPeriods = Math.max(1, Math.min(6, Number(body.durationPeriods || 2)));
      const teacherNote = String(body.teacherNote || "").trim();

      const cacheKey = await sha256Hex(
        `cv5512::${subjectName.toLowerCase()}::${gradeLevel.toLowerCase()}::${textbookSeries.toLowerCase()}::${lessonTitle.toLowerCase()}::${durationPeriods}::${teacherNote.toLowerCase()}`,
      );
      const cachedRaw = await env.KV.get(`ai:lp:${cacheKey}`);
      if (cachedRaw) {
        const parsed = safeJsonParse<Record<string, unknown>>(cachedRaw, {});
        return jsonResponse(
          {
            lessonPlan: {
              ...parsed,
              subjectName,
              gradeLevel,
              textbookSeries,
              lessonTitle,
              durationPeriods,
              cached: true,
              model: "gemini-4-hydrogen",
            },
          },
          200,
          cors,
        );
      }

      const prompt = `Soạn Kế hoạch bài dạy chuẩn Công văn 5512/BGDĐT dạng JSON cho môn ${subjectName}, ${gradeLevel}, bộ sách ${textbookSeries}, bài "${lessonTitle}", thời lượng ${durationPeriods} tiết. ${teacherNote ? `Lưu ý: ${teacherNote}.` : ""}
Trả về JSON đúng các trường:
{
  "objectives": { "knowledge": "...", "competencies": "...", "qualities": "..." },
  "equipment": "...",
  "activities": {
    "khoiDong": { "title": "...", "durationMin": 10, "goal": "...", "content": "...", "expectedProduct": "...", "organization": "..." },
    "hinhThanhKienThuc": { "title": "...", "durationMin": 30, "goal": "...", "content": "...", "expectedProduct": "...", "organization": "..." },
    "luyenTap": { "title": "...", "durationMin": 30, "goal": "...", "content": "...", "expectedProduct": "...", "organization": "..." },
    "vanDung": { "title": "...", "durationMin": 20, "goal": "...", "content": "...", "expectedProduct": "...", "organization": "..." }
  },
  "homework": "...",
  "quickQuizSeeds": [{ "content": "...", "options": [{ "id": "A", "text": "..." }, { "id": "B", "text": "..." }, { "id": "C", "text": "..." }, { "id": "D", "text": "..." }], "correctOptionId": "A", "explanation": "..." }]
}`;

      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-4-hydrogen",
          prompt,
          responseMimeType: "application/json",
        });
        const parsed = safeJsonParse<Record<string, unknown>>(rawJson, {});
        await env.KV.put(`ai:lp:${cacheKey}`, rawJson, { expirationTtl: 604800 });
        await env.DB.prepare(
          "INSERT OR IGNORE INTO ai_response_cache (cache_key, question_id, mode, model_used, response_text, hit_count, estimated_tokens_saved) VALUES (?, NULL, 'cv5512_lesson', 'gemini-4-hydrogen', ?, 1, 0)",
        )
          .bind(cacheKey, rawJson)
          .run();
        invalidateKvKeys(ctx, env.KV, ["cache:snapshot"]);
        return jsonResponse(
          {
            lessonPlan: {
              ...parsed,
              subjectName,
              gradeLevel,
              textbookSeries,
              lessonTitle,
              durationPeriods,
              cached: false,
              model: "gemini-4-hydrogen",
            },
          },
          200,
          cors,
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi AI soạn giáo án CV 5512." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/ai-admin-report") {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "GEMINI_API_KEY chưa được cấu hình trong Cloudflare Secrets." }, 503, cors);
      }
      const body = (await request.json()) as Record<string, unknown>;
      const cacheKey = await sha256Hex(`report::${JSON.stringify(body)}`);
      const cachedRaw = await env.KV.get(`ai:rpt:${cacheKey}`);
      if (cachedRaw) {
        return jsonResponse(
          {
            report: {
              ...safeJsonParse<Record<string, unknown>>(cachedRaw, {}),
              cached: true,
              model: "gemini-3.1-flash-lite",
            },
          },
          200,
          cors,
        );
      }
      const prompt = `Tổng hợp báo cáo giáo dục chuẩn Việt Nam dạng JSON dựa trên số liệu sau (không bịa số liệu): ${JSON.stringify(body)}.
Trả về JSON: { "title": "...", "periodLabel": "...", "executiveSummary": "...", "metricsHighlights": ["..."], "weakTopicsAnalysis": "...", "actionPlan": "...", "parentBroadcastMessage": "..." }`;
      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-3.1-flash-lite",
          prompt,
          responseMimeType: "application/json",
        });
        const parsed = safeJsonParse<Record<string, unknown>>(rawJson, {});
        await env.KV.put(`ai:rpt:${cacheKey}`, rawJson, { expirationTtl: 86400 });
        invalidateKvKeys(ctx, env.KV, ["cache:snapshot"]);
        return jsonResponse(
          { report: { ...parsed, cached: false, model: "gemini-3.1-flash-lite" } },
          200,
          cors,
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi AI tổng hợp báo cáo." },
          502,
          cors,
        );
      }
    }

    // -------------------------------------------------------------------------
    // I. WORKSPACE SYNC MAP, OFFLINE SUBMISSIONS, LESSON PLANS & SHARE PORTAL
    // -------------------------------------------------------------------------

    if (pathname === "/api/cf/workspace/sync-map") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const cacheKey = `cache:sync_map:${user.uid}`;
      if (request.method === "GET") {
        const cached = await env.KV.get<Record<string, unknown>>(cacheKey, "json");
        if (cached) {
          return jsonResponse({ ok: true, syncMap: cached, cached: true }, 200, cors);
        }
        const row = await env.DB.prepare(
          "SELECT sync_map_json FROM external_class_links WHERE teacher_uid = ?",
        )
          .bind(user.uid)
          .first<{ sync_map_json: string }>();
        const syncMap = safeJsonParse<Record<string, unknown>>(row?.sync_map_json, {
          classroomToCourse: {},
          studentToGoogleUser: {},
          assignmentToCourseWork: {},
        });
        ctx.waitUntil(
          env.KV.put(cacheKey, JSON.stringify(syncMap), { expirationTtl: 300 }).catch(() => undefined),
        );
        return jsonResponse({ ok: true, syncMap, cached: false }, 200, cors);
      }
      if (request.method === "PUT") {
        const body = (await request.json()) as { syncMap?: Record<string, unknown> };
        const serialized = JSON.stringify(body?.syncMap || {}).slice(0, 250000);
        await env.DB.prepare(
          `INSERT INTO external_class_links (teacher_uid, sync_map_json, updated_at)
           VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           ON CONFLICT(teacher_uid) DO UPDATE SET sync_map_json = excluded.sync_map_json, updated_at = excluded.updated_at`,
        )
          .bind(user.uid, serialized)
          .run();
        invalidateKvKeys(ctx, env.KV, [cacheKey]);
        return jsonResponse({ ok: true }, 200, cors);
      }
    }

    if (request.method === "POST" && pathname === "/api/cf/submissions/sync") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as {
        idempotencyKey?: string;
        examId?: string;
        examTitle?: string;
        score10?: number;
        totalQuestions?: number;
        completedAt?: string;
        answers?: Record<string, string>;
      };
      const idempotencyKey = String(body.idempotencyKey || "").trim().slice(0, 140);
      const examId = String(body.examId || "").trim().slice(0, 140);
      if (!idempotencyKey || !examId) {
        return jsonResponse({ error: "Thiếu idempotencyKey hoặc examId." }, 400, cors);
      }
      const syncedAt = new Date().toISOString();
      const clampedScore = Math.max(0, Math.min(10, Number(body.score10 || 0)));
      await env.DB.prepare(
        `INSERT OR IGNORE INTO offline_submissions
         (idempotency_key, user_uid, exam_id, exam_title, score10, total_questions, answers_json, completed_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          idempotencyKey,
          user.uid,
          examId,
          String(body.examTitle || "Bài thi Toán Khai Sáng").slice(0, 240),
          clampedScore,
          Math.max(0, Number(body.totalQuestions || 0)),
          JSON.stringify(body.answers || {}).slice(0, 100000),
          String(body.completedAt || syncedAt),
          syncedAt,
        )
        .run();
      invalidateKvKeys(ctx, env.KV, [`cache:submissions:${user.uid}`, "cache:snapshot"]);
      return jsonResponse({ ok: true, syncedAt }, 200, cors);
    }

    if (pathname === "/api/cf/lesson-plans" && request.method === "GET") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const cacheKey = `cache:lesson_plans:${user.uid}`;
      const cached = await env.KV.get<unknown[]>(cacheKey, "json");
      if (cached) {
        return jsonResponse({ ok: true, lessonPlans: cached, cached: true }, 200, cors);
      }
      const rows = await env.DB.prepare(
        "SELECT * FROM lesson_plans WHERE author_uid = ? ORDER BY updated_at DESC LIMIT 50",
      )
        .bind(user.uid)
        .all<Record<string, unknown>>();
      const lessonPlans = (rows.results || []).map((r) => ({
        id: r.id,
        authorUid: r.author_uid,
        authorName: r.author_name,
        subjectName: r.subject_name,
        gradeLevel: r.grade_level,
        textbookSeries: r.textbook_series,
        lessonTitle: r.lesson_title,
        durationPeriods: r.duration_periods,
        objectives: safeJsonParse<Record<string, unknown>>(r.objectives_json, {}),
        equipment: r.equipment_text,
        activities: safeJsonParse<Record<string, unknown>>(r.activities_json, {}),
        homework: r.homework_text,
        quickQuizSeeds: safeJsonParse<unknown[]>(r.quick_quiz_seeds_json, []),
        googleDocUrl: r.google_doc_url || undefined,
        googleSlidesUrl: r.google_slides_url || undefined,
        shareSlug: r.share_slug || undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
      ctx.waitUntil(
        env.KV.put(cacheKey, JSON.stringify(lessonPlans), { expirationTtl: 120 }).catch(
          () => undefined,
        ),
      );
      return jsonResponse({ ok: true, lessonPlans, cached: false }, 200, cors);
    }

    if (pathname === "/api/cf/lesson-plans" && request.method === "POST") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as Record<string, unknown>;
      const id = String(body.id || `lp-${crypto.randomUUID().slice(0, 10)}`);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO lesson_plans (id, author_uid, author_name, subject_name, grade_level, textbook_series, lesson_title, duration_periods, objectives_json, equipment_text, activities_json, homework_text, quick_quiz_seeds_json, google_doc_url, google_slides_url, share_slug, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           subject_name = excluded.subject_name,
           grade_level = excluded.grade_level,
           textbook_series = excluded.textbook_series,
           lesson_title = excluded.lesson_title,
           duration_periods = excluded.duration_periods,
           objectives_json = excluded.objectives_json,
           equipment_text = excluded.equipment_text,
           activities_json = excluded.activities_json,
           homework_text = excluded.homework_text,
           quick_quiz_seeds_json = excluded.quick_quiz_seeds_json,
           google_doc_url = excluded.google_doc_url,
           google_slides_url = excluded.google_slides_url,
           share_slug = excluded.share_slug,
           updated_at = excluded.updated_at
         WHERE lesson_plans.author_uid = excluded.author_uid`,
      )
        .bind(
          id,
          user.uid,
          String(body.authorName || user.name),
          String(body.subjectName || "Toán học"),
          String(body.gradeLevel || "Lớp 12"),
          String(body.textbookSeries || "Kết nối tri thức"),
          String(body.lessonTitle || "Giáo án CV 5512"),
          Number(body.durationPeriods || 2),
          JSON.stringify(body.objectives || {}),
          String(body.equipment || ""),
          JSON.stringify(body.activities || {}),
          String(body.homework || ""),
          JSON.stringify(body.quickQuizSeeds || []),
          body.googleDocUrl ? String(body.googleDocUrl) : null,
          body.googleSlidesUrl ? String(body.googleSlidesUrl) : null,
          body.shareSlug ? String(body.shareSlug) : null,
          String(body.createdAt || now),
          now,
        )
        .run();

      invalidateKvKeys(ctx, env.KV, [`cache:lesson_plans:${user.uid}`]);
      return jsonResponse({ ok: true, lessonPlan: { ...body, id, authorUid: user.uid, updatedAt: now } }, 201, cors);
    }

    if (request.method === "DELETE" && pathname.startsWith("/api/cf/lesson-plans/")) {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const id = decodeURIComponent(pathname.slice("/api/cf/lesson-plans/".length));
      await env.DB.prepare("DELETE FROM lesson_plans WHERE id = ? AND author_uid = ?")
        .bind(id, user.uid)
        .run();
      invalidateKvKeys(ctx, env.KV, [`cache:lesson_plans:${user.uid}`]);
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (pathname === "/api/cf/share" && request.method === "POST") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as Record<string, unknown>;
      const resourceType =
        body.resourceType === "exam_matrix" || body.resourceType === "material"
          ? body.resourceType
          : "lesson_plan";
      const shareSlug =
        String(body.shareSlug || "").trim() || `tks-${crypto.randomUUID().slice(0, 8)}`;
      const id = `sr-${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO shared_resources (id, share_slug, resource_type, author_uid, author_name, title, subject_name, grade_level, summary, payload_json, google_drive_url, allow_remix, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(share_slug) DO UPDATE SET
           title = excluded.title,
           summary = excluded.summary,
           payload_json = excluded.payload_json,
           google_drive_url = excluded.google_drive_url
         WHERE shared_resources.author_uid = excluded.author_uid`,
      )
        .bind(
          id,
          shareSlug,
          resourceType,
          user.uid,
          String(body.authorName || user.name),
          String(body.title || "Học liệu Toán Khai Sáng"),
          String(body.subjectName || "Toán học"),
          String(body.gradeLevel || "Lớp 12"),
          String(body.summary || ""),
          JSON.stringify(body.payload || {}),
          body.googleDriveUrl ? String(body.googleDriveUrl) : null,
          body.allowRemix === false ? 0 : 1,
          now,
        )
        .run();

      invalidateKvKeys(ctx, env.KV, [`cache:share:${shareSlug}`]);
      return jsonResponse(
        {
          ok: true,
          resource: {
            id,
            shareSlug,
            resourceType,
            authorUid: user.uid,
            authorName: String(body.authorName || user.name),
            title: String(body.title || "Học liệu Toán Khai Sáng"),
            subjectName: String(body.subjectName || "Toán học"),
            gradeLevel: String(body.gradeLevel || "Lớp 12"),
            summary: String(body.summary || ""),
            payload: body.payload || {},
            googleDriveUrl: body.googleDriveUrl ? String(body.googleDriveUrl) : undefined,
            allowRemix: body.allowRemix !== false,
            viewCount: 0,
            remixCount: 0,
            createdAt: now,
          },
        },
        201,
        cors,
      );
    }

    if (request.method === "POST" && /^\/api\/cf\/share\/[^/]+\/remix$/.test(pathname)) {
      const slug = decodeURIComponent(pathname.split("/")[4]);
      await env.DB.prepare(
        "UPDATE shared_resources SET remix_count = remix_count + 1 WHERE share_slug = ? AND allow_remix = 1",
      )
        .bind(slug)
        .run();
      invalidateKvKeys(ctx, env.KV, [`cache:share:${slug}`]);
      const row = await env.DB.prepare("SELECT * FROM shared_resources WHERE share_slug = ?")
        .bind(slug)
        .first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: "Không tìm thấy tài nguyên chia sẻ." }, 404, cors);
      return jsonResponse(
        {
          ok: true,
          resource: {
            id: row.id,
            shareSlug: row.share_slug,
            resourceType: row.resource_type,
            authorUid: row.author_uid,
            authorName: row.author_name,
            title: row.title,
            subjectName: row.subject_name,
            gradeLevel: row.grade_level,
            summary: row.summary,
            payload: safeJsonParse<Record<string, unknown>>(row.payload_json, {}),
            googleDriveUrl: row.google_drive_url || undefined,
            allowRemix: Boolean(row.allow_remix),
            viewCount: Number(row.view_count || 0),
            remixCount: Number(row.remix_count || 0),
            createdAt: row.created_at,
          },
        },
        200,
        cors,
      );
    }

    return jsonResponse({ error: "Edge endpoint not found" }, 404, cors);
  },
};
