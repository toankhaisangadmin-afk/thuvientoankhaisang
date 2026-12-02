/**
 * Toán Khai Sáng — Cloudflare Workers Unified Edge Gateway
 * Pure Web Standard Runtime (D1 + KV + R2 + Assets SPA + Gemini REST + WebCrypto Auth).
 * Deploy: `npm run build && npx wrangler deploy`
 */

import {
  ensureCanonicalLibrarySchema,
  handleWorkerLibraryRoutes,
  type LibraryWorkerBindings,
} from "./infrastructure/cloudflare/libraryWorkerRoutes";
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
} from "./core/ai-security";
import {
  DEFAULT_FEATURE_ENTITLEMENTS,
  evaluateFeatureAccess,
  getFeatureTierFromConfig,
  normalizeFeatureEntitlementConfig,
  type FeatureEntitlementConfig,
  type FeatureKey,
} from "./core/feature-entitlements";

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
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
  GOOGLE_FIREBASE_PROJECT_ID?: string;
  ALLOWED_ORIGINS?: string;
  R2_PUBLIC_BASE_URL?: string;
}

// =============================================================================
// 2. SECURITY, CORS, CRYPTO & AUTH MIDDLEWARE HELPERS
// =============================================================================

const ROOT_ADMIN_EMAIL = "toankhaisangadmin@gmail.com";
const ROOT_ADMIN_EMAILS = [
  "toankhaisangadmin@gmail.com",
  "toankhaisang@gmail.com",
] as const;

function isRootAdminEmail(email?: string | null): boolean {
  const normalized = (email || "").trim().toLowerCase();
  return (ROOT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}
const DEFAULT_FIREBASE_PROJECT_ID = "gen-lang-client-0581314937";
const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const JWKS_CACHE_KEY = "auth:firebase_jwks_v1";
const ADMIN_COOKIE_NAME = "tks_admin_session";
const ADMIN_SESSION_TTL_SEC = 8 * 3600;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ISOLATE_RATE_LIMIT = new Map<string, { count: number; resetAt: number }>();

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
    if (u.username || u.password) return false;
    if (u.port && u.port !== "443") return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      !h ||
      h === "localhost" ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      h.endsWith(".localhost") ||
      h === "::1" ||
      h === "0.0.0.0" ||
      h.startsWith("127.") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      h.startsWith("169.254.") ||
      h.startsWith("100.64.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("fe80") ||
      h.startsWith("::ffff:") ||
      /^\d+$/.test(h) ||
      /^0x[0-9a-f]+$/i.test(h)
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
    headers["Access-Control-Allow-Credentials"] = "true";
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

function parseCookie(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return "";
}

async function createAdminSessionCookie(env: Env, request: Request): Promise<string> {
  const secret = (env.ADMIN_TOKEN || "").trim();
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SEC;
  const payload = `admin.${exp}`;
  const sig = await signHmacSha256Hex(secret, payload);
  const value = `${payload}.${sig.slice(0, 32)}`;
  const isHttps = new URL(request.url).protocol === "https:";
  const secureFlag = isHttps ? " Secure;" : "";
  return `${ADMIN_COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly;${secureFlag} SameSite=Strict; Path=/api; Max-Age=${ADMIN_SESSION_TTL_SEC}`;
}

function clearAdminSessionCookie(request: Request): string {
  const isHttps = new URL(request.url).protocol === "https:";
  const secureFlag = isHttps ? " Secure;" : "";
  return `${ADMIN_COOKIE_NAME}=; HttpOnly;${secureFlag} SameSite=Strict; Path=/api; Max-Age=0`;
}

async function verifyAdminSessionCookie(request: Request, env: Env): Promise<boolean> {
  const secret = (env.ADMIN_TOKEN || "").trim();
  if (!secret) return false;
  const raw = parseCookie(request.headers.get("Cookie"), ADMIN_COOKIE_NAME);
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = (await signHmacSha256Hex(secret, payload)).slice(0, 32);
  return timingSafeEqualStr(parts[2], expected);
}

async function authenticateRequest(request: Request, env: Env): Promise<AuthContext> {
  const configuredAdminToken = (env.ADMIN_TOKEN || "").trim();
  const token = extractBearerToken(request.headers.get("Authorization"));

  if (token && configuredAdminToken.length > 0 && timingSafeEqualStr(token, configuredAdminToken)) {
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

  if (await verifyAdminSessionCookie(request, env)) {
    return {
      isAdminToken: true,
      firebaseUser: {
        uid: "edge-admin-cookie",
        email: ROOT_ADMIN_EMAIL,
        emailVerified: true,
        name: "Quản trị viên Edge",
      },
    };
  }

  if (!token) {
    return { isAdminToken: false, firebaseUser: null };
  }
  const projectId = env.GOOGLE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
  const firebaseUser = await verifyFirebaseBearerToken(token, projectId, env.KV);
  return { isAdminToken: false, firebaseUser };
}

async function isAdminAuthorized(env: Env, authCtx: AuthContext): Promise<boolean> {
  if (authCtx.isAdminToken) return true;
  const user = authCtx.firebaseUser;
  if (!user || !user.emailVerified) return false;
  if (isRootAdminEmail(user.email)) return true;
  const row = await env.DB.prepare("SELECT is_admin FROM users WHERE uid = ?")
    .bind(user.uid)
    .first<{ is_admin: number }>();
  return Boolean(row?.is_admin === 1);
}

let memberSchemaMigrated = false;

async function ensureMemberGovernanceSchema(db: D1Database): Promise<void> {
  if (memberSchemaMigrated) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS system_settings (
          setting_key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_by TEXT,
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )`,
      )
      .run();

    const alterCols = [
      "ALTER TABLE users ADD COLUMN access_status TEXT NOT NULL DEFAULT 'pending'",
      "ALTER TABLE users ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'free'",
      "ALTER TABLE users ADD COLUMN identity_status TEXT NOT NULL DEFAULT 'unverified'",
      "ALTER TABLE users ADD COLUMN registered_role TEXT",
      "ALTER TABLE users ADD COLUMN school_name TEXT DEFAULT ''",
      "ALTER TABLE users ADD COLUMN grade_or_subject TEXT DEFAULT ''",
      "ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''",
      "ALTER TABLE users ADD COLUMN verification_detail TEXT DEFAULT ''",
      "ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN registration_completed INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN approved_by TEXT",
      "ALTER TABLE users ADD COLUMN approved_at TEXT",
    ];
    for (const stmt of alterCols) {
      await db.prepare(stmt).run().catch(() => undefined);
    }
    memberSchemaMigrated = true;
  } catch {
    // Non-fatal if schema already matches
  }
}

const FEATURE_CONFIG_KV_KEY = "config:feature_entitlements_v1";

async function loadFeatureConfigWorker(env: Env): Promise<FeatureEntitlementConfig> {
  try {
    const cached = await env.KV.get<FeatureEntitlementConfig>(FEATURE_CONFIG_KV_KEY, "json");
    if (cached && cached.teacher && cached.student) {
      return normalizeFeatureEntitlementConfig(cached);
    }
  } catch {
    // KV miss
  }
  try {
    await ensureMemberGovernanceSchema(env.DB);
    const row = await env.DB.prepare(
      "SELECT value_json FROM system_settings WHERE setting_key = 'feature_entitlements'",
    ).first<{ value_json: string }>();
    if (row?.value_json) {
      const parsed = normalizeFeatureEntitlementConfig(safeJsonParse(row.value_json, null));
      await env.KV.put(FEATURE_CONFIG_KV_KEY, JSON.stringify(parsed), {
        expirationTtl: 300,
      }).catch(() => undefined);
      return parsed;
    }
  } catch {
    // Fallback to default matrix
  }
  return DEFAULT_FEATURE_ENTITLEMENTS;
}

async function enforceWorkerFeatureAccess(
  featureKey: FeatureKey,
  env: Env,
  authCtx: AuthContext,
  cors: Record<string, string>,
): Promise<Response | null> {
  if (authCtx.isAdminToken) return null;
  const user = authCtx.firebaseUser;
  if (user && user.emailVerified && isRootAdminEmail(user.email)) return null;

  const config = await loadFeatureConfigWorker(env);
  const tierRequired = getFeatureTierFromConfig(featureKey, config);
  if (tierRequired === "disabled") {
    return jsonResponse(
      { error: "Tính năng này hiện đang được Quản trị viên tạm đóng.", code: "feature_disabled" },
      403,
      cors,
    );
  }

  if (!user) return null;

  await ensureMemberGovernanceSchema(env.DB);
  const row = await env.DB.prepare(
    "SELECT is_admin, persona_mode, account_status, access_status, plan_tier FROM users WHERE uid = ?",
  )
    .bind(user.uid)
    .first<{
      is_admin: number;
      persona_mode: "student" | "teacher" | "volunteer";
      account_status: "active" | "suspended";
      access_status: "pending" | "approved" | "revoked" | null;
      plan_tier: "free" | "paid" | null;
    }>();

  if (row?.is_admin === 1) return null;
  if (!row) return null;

  const evalRes = evaluateFeatureAccess({
    featureKey,
    profile: {
      personaMode: row.persona_mode || "student",
      accountStatus: row.account_status || "active",
      accessStatus: row.access_status || "pending",
      planTier: row.plan_tier || "free",
    },
    isAdmin: false,
    config,
  });

  if (!evalRes.allowed) {
    return jsonResponse(
      {
        error: evalRes.reason || "Tài khoản chưa được cấp quyền sử dụng tính năng này.",
        code: evalRes.code,
        requiredTier: evalRes.tierRequired,
      },
      403,
      cors,
    );
  }
  return null;
}

/**
 * Central middleware protecting all mutating routes (POST, PUT, DELETE, /api/upload).
 * Enforces Authorization: Bearer <ADMIN_TOKEN> or valid HttpOnly admin cookie for strict admin/upload endpoints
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
  // Auth verify & logout perform explicit cookie/token handling.
  if (
    pathname === "/api/cf/webhooks/vietqr" ||
    pathname === "/api/auth/verify" ||
    pathname === "/api/auth/logout"
  ) {
    return null;
  }

  // Strict Admin authorization (ADMIN_TOKEN / Cookie OR Verified Google Admin) for R2 upload/delete and D1 /api/items CRUD
  if (
    pathname === "/api/upload" ||
    pathname.startsWith("/api/files/") ||
    pathname === "/api/items"
  ) {
    if (!authCtx.isAdminToken && !authCtx.firebaseUser) {
      return jsonResponse(
        { success: false, error: "Unauthorized: Yêu cầu đăng nhập Gmail Quản trị hoặc Mã xác thực hợp lệ." },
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

function getDefaultEdgeCache(): Cache | null {
  try {
    const c = (caches as unknown as { default?: Cache })?.default;
    return c || null;
  } catch {
    return null;
  }
}

async function matchEdgeCache(request: Request): Promise<Response | null> {
  const cache = getDefaultEdgeCache();
  if (!cache || request.method !== "GET") return null;
  try {
    const hit = await cache.match(new Request(request.url, { method: "GET" }));
    return hit || null;
  } catch {
    return null;
  }
}

function putEdgeCache(
  ctx: ExecutionContext,
  request: Request,
  response: Response,
  cacheControl: string,
): void {
  const cache = getDefaultEdgeCache();
  if (!cache || request.method !== "GET" || !response.ok) return;
  try {
    const cloneHeaders = new Headers(response.headers);
    cloneHeaders.set("Cache-Control", cacheControl);
    const cacheable = new Response(response.clone().body, {
      status: response.status,
      headers: cloneHeaders,
    });
    ctx.waitUntil(
      cache.put(new Request(request.url, { method: "GET" }), cacheable).catch(() => undefined),
    );
  } catch {
    // Ignore non-cacheable runtime environments
  }
}

function invalidateEdgeCaches(
  ctx: ExecutionContext,
  env: Env,
  requestOrigin: string,
  kvKeys: string[],
  edgePaths: string[] = [],
): void {
  const uniqueKv = Array.from(new Set(kvKeys.filter(Boolean)));
  const cache = getDefaultEdgeCache();
  const tasks: Promise<unknown>[] = uniqueKv.map((k) => env.KV.delete(k).catch(() => undefined));
  if (cache && edgePaths.length > 0) {
    for (const p of edgePaths) {
      const targetUrl = `${requestOrigin}${p}`;
      tasks.push(cache.delete(new Request(targetUrl, { method: "GET" })).catch(() => undefined));
    }
  }
  if (tasks.length > 0) {
    ctx.waitUntil(Promise.all(tasks));
  }
}

function invalidateKvKeys(ctx: ExecutionContext, kv: KVNamespace, keys: string[]): void {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) return;
  ctx.waitUntil(Promise.all(uniqueKeys.map((k) => kv.delete(k).catch(() => undefined))));
}

/**
 * Zero-KV-write sliding-window rate limiter per Worker isolate.
 * Avoids exhausting Cloudflare KV Free tier's 1,000 writes/day limit on burst traffic.
 */
function checkRateLimit(key: string, limitPerMinute: number): boolean {
  const now = Date.now();
  if (ISOLATE_RATE_LIMIT.size > 2000) {
    for (const [k, entry] of ISOLATE_RATE_LIMIT.entries()) {
      if (entry.resetAt <= now) ISOLATE_RATE_LIMIT.delete(k);
    }
  }
  const existing = ISOLATE_RATE_LIMIT.get(key);
  if (!existing || existing.resetAt <= now) {
    ISOLATE_RATE_LIMIT.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= limitPerMinute) return false;
  existing.count += 1;
  return true;
}

async function verifyTurnstileIfConfigured(
  token: unknown,
  remoteIp: string | null,
  env: Env,
): Promise<boolean> {
  const secret = (env.CLOUDFLARE_TURNSTILE_SECRET_KEY || "").trim();
  if (!secret) return true;
  const responseToken = typeof token === "string" ? token.trim() : "";
  if (!responseToken) return false;
  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", responseToken);
    if (remoteIp) form.set("remoteip", remoteIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch {
    return false;
  }
}

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".pdf",
  ".mp3",
  ".wav",
  ".m4a",
]);

function getUploadExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

function sanitizeUploadKey(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(0, 100);
  return cleaned || `asset-${Date.now()}.bin`;
}

function inferContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a")) return "audio/mp4";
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
  systemInstruction?: string;
  contents?: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
  responseMimeType?: "application/json" | "text/plain";
  responseSchema?: Record<string, unknown>;
}): Promise<string> {
  const body: Record<string, unknown> = {
    contents: params.contents || [{ role: "user", parts: [{ text: params.prompt }] }],
  };
  if (params.systemInstruction) {
    body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
  }
  if (params.responseMimeType || params.responseSchema) {
    const genCfg: Record<string, unknown> = {};
    if (params.responseMimeType) genCfg.responseMimeType = params.responseMimeType;
    if (params.responseSchema) genCfg.responseSchema = params.responseSchema;
    body.generationConfig = genCfg;
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
        "User-Agent": "aistudio-build",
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

async function callGeminiStreamResponse(params: {
  apiKey: string;
  model: string;
  systemInstruction?: string;
  contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
  cors: Record<string, string>;
  onComplete?: (fullText: string) => void;
}): Promise<Response> {
  const body: Record<string, unknown> = {
    contents: params.contents,
  };
  if (params.systemInstruction) {
    body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
  }
  const upstream = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify(body),
    },
  );
  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    throw new Error(`Gemini Stream HTTP ${upstream.status}: ${errText.slice(0, 200)}`);
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let fullText = "";

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstream.body!.getReader();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr || jsonStr === "[DONE]") continue;
            try {
              const parsed = JSON.parse(jsonStr) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              };
              const delta = parsed.candidates?.[0]?.content?.parts?.[0]?.text || "";
              if (delta) {
                fullText += delta;
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`),
                );
              }
            } catch {
              // Ignore partial SSE JSON fragments
            }
          }
        }
        const trimmed = sanitizeAiMarkdownOutput(fullText);
        if (trimmed && params.onComplete) {
          params.onComplete(trimmed);
        }
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ done: true, reply: trimmed })}\n\n`,
          ),
        );
      } catch (err) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ error: err instanceof Error ? err.message : "Stream error" })}\n\n`,
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...params.cors,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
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
        const assetRes = await env.ASSETS.fetch(request);
        const ct = assetRes.headers.get("Content-Type") || "";
        const isStaticAssetRequest =
          pathname.startsWith("/assets/") ||
          /\.(?:js|mjs|css|map|json|woff2?|ttf|png|jpe?g|svg|webp|ico|webmanifest)$/i.test(
            pathname,
          );

        // Guard: Never let single-page-application fallback return index.html (text/html) for missing JS/CSS modules
        if (isStaticAssetRequest && ct.includes("text/html")) {
          return new Response("Asset version expired or not found", {
            status: 404,
            headers: {
              ...cors,
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }

        const headers = new Headers(assetRes.headers);
        if (
          pathname === "/" ||
          pathname.endsWith(".html") ||
          pathname === "/sw.js" ||
          pathname === "/registerSW.js" ||
          pathname === "/manifest.webmanifest"
        ) {
          headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
        } else if (pathname.startsWith("/assets/")) {
          headers.set("Cache-Control", "public, max-age=31536000, immutable");
        }

        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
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
          timestamp: new Date().toISOString(),
        },
        200,
        cors,
      );
    }

    // Public Asset Streaming: GET /api/files/* & alias GET /api/cf/media/* (Strict Sandbox CSP)
    if (
      request.method === "GET" &&
      (pathname.startsWith("/api/files/") || pathname.startsWith("/api/cf/media/"))
    ) {
      const edgeHit = await matchEdgeCache(request);
      if (edgeHit) return edgeHit;

      const prefix = pathname.startsWith("/api/files/") ? "/api/files/" : "/api/cf/media/";
      const objectKey = decodeURIComponent(pathname.slice(prefix.length)).replace(/^\/+/, "");
      if (!objectKey || objectKey.includes("..")) {
        return jsonResponse({ error: "Đường dẫn tệp không hợp lệ." }, 400, cors);
      }
      const obj = await env.R2.get(objectKey);
      if (!obj || !obj.body) {
        return jsonResponse({ error: "Không tìm thấy tệp." }, 404, cors);
      }
      const headers = new Headers(cors);
      if (typeof obj.writeHttpMetadata === "function") {
        obj.writeHttpMetadata(headers);
      }
      const resolvedCt =
        headers.get("Content-Type") || obj.httpMetadata?.contentType || "application/octet-stream";
      headers.set("Content-Type", resolvedCt);
      if (resolvedCt.includes("svg") || resolvedCt.includes("html")) {
        headers.set("Content-Disposition", "attachment");
      }
      headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("etag", obj.httpEtag);
      headers.set("Cache-Control", "public, max-age=86400");
      const resp = new Response(obj.body, {
        status: 200,
        headers,
      });
      putEdgeCache(ctx, request, resp, "public, max-age=86400");
      return resp;
    }

    // List Public Library Items (No internal cache telemetry exposed)
    if (request.method === "GET" && pathname === "/api/items") {
      const edgeHit = await matchEdgeCache(request);
      if (edgeHit) return edgeHit;

      const cacheKey = "cache:items:all";
      const cached = await env.KV.get<unknown[]>(cacheKey, "json");
      if (cached) {
        const resp = jsonResponse(
          { data: cached },
          200,
          cors,
          { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" },
        );
        putEdgeCache(ctx, request, resp, "public, max-age=30, stale-while-revalidate=60");
        return resp;
      }
      const { results } = await env.DB.prepare("SELECT * FROM items ORDER BY id DESC").all();
      ctx.waitUntil(
        env.KV.put(cacheKey, JSON.stringify(results || []), { expirationTtl: 300 }).catch(
          () => undefined,
        ),
      );
      const resp = jsonResponse(
        { data: results || [] },
        200,
        cors,
        { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" },
      );
      putEdgeCache(ctx, request, resp, "public, max-age=30, stale-while-revalidate=60");
      return resp;
    }

    // Admin-only Media Assets Listing
    if (request.method === "GET" && pathname === "/api/files") {
      const preAuth = await authenticateRequest(request, env);
      if (!(await isAdminAuthorized(env, preAuth))) {
        return jsonResponse({ error: "Unauthorized: Chỉ Quản trị viên mới có quyền xem danh sách tệp." }, 401, cors);
      }
      const rows = await env.DB.prepare(
        "SELECT id, tenant_id, object_key, public_url, content_type, size_bytes, created_at FROM media_assets ORDER BY created_at DESC LIMIT 100",
      ).all<Record<string, unknown>>();
      return jsonResponse({ ok: true, files: rows.results || [] }, 200, cors);
    }

    // Admin-only System Snapshot
    if (request.method === "GET" && pathname === "/api/cf/snapshot") {
      const preAuth = await authenticateRequest(request, env);
      if (!(await isAdminAuthorized(env, preAuth))) {
        return jsonResponse({ error: "Unauthorized: Chỉ Quản trị viên mới có quyền xem thống kê hệ thống." }, 401, cors);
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
      return jsonResponse(snapshot, 200, cors, { "Cache-Control": "private, no-store" });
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

    // Public Feature Entitlement Config Read (Free vs Paid matrix for Teacher & Student)
    if (request.method === "GET" && pathname === "/api/cf/feature-config") {
      const config = await loadFeatureConfigWorker(env);
      return jsonResponse({ ok: true, config }, 200, cors, {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
      });
    }

    // -------------------------------------------------------------------------
    // B. AUTHENTICATION & MUTATION SECURITY MIDDLEWARE
    // -------------------------------------------------------------------------

    const authCtx = await authenticateRequest(request, env);
    const authBlock = requireMutationAuth(pathname, request.method, authCtx, env, cors);
    if (authBlock) return authBlock;

    const user = authCtx.firebaseUser;

    if (pathname.startsWith("/api/cf/library")) {
      const adminOk = await isAdminAuthorized(env, authCtx);
      const libResp = await handleWorkerLibraryRoutes({
        request,
        pathname,
        url,
        env: env as unknown as LibraryWorkerBindings,
        ctx,
        cors,
        user: user ? { uid: user.uid, email: user.email, name: user.name } : null,
        isAdmin: adminOk,
        jsonResponse,
        invalidateKvKeys: (execCtx, kv, keys) =>
          invalidateKvKeys(execCtx as ExecutionContext, kv as unknown as KVNamespace, keys),
      });
      if (libResp) return libResp;
    }

    // -------------------------------------------------------------------------
    // B2. ADMIN_TOKEN VERIFY / SESSION COOKIE & ITEMS CRUD (D1 + CACHE API + KV)
    // -------------------------------------------------------------------------

    if (request.method === "GET" && pathname === "/api/auth/session") {
      const googleAdminOk = Boolean(
        authCtx.firebaseUser?.emailVerified && (await isAdminAuthorized(env, authCtx)),
      );
      return jsonResponse(
        {
          authenticated: authCtx.isAdminToken || googleAdminOk,
          configured: Boolean((env.ADMIN_TOKEN || "").trim()) || true,
          authMethod: authCtx.isAdminToken ? "token" : googleAdminOk ? "google" : null,
          googleAdminEmail: googleAdminOk ? authCtx.firebaseUser?.email || null : null,
        },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/auth/logout") {
      return jsonResponse(
        { success: true },
        200,
        cors,
        { "Set-Cookie": clearAdminSessionCookie(request) },
      );
    }

    if (request.method === "POST" && pathname === "/api/auth/verify") {
      const rateKey = request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`auth-verify:${rateKey}`, 10)) {
        return jsonResponse({ success: false, error: "Thử đăng nhập quá nhiều lần. Vui lòng đợi 1 phút." }, 429, cors);
      }
      if (!env.ADMIN_TOKEN) {
        return jsonResponse(
          { success: false, error: "Tính năng quản trị hệ thống chưa được kích hoạt." },
          503,
          cors,
        );
      }
      const turnstileHeader = request.headers.get("CF-Turnstile-Token");
      if (
        !(await verifyTurnstileIfConfigured(
          turnstileHeader,
          request.headers.get("CF-Connecting-IP"),
          env,
        ))
      ) {
        return jsonResponse(
          { success: false, error: "Xác minh bảo mật không thành công." },
          403,
          cors,
        );
      }
      if (!authCtx.isAdminToken) {
        return jsonResponse({ success: false, error: "Mã xác thực quản trị không đúng." }, 401, cors);
      }
      const cookie = await createAdminSessionCookie(env, request);
      return jsonResponse({ success: true }, 200, cors, { "Set-Cookie": cookie });
    }

    if (pathname === "/api/items" && request.method === "POST") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ success: false, error: "Chỉ Quản trị viên đã xác thực mới có quyền thêm học liệu." }, 403, cors);
      }
      const body = (await request.json()) as {
        title?: string;
        description?: string;
        image_url?: string;
      };
      const title = String(body.title || "").trim().slice(0, 200);
      if (!title) return jsonResponse({ error: "Thiếu tiêu đề học liệu." }, 400, cors);
      const imageUrl = body.image_url ? String(body.image_url).trim().slice(0, 500) : "";
      if (imageUrl && !isSafeHttpOrRelativeUrl(imageUrl)) {
        return jsonResponse({ error: "Liên kết hình ảnh không hợp lệ." }, 400, cors);
      }

      const res = await env.DB.prepare(
        "INSERT INTO items (title, description, image_url) VALUES (?, ?, ?)",
      )
        .bind(title, String(body.description || "").slice(0, 2000), imageUrl)
        .run();

      invalidateEdgeCaches(ctx, env, url.origin, ["cache:items:all"], ["/api/items"]);
      return jsonResponse({ success: true, meta: res.meta }, 201, cors);
    }

    if (pathname === "/api/items" && request.method === "PUT") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ success: false, error: "Chỉ Quản trị viên đã xác thực mới có quyền sửa học liệu." }, 403, cors);
      }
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

      invalidateEdgeCaches(ctx, env, url.origin, ["cache:items:all"], ["/api/items"]);
      return jsonResponse({ success: true }, 200, cors);
    }

    if (pathname === "/api/items" && request.method === "DELETE") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ success: false, error: "Chỉ Quản trị viên đã xác thực mới có quyền xóa học liệu." }, 403, cors);
      }
      const id = url.searchParams.get("id");
      if (!id) return jsonResponse({ error: "Thiếu id" }, 400, cors);

      await env.DB.prepare("DELETE FROM items WHERE id = ?").bind(id).run();
      invalidateEdgeCaches(ctx, env, url.origin, ["cache:items:all"], ["/api/items"]);
      return jsonResponse({ success: true }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // C. R2 FILE UPLOAD & DELETE (ADMIN_TOKEN Protected)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/upload") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ success: false, error: "Chỉ Quản trị viên đã xác thực mới có quyền tải tệp lên kho." }, 403, cors);
      }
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
      const ext = getUploadExtension(safeName);
      if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
        return jsonResponse(
          { error: "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PNG, JPG, WEBP, PDF, MP3, WAV, M4A." },
          400,
          cors,
        );
      }
      const uniqueId = crypto.randomUUID();
      const objectKey = `uploads/${Date.now()}-${uniqueId}-${safeName}`;
      const contentType = inferContentType(safeName);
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

      invalidateEdgeCaches(
        ctx,
        env,
        url.origin,
        ["cache:files_list", "cache:snapshot"],
        ["/api/cf/snapshot"],
      );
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
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên đã xác thực mới có quyền xóa tệp." }, 403, cors);
      }
      const objectKey = decodeURIComponent(pathname.slice("/api/files/".length)).replace(/^\/+/, "");
      if (!objectKey || objectKey.includes("..")) {
        return jsonResponse({ error: "Invalid object key" }, 400, cors);
      }
      await env.R2.delete(objectKey);
      await env.DB.prepare("DELETE FROM media_assets WHERE object_key = ?").bind(objectKey).run();
      invalidateEdgeCaches(
        ctx,
        env,
        url.origin,
        ["cache:files_list", "cache:snapshot"],
        [`/api/files/${objectKey}`, "/api/cf/snapshot"],
      );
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
        return jsonResponse({ error: "Cổng đối soát thanh toán tự động chưa được kích hoạt." }, 503, cors);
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
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền đồng bộ dữ liệu." }, 403, cors);
      }
      await ensureCanonicalLibrarySchema(env.DB as unknown as LibraryWorkerBindings["DB"]);
      await env.DB.prepare(
        `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages)
         VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]')`,
      ).run();

      const body = await request.json().catch(() => ({})) as { mediaUrls?: string[] };
      const discoveredUrls = new Set<string>();
      if (Array.isArray(body.mediaUrls)) {
        for (const u of body.mediaUrls) {
          if (typeof u === "string" && isSafeHttpsExternalUrl(u.trim())) {
            discoveredUrls.add(u.trim());
          }
        }
      }

      const qMediaRows = await env.DB.prepare(
        "SELECT media_urls_json, content FROM questions WHERE deleted_at IS NULL AND (media_urls_json LIKE '%https://%' OR content LIKE '%https://%') LIMIT 1000",
      ).all<{ media_urls_json: string | null; content: string | null }>();

      const httpsUrlPattern = /https:\/\/[^\s"'<>)\]]+/gi;
      for (const row of qMediaRows.results || []) {
        const mediaArr = safeJsonParse<string[]>(row.media_urls_json, []);
        for (const u of mediaArr) {
          if (typeof u === "string" && isSafeHttpsExternalUrl(u)) {
            discoveredUrls.add(u);
          }
        }
        const contentMatches = (row.content || "").match(httpsUrlPattern) || [];
        for (const m of contentMatches) {
          if (/\.(png|jpg|jpeg|webp|gif|mp3|wav)(\?|$)/i.test(m) && isSafeHttpsExternalUrl(m)) {
            discoveredUrls.add(m);
          }
        }
      }

      let mediaRegistered = 0;
      const mediaStmts: D1PreparedStatement[] = [];
      for (const sourceUrl of Array.from(discoveredUrls).slice(0, 150)) {
        const existingMedia = await env.DB.prepare(
          "SELECT id FROM media_assets WHERE source_url = ? LIMIT 1",
        )
          .bind(sourceUrl)
          .first<{ id: string }>();
        if (existingMedia) continue;
        const cleanUrl = sourceUrl.split("?")[0] || "";
        const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]{2,5})$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : "png";
        const safeExt = ["png", "jpg", "jpeg", "webp", "gif", "mp3", "wav"].includes(ext) ? ext : "png";
        const contentType =
          safeExt === "mp3"
            ? "audio/mpeg"
            : safeExt === "wav"
              ? "audio/wav"
              : safeExt === "jpg" || safeExt === "jpeg"
                ? "image/jpeg"
                : `image/${safeExt}`;
        const assetId = `media-${crypto.randomUUID().slice(0, 12)}`;
        const objectKey = `mirror/${assetId}.${safeExt}`;
        mediaStmts.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO media_assets (id, tenant_id, object_key, source_url, content_type, size_bytes)
             VALUES (?, 'tks-national', ?, ?, ?, 0)`,
          ).bind(assetId, objectKey, sourceUrl, contentType),
        );
        mediaRegistered++;
      }
      for (let i = 0; i < mediaStmts.length; i += 30) {
        await env.DB.batch(mediaStmts.slice(i, i + 30));
      }

      const [exams, questions, learners] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM exams WHERE deleted_at IS NULL").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM questions WHERE deleted_at IS NULL").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM learners").first<{ cnt: number }>(),
      ]);

      ctx.waitUntil(env.KV.put("kv:library:version", String(Date.now())).catch(() => undefined));
      invalidateKvKeys(ctx, env.KV, ["cache:snapshot", "cache:library:stats:v2"]);
      return jsonResponse(
        {
          ok: true,
          examsSeeded: exams?.cnt || 0,
          questionsSeeded: questions?.cnt || 0,
          learnersSeeded: learners?.cnt || 0,
          mediaRegistered,
          message: `Đã đồng bộ cơ sở dữ liệu (${exams?.cnt || 0} đề, ${questions?.cnt || 0} câu hỏi, ${mediaRegistered} tệp media mới).`,
        },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/admin/mirror-media") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền đồng bộ media." }, 403, cors);
      }
      const pending = await env.DB.prepare(
        "SELECT id, object_key, source_url, content_type FROM media_assets WHERE source_url IS NOT NULL AND (size_bytes IS NULL OR size_bytes = 0) LIMIT 30",
      ).all<{ id: string; object_key: string; source_url: string; content_type: string }>();

      let mirroredCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      const sampleAssets: Array<{ sourceUrl: string; r2Url: string; objectKey: string }> = [];

      const rewriteQuestionUrls = async (sourceUrl: string, localUrl: string) => {
        await env.DB.prepare(
          `UPDATE questions
           SET media_urls_json = REPLACE(media_urls_json, ?, ?),
               content = REPLACE(content, ?, ?),
               updated_at = ?
           WHERE deleted_at IS NULL AND (media_urls_json LIKE ? OR content LIKE ?)`,
        )
          .bind(
            sourceUrl,
            localUrl,
            sourceUrl,
            localUrl,
            new Date().toISOString(),
            `%${sourceUrl}%`,
            `%${sourceUrl}%`,
          )
          .run()
          .catch(() => undefined);
      };

      for (const item of pending.results || []) {
        if (!isSafeHttpsExternalUrl(item.source_url)) {
          failedCount++;
          continue;
        }
        const localUrl = `/api/files/${item.object_key}`;
        const existing = await env.R2.head(item.object_key);
        if (existing) {
          await env.DB.prepare("UPDATE media_assets SET size_bytes = ? WHERE id = ?")
            .bind(existing.size || 1, item.id)
            .run()
            .catch(() => undefined);
          await rewriteQuestionUrls(item.source_url, localUrl);
          skippedCount++;
          continue;
        }
        try {
          const resp = await fetch(item.source_url, { redirect: "error" });
          if (!resp.ok) {
            failedCount++;
            continue;
          }
          const respType = (resp.headers.get("content-type") || "").toLowerCase();
          if (respType && !respType.startsWith("image/") && !respType.startsWith("audio/")) {
            failedCount++;
            continue;
          }
          const buf = await resp.arrayBuffer();
          if (buf.byteLength <= 0 || buf.byteLength > 10 * 1024 * 1024) {
            failedCount++;
            continue;
          }
          await env.R2.put(item.object_key, buf, {
            httpMetadata: { contentType: respType || item.content_type },
          });
          await env.DB.prepare("UPDATE media_assets SET size_bytes = ? WHERE id = ?")
            .bind(buf.byteLength, item.id)
            .run();
          await rewriteQuestionUrls(item.source_url, localUrl);
          sampleAssets.push({
            sourceUrl: item.source_url,
            r2Url: localUrl,
            objectKey: item.object_key,
          });
          mirroredCount++;
        } catch {
          failedCount++;
        }
      }
      const remainingRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM media_assets WHERE source_url IS NOT NULL AND (size_bytes IS NULL OR size_bytes = 0)",
      ).first<{ cnt: number }>();
      const remainingPending = remainingRow?.cnt || 0;

      ctx.waitUntil(env.KV.put("kv:library:version", String(Date.now())).catch(() => undefined));
      invalidateKvKeys(ctx, env.KV, ["cache:snapshot", "cache:files_list", "cache:library:stats:v2"]);
      return jsonResponse(
        {
          ok: true,
          scannedUrls: (pending.results || []).length,
          mirroredCount,
          skippedCount,
          failedCount,
          remainingPending,
          sampleAssets,
          message: `Đã lưu ${mirroredCount} tệp media về kho lưu trữ nội bộ (bỏ qua ${skippedCount}, lỗi ${failedCount}${remainingPending > 0 ? `, còn ${remainingPending} URL chờ` : ""}).`,
        },
        200,
        cors,
      );
    }

    // -------------------------------------------------------------------------
    // E2. MEMBER REGISTRATION, IDENTITY VERIFICATION & FREE/PAID FEATURE CONFIG
    // -------------------------------------------------------------------------

    if (request.method === "PUT" && pathname === "/api/cf/admin/feature-config") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền cấu hình gói tính năng." }, 403, cors);
      }
      await ensureMemberGovernanceSchema(env.DB);
      const rawBody = await request.json().catch(() => ({}));
      const prev = await loadFeatureConfigWorker(env);
      const normalized = normalizeFeatureEntitlementConfig(rawBody);
      normalized.version = (prev.version || 1) + 1;
      normalized.updatedAt = new Date().toISOString();
      normalized.updatedBy = user?.email || user?.name || "Admin";

      await env.DB.prepare(
        `INSERT INTO system_settings (setting_key, value_json, updated_by, updated_at)
         VALUES ('feature_entitlements', ?, ?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      )
        .bind(JSON.stringify(normalized), normalized.updatedBy, normalized.updatedAt)
        .run();

      invalidateKvKeys(ctx, env.KV, [FEATURE_CONFIG_KV_KEY]);
      return jsonResponse({ ok: true, config: normalized }, 200, cors);
    }

    if (request.method === "GET" && pathname === "/api/cf/member/me") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      await ensureMemberGovernanceSchema(env.DB);
      const row = await env.DB.prepare(
        "SELECT uid, email, display_name, persona_mode, is_admin, account_status, access_status, plan_tier, identity_status, registered_role, school_name, grade_or_subject, registration_completed FROM users WHERE uid = ?",
      )
        .bind(user.uid)
        .first<Record<string, unknown>>();
      return jsonResponse({ ok: true, member: row || null }, 200, cors);
    }

    if (request.method === "POST" && pathname === "/api/cf/member/register") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập Google." }, 401, cors);
      if (!user.emailVerified) {
        return jsonResponse(
          { error: "Tài khoản Google chưa xác minh email (emailVerified)." },
          403,
          cors,
        );
      }
      const body = (await request.json().catch(() => ({}))) as {
        displayName?: string;
        role?: string;
        schoolName?: string;
        gradeOrSubject?: string;
        phone?: string;
        nationalOrTeacherCode?: string;
        verificationDetail?: string;
        turnstileToken?: string;
      };
      const turnstileOk = await verifyTurnstileIfConfigured(
        body.turnstileToken,
        request.headers.get("CF-Connecting-IP"),
        env,
      );
      if (!turnstileOk) {
        return jsonResponse(
          { error: "Xác thực chống bot Turnstile chưa đạt. Vui lòng thử lại." },
          403,
          cors,
        );
      }

      await ensureMemberGovernanceSchema(env.DB);
      await env.DB.prepare(
        `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages)
         VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]')`,
      ).run();

      const existing = await env.DB.prepare(
        "SELECT access_status, plan_tier, identity_status FROM users WHERE uid = ?",
      )
        .bind(user.uid)
        .first<{ access_status?: string; plan_tier?: string; identity_status?: string }>();

      if (existing?.access_status === "revoked") {
        return jsonResponse(
          { error: "Tài khoản này đã bị Quản trị viên thu hồi quyền truy cập." },
          403,
          cors,
        );
      }

      const role = body.role === "teacher" ? "teacher" : "student";
      const rootAdmin = isRootAdminEmail(user.email);
      const nextAccess = rootAdmin
        ? "approved"
        : existing?.access_status === "approved"
          ? "approved"
          : "pending";
      const nextPlan = rootAdmin
        ? "paid"
        : existing?.plan_tier === "paid"
          ? "paid"
          : "free";
      const nextIdentity = rootAdmin
        ? "verified"
        : existing?.identity_status === "verified"
          ? "verified"
          : "pending_review";
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO users (
          uid, tenant_id, email, display_name, persona_mode, is_admin, account_status,
          access_status, plan_tier, identity_status, registered_role, school_name,
          grade_or_subject, phone, verification_detail, email_verified, registration_completed, updated_at
        ) VALUES (?, 'tks-national', ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
        ON CONFLICT(uid) DO UPDATE SET
          email = excluded.email,
          display_name = excluded.display_name,
          persona_mode = excluded.persona_mode,
          registered_role = excluded.registered_role,
          school_name = excluded.school_name,
          grade_or_subject = excluded.grade_or_subject,
          phone = excluded.phone,
          verification_detail = excluded.verification_detail,
          email_verified = 1,
          registration_completed = 1,
          access_status = CASE WHEN users.access_status = 'approved' THEN 'approved' ELSE excluded.access_status END,
          identity_status = CASE WHEN users.identity_status = 'verified' THEN 'verified' ELSE excluded.identity_status END,
          updated_at = excluded.updated_at`,
      )
        .bind(
          user.uid,
          user.email,
          sanitizePromptText(body.displayName || user.name, 120) || user.name,
          role,
          rootAdmin ? 1 : 0,
          nextAccess,
          nextPlan,
          nextIdentity,
          role,
          sanitizePromptText(body.schoolName, 160),
          sanitizePromptText(body.gradeOrSubject, 120),
          sanitizePromptText(body.phone, 40),
          sanitizePromptText(
            `${body.nationalOrTeacherCode ? `[Mã ${body.nationalOrTeacherCode}] ` : ""}${body.verificationDetail || ""}`,
            500,
          ),
          now,
        )
        .run();

      return jsonResponse(
        { ok: true, accessStatus: nextAccess, planTier: nextPlan, identityStatus: nextIdentity },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/cf/admin/member-access") {
      if (!(await isAdminAuthorized(env, authCtx))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền cấp/huỷ truy cập." }, 403, cors);
      }
      await ensureMemberGovernanceSchema(env.DB);
      const body = (await request.json().catch(() => ({}))) as {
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
        return jsonResponse({ error: "Thiếu targetUid." }, 400, cors);
      }
      await env.DB.prepare(
        `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages)
         VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]')`,
      ).run();

      const now = new Date().toISOString();
      const approver = user?.email || user?.name || "Admin";
      const existing = await env.DB.prepare("SELECT uid FROM users WHERE uid = ?")
        .bind(targetUid)
        .first<{ uid: string }>();

      if (!existing) {
        await env.DB.prepare(
          `INSERT INTO users (uid, tenant_id, email, display_name, persona_mode, access_status, plan_tier, identity_status, approved_by, approved_at, updated_at)
           VALUES (?, 'tks-national', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            targetUid,
            String(body.targetEmail || `${targetUid}@toankhaisang.app`).slice(0, 200),
            String(body.targetName || "Thành viên Khai Sáng").slice(0, 120),
            body.personaMode || "student",
            body.accessStatus || "approved",
            body.planTier || "free",
            body.identityStatus || "verified",
            approver,
            body.accessStatus === "approved" ? now : null,
            now,
          )
          .run();
      } else {
        const sets: string[] = ["updated_at = ?"];
        const vals: unknown[] = [now];
        if (body.accessStatus) {
          sets.push("access_status = ?");
          vals.push(body.accessStatus);
          if (body.accessStatus === "approved") {
            sets.push("approved_by = ?", "approved_at = ?");
            vals.push(approver, now);
          }
        }
        if (body.planTier) {
          sets.push("plan_tier = ?");
          vals.push(body.planTier);
        }
        if (body.identityStatus) {
          sets.push("identity_status = ?");
          vals.push(body.identityStatus);
        }
        if (body.personaMode) {
          sets.push("persona_mode = ?");
          vals.push(body.personaMode);
        }
        vals.push(targetUid);
        await env.DB.prepare(`UPDATE users SET ${sets.join(", ")} WHERE uid = ?`)
          .bind(...vals)
          .run();
      }
      return jsonResponse({ ok: true }, 200, cors);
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
      const body = (await request.json()) as { studentName?: string };
      const learnerId = user.uid;
      const attId = `att-${sessionId}-${learnerId}`;

      await env.DB.prepare(
        "INSERT OR IGNORE INTO live_session_attendance (id, session_id, learner_id, learner_name) VALUES (?, ?, ?, ?)",
      )
        .bind(attId, sessionId, learnerId, sanitizePromptText(body.studentName || user.name, 120) || user.name)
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
      if (!checkRateLimit(`qr-invite:${user.uid}`, 20)) {
        return jsonResponse({ error: "Vượt giới hạn tạo mã mời trong phút." }, 429, cors);
      }
      const body = (await request.json()) as Record<string, unknown>;
      const studentCode = sanitizePromptText(body.studentCode, 40).toUpperCase();
      if (!studentCode) return jsonResponse({ error: "Thiếu mã học sinh." }, 400, cors);

      const tenantId = sanitizePromptText(body.tenantId || "tks-national", 64) || "tks-national";
      const classCodeHash = sanitizePromptText(body.classCodeHash || "ryo9xp", 64).toLowerCase() || "ryo9xp";
      const studentName = sanitizePromptText(body.studentName || `Học sinh ${studentCode}`, 120) || `Học sinh ${studentCode}`;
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
      if (!checkRateLimit(`qr-link:${user.uid}`, 15)) {
        return jsonResponse({ error: "Thử mã mời quá nhiều lần. Vui lòng đợi 1 phút." }, 429, cors);
      }
      const body = (await request.json()) as { token?: string };
      const token = sanitizePromptText(body.token, 64).toUpperCase();
      if (!token) return jsonResponse({ error: "Thiếu mã mời QR." }, 400, cors);

      const invite = await env.DB.prepare("SELECT * FROM qr_invite_tokens WHERE token = ?")
        .bind(token)
        .first<Record<string, unknown>>();
      if (!invite || new Date(String(invite.expires_at)).getTime() < Date.now()) {
        return jsonResponse({ error: "Mã mời QR không hợp lệ hoặc đã hết hạn." }, 404, cors);
      }
      if (invite.used_by_uid && String(invite.used_by_uid) !== user.uid) {
        return jsonResponse({ error: "Mã mời QR này đã được liên kết bởi một tài khoản phụ huynh khác." }, 409, cors);
      }

      await env.DB.prepare(
        "UPDATE qr_invite_tokens SET used_by_uid = ?, used_at = ? WHERE token = ? AND (used_by_uid IS NULL OR used_by_uid = ?)",
      )
        .bind(user.uid, new Date().toISOString(), token, user.uid)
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
          { error: "Tính năng tạo mã nhúng hiện chưa sẵn sàng." },
          503,
          cors,
        );
      }
      const body = (await request.json()) as {
        tenantId?: string;
        module?: string;
        targetOrigin?: string;
      };
      const safeTenant = sanitizePromptText(body.tenantId || "tks-national", 64).replace(/\|/g, "") || "tks-national";
      const safeModule =
        body.module === "eureka_exam" ||
        body.module === "azota_exam" ||
        body.module === "live_classroom"
          ? body.module
          : "vnedu_parent";
      const safeOrigin = sanitizePromptText(body.targetOrigin || "", 200).replace(/\|/g, "");
      const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
      const payloadStr = `${safeTenant}|${safeModule}|${safeOrigin}|${expiresAt}`;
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
    // H. EDGE AI & COMMUNICATION ROUTES (Gemini REST + SSE + KV/D1 Cache + Resend)
    // -------------------------------------------------------------------------

    if (request.method === "POST" && pathname === "/api/ai-tutor") {
      const gateBlock = await enforceWorkerFeatureAccess("student_ai_socratic_tutor", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-tutor:${rateKey}`, 25)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ hỏi Gia sư AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ Gia sư AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const body = (await request.json()) as {
        prompt?: string;
        question?: { id?: string; content?: string };
        followUpMessage?: string;
        conversationHistory?: Array<{ role?: string; text?: string }>;
        stream?: boolean;
      };
      const basePrompt = sanitizePromptText(body.prompt, 4000);
      const followUp = sanitizePromptText(body.followUpMessage, 1500);
      if (!basePrompt && !followUp) {
        return jsonResponse({ error: "Thiếu nội dung câu hỏi hoặc prompt Gia sư AI." }, 400, cors);
      }

      const wantsStream =
        Boolean(body.stream) ||
        (request.headers.get("Accept") || "").includes("text/event-stream");
      const safeQuestionId = sanitizePromptText(body.question?.id, 120);
      const isInitialHint = !followUp && Boolean(safeQuestionId);
      const cacheKey = await sha256Hex(`${safeQuestionId}::${basePrompt}`);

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
          return jsonResponse({ reply: sanitizeAiMarkdownOutput(kvCached) }, 200, cors);
        }
      }

      const systemInstruction = `Bạn là Gia sư Socratic chuyên sâu của nền tảng Toán Khai Sáng (toankhaisang.app).
Nguyên tắc sư phạm BẮT BUỘC:
1. Trả lời bằng tiếng Việt rõ ràng, thân thiện, chuẩn thuật ngữ SGK Việt Nam 2018 (2025–2026).
2. Khi được hỏi gợi ý lần đầu (chưa phải câu hỏi yêu cầu chốt đáp án cuối), hướng dẫn đúng 3 nấc Socratic:
   - Nấc 1 (Nhận diện giả thiết): Chỉ ra từ khóa, dữ kiện quan trọng nhất trong đề bài.
   - Nấc 2 (Câu hỏi gợi mở): Đặt 1–2 câu hỏi dẫn dắt ngắn giúp học sinh tự nhớ lại công thức/định lý của dạng toán.
   - Nấc 3 (Hướng biến đổi & Bẫy phòng thi): Nêu bước biến đổi mấu chốt và cảnh báo bẫy hay sai — KHÔNG tiết lộ thẳng chữ cái đáp án cuối (A/B/C/D) ở lượt gợi ý đầu tiên trừ khi học sinh hỏi tiếp để kiểm tra hoặc yêu cầu chốt đáp án.
3. Ở các lượt hỏi tiếp theo (follow-up), giải đáp trực tiếp vào vướng mắc học sinh vừa nêu.
4. Mọi biểu thức toán học PHẢI bọc trong LaTeX inline $...$ hoặc block $$...$$ chuẩn KaTeX.
${AI_GUARDRAIL_SYSTEM_RULE}`;

      const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
      if (basePrompt) {
        contents.push({ role: "user", parts: [{ text: wrapUntrustedBlock("student_prompt", basePrompt, 4000) }] });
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
          parts: [{ text: `Câu hỏi tiếp theo của học sinh:\n${wrapUntrustedBlock("student_followup", followUp, 1500)}` }],
        });
      }

      const useLite = Boolean(followUp && followUp.length < 180);
      const modelName = useLite ? "gemini-3.1-flash-lite" : "gemini-4-hydrogen";

      const persistInitialCache = (replyText: string) => {
        const cleanReply = sanitizeAiMarkdownOutput(replyText);
        if (!isInitialHint || !cleanReply) return;
        ctx.waitUntil(
          Promise.all([
            env.KV.put(`ai:${cacheKey}`, cleanReply, { expirationTtl: 604800 }),
            env.DB.prepare(
              "INSERT OR IGNORE INTO ai_response_cache (cache_key, question_id, mode, model_used, response_text, hit_count, estimated_tokens_saved) VALUES (?, ?, 'socratic_3step', ?, ?, 1, 0)",
            )
              .bind(cacheKey, safeQuestionId || null, modelName, cleanReply)
              .run(),
            env.KV.delete("cache:snapshot"),
          ]).catch(() => undefined),
        );
      };

      try {
        if (wantsStream) {
          return await callGeminiStreamResponse({
            apiKey: env.GEMINI_API_KEY,
            model: modelName,
            systemInstruction,
            contents,
            cors,
            onComplete: persistInitialCache,
          });
        }
        const reply = sanitizeAiMarkdownOutput(
          await callGeminiGenerateContent({
            apiKey: env.GEMINI_API_KEY,
            model: modelName,
            prompt: followUp || basePrompt,
            systemInstruction,
            contents,
          }),
        );
        persistInitialCache(reply);
        return jsonResponse({ reply }, 200, cors);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi gọi trợ lý AI." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/ai-remix-question") {
      const gateBlock = await enforceWorkerFeatureAccess("teacher_ai_remix", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-remix:${rateKey}`, 15)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ biên soạn AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ biên soạn AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const body = (await request.json()) as {
        sourceQuestion?: {
          subjectId?: string;
          grade?: string;
          chapter?: string;
          topic?: string;
          questionCategory?: string;
          difficulty?: string;
          format?: string;
          content?: string;
          explanation?: string;
        };
        remixMode?: string;
        targetFormat?: string;
        targetDifficulty?: string;
        secondTopic?: string;
        teacherNote?: string;
      };
      const sourceContent = sanitizePromptText(body.sourceQuestion?.content, 4000);
      if (!sourceContent) {
        return jsonResponse({ error: "Thiếu nội dung câu hỏi gốc để tái tạo." }, 400, cors);
      }
      const targetFormat = sanitizePromptText(body.targetFormat || body.sourceQuestion?.format || "mcq", 32);
      const targetDifficulty = sanitizePromptText(body.targetDifficulty || body.sourceQuestion?.difficulty || "van_dung", 32);
      const secondTopic = sanitizePromptText(body.secondTopic, 160);
      const teacherNote = sanitizePromptText(body.teacherNote, 1000);
      const modeInstruction =
        body.remixMode === "cross_topic_synthesis"
          ? `PHỐI TRỘN LIÊN CHỦ ĐỀ: Kết hợp dạng toán gốc với chủ đề "${secondTopic || "Cực trị / Xác suất"}".`
          : body.remixMode === "format_transform"
            ? `CHUYỂN ĐỔI ĐỊNH DẠNG sang "${targetFormat}".`
            : "TÁI TẠO BIẾN THỂ MỚI: Thay đổi số liệu, hàm số hoặc ngữ cảnh thực tế nhưng giữ nguyên phương pháp giải.";

      const prompt = `Bạn là Chuyên gia Khảo thí Toán Khai Sáng (GDPT 2018). Hãy tạo 1 câu hỏi MỚI hoàn toàn chính xác từ dữ liệu câu hỏi gốc dưới đây.
NHIỆM VỤ: ${modeInstruction}
Định dạng: "${targetFormat}" | Độ khó: "${targetDifficulty}"
${teacherNote ? `Lưu ý giáo viên:\n${wrapUntrustedBlock("teacher_note", teacherNote, 1000)}` : ""}
CÂU HỎI GỐC (${sanitizePromptText(body.sourceQuestion?.subjectId || "math", 32)} - ${sanitizePromptText(body.sourceQuestion?.grade || "GRADE_12", 32)}):
${wrapUntrustedBlock("source_question", sourceContent, 4000)}
Lời giải gốc:
${wrapUntrustedBlock("source_explanation", body.sourceQuestion?.explanation || "", 4000)}

Trả về JSON đúng cấu trúc:
{
  "content": "...",
  "questionCategory": "...",
  "crossTopics": ["..."],
  "options": [{"id":"A","text":"..."},{"id":"B","text":"..."},{"id":"C","text":"..."},{"id":"D","text":"..."}],
  "correctOptionId": "A",
  "statements": [{"id":"a","text":"...","isTrue":true,"explanation":"..."}],
  "shortAnswerValue": "",
  "structuredExplanation": { "givenInfo": "...", "conceptHint": "...", "stepByStep": "...", "commonTrap": "..." }
}`;
      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-4-hydrogen",
          prompt,
          systemInstruction: `Chuyên gia Khảo thí Toán Khai Sáng.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          responseMimeType: "application/json",
        });
        const cleanObj = sanitizeAiStructuredValue(safeJsonParse<Record<string, unknown>>(rawJson, {}));
        return jsonResponse({ remixedQuestion: cleanObj }, 200, cors);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi AI tái tạo câu hỏi." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/ai-grade-submission") {
      const gateBlock = await enforceWorkerFeatureAccess("teacher_ai_grading", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-grade:${rateKey}`, 20)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ chấm bài AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ chấm bài AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const body = (await request.json()) as {
        assignmentTitle?: string;
        studentName?: string;
        essayExplanation?: string;
        autoScore10?: number;
        questionsSummary?: Array<{
          index: number;
          content: string;
          studentAnswer: string;
          canonicalAnswer: string;
          canonicalExplanation: string;
        }>;
      };
      if (!Array.isArray(body.questionsSummary) || body.questionsSummary.length === 0) {
        return jsonResponse({ error: "Thiếu dữ liệu bài làm để AI chấm điểm." }, 400, cors);
      }

      const wrongOrOpen = body.questionsSummary.slice(0, 60).filter((item) => {
        const stu = String(item.studentAnswer || "").trim().replace(",", ".").toLowerCase();
        const can = String(item.canonicalAnswer || "").trim().replace(",", ".").toLowerCase();
        return !stu || !can || stu !== can;
      });
      const itemsForAi =
        wrongOrOpen.length > 0 ? wrongOrOpen.slice(0, 12) : body.questionsSummary.slice(0, 3);
      const summaryText = itemsForAi
        .map(
          (item) =>
            `Câu ${Number(item.index) || 1}: ${sanitizePromptText(item.content, 1000)}\n- Bài làm học sinh: ${wrapUntrustedBlock("student_answer", item.studentAnswer || "Chưa trả lời", 500)}\n- Đáp án chuẩn: ${sanitizePromptText(item.canonicalAnswer, 300)}\n- Lời giải: ${sanitizePromptText(item.canonicalExplanation, 1000)}`,
        )
        .join("\n\n");

      const safeAutoScore = Math.min(10, Math.max(0, Number(body.autoScore10 || 0) || 0));
      const prompt = `Bạn là Trợ lý Chấm bài Học thuật Toán Khai Sáng. Đánh giá bài "${sanitizePromptText(body.assignmentTitle, 200)}" của học sinh "${sanitizePromptText(body.studentName, 120)}".
Điểm trắc nghiệm: ${safeAutoScore}/10 (${wrongOrOpen.length}/${body.questionsSummary.length} câu cần phân tích).
Bài tự luận thêm của học sinh:
${wrapUntrustedBlock("student_essay", body.essayExplanation || "(Không có)", 4000)}
Chi tiết:
${summaryText}

Trả về JSON: { "aiScore10": number, "feedbackMarkdown": string }`;

      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-4-hydrogen",
          prompt,
          systemInstruction: `Trợ lý Chấm bài Học thuật. Chấm điểm khách quan đúng đáp án chuẩn.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          responseMimeType: "application/json",
        });
        const validated = validateAiGradeResult(safeJsonParse(rawJson, {}), safeAutoScore);
        return jsonResponse(validated, 200, cors);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi AI chấm bài." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/ai-grade-practice") {
      const gateBlock = await enforceWorkerFeatureAccess("student_ai_dual_grade", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-practice-grade:${rateKey}`, 20)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ chấm bài AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ chấm bài AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const body = (await request.json()) as {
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
        return jsonResponse({ error: "Thiếu dữ liệu bài làm để AI chấm điểm." }, 400, cors);
      }

      const safeTeacherScore = Math.min(10, Math.max(0, Number(body.teacherScore10 || 0) || 0));
      const totalQuestions = Math.max(1, Math.min(100, Number(body.totalQuestions || body.questionsSummary.length) || 1));
      const summaryItems = body.questionsSummary.slice(0, 30);
      const formattedItems = summaryItems
        .map(
          (item) =>
            `Câu ${Number(item.index) || 1} [${sanitizePromptText(item.format || "mcq", 20)} | ${sanitizePromptText(item.topic || "Tổng hợp", 100)}]: ${sanitizePromptText(item.content, 650)}\n- Học sinh trả lời: ${wrapUntrustedBlock("student_answer", item.studentAnswer || "Chưa trả lời", 300)}\n- Đáp án chuẩn Thầy/Cô: ${sanitizePromptText(item.teacherKey, 200)} (Điểm quy chuẩn: ${Number(item.teacherPoints || 0)}/1)\n- Lời giải chuẩn: ${sanitizePromptText(item.explanation || "", 450)}`,
        )
        .join("\n\n");

      const ps = body.partStats || {};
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

      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-4-hydrogen",
          prompt,
          systemInstruction: `Giám khảo AI Toán Khai Sáng. Chấm điểm công tâm, so sánh rõ với đáp án chuẩn thầy cô, luôn kèm lời khen ngợi và động viên tích cực.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              aiScore10: { type: "NUMBER" },
              agreementSummary: { type: "STRING" },
              praiseMessage: { type: "STRING" },
              encouragementMessage: { type: "STRING" },
              studyNextStep: { type: "STRING" },
              questionHighlights: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: {
                    index: { type: "NUMBER" },
                    status: { type: "STRING" },
                    note: { type: "STRING" },
                  },
                  required: ["index", "status", "note"],
                },
              },
            },
            required: ["aiScore10", "agreementSummary", "praiseMessage", "encouragementMessage"],
          },
        });
        const validated = validateAiPracticeGradeResult(safeJsonParse(rawJson, null), safeTeacherScore);
        return jsonResponse(validated, 200, cors);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Lỗi AI chấm điểm bài luyện tập." },
          502,
          cors,
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/parent-report/dispatch") {
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`parent-dispatch:${rateKey}`, 10)) {
        return jsonResponse({ error: "Gửi phiếu liên lạc quá nhanh. Vui lòng đợi 1 phút." }, 429, cors);
      }
      const body = (await request.json()) as {
        reportId?: string;
        studentName?: string;
        classroomName?: string;
        avgScore10?: number;
        teacherComment?: string;
        strengths?: string;
        weaknesses?: string;
        parentEmail?: string;
        reportUrl?: string;
      };
      const studentName = sanitizeSingleLineHeaderText(body.studentName, 120);
      const classroomName = sanitizeSingleLineHeaderText(body.classroomName, 120);
      if (!body.reportId || !studentName) {
        return jsonResponse({ error: "Thiếu thông tin phiếu báo cáo học sinh." }, 400, cors);
      }

      const parentEmail = String(body.parentEmail || "").trim();
      if (parentEmail && !isValidEmailAddress(parentEmail)) {
        return jsonResponse({ error: "Địa chỉ email phụ huynh không hợp lệ." }, 400, cors);
      }
      const safeReportUrl = isSafeHttpOrRelativeUrl(body.reportUrl) ? String(body.reportUrl).trim() : "";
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
      const resendKey = (env.RESEND_API_KEY || "").trim();
      const resendFrom = (env.RESEND_FROM_EMAIL || ROOT_ADMIN_EMAIL).trim();
      if (resendKey && parentEmail && isValidEmailAddress(parentEmail)) {
        try {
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
        } catch {
          emailDispatched = false;
        }
      }

      const mailtoUrl = `mailto:${encodeURIComponent(parentEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
      return jsonResponse(
        {
          emailDispatched,
          mailtoUrl,
          zaloMessage: messageText,
          messengerMessage: messageText,
        },
        200,
        cors,
      );
    }

    if (request.method === "POST" && pathname === "/api/ai-lesson-plan") {
      const gateBlock = await enforceWorkerFeatureAccess("teacher_ai_lesson_5512", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-lesson:${rateKey}`, 10)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ soạn giáo án AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ soạn giáo án AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const body = (await request.json()) as {
        subjectName?: string;
        gradeLevel?: string;
        textbookSeries?: string;
        lessonTitle?: string;
        durationPeriods?: number;
        teacherNote?: string;
      };
      const lessonTitle = sanitizePromptText(body.lessonTitle, 200);
      if (!lessonTitle) {
        return jsonResponse({ error: "Thiếu tên bài học để soạn giáo án CV 5512." }, 400, cors);
      }
      const subjectName = sanitizePromptText(body.subjectName || "Toán học", 80) || "Toán học";
      const gradeLevel = sanitizePromptText(body.gradeLevel || "Lớp 12", 40) || "Lớp 12";
      const textbookSeries = sanitizePromptText(body.textbookSeries || "Kết nối tri thức với cuộc sống", 120) || "Kết nối tri thức với cuộc sống";
      const durationPeriods = Math.max(1, Math.min(6, Number(body.durationPeriods || 2) || 2));
      const teacherNote = sanitizePromptText(body.teacherNote, 1000);

      const cacheKey = await sha256Hex(
        `cv5512::${subjectName.toLowerCase()}::${gradeLevel.toLowerCase()}::${textbookSeries.toLowerCase()}::${lessonTitle.toLowerCase()}::${durationPeriods}::${teacherNote.toLowerCase()}`,
      );
      const cachedRaw = await env.KV.get(`ai:lp:${cacheKey}`);
      if (cachedRaw) {
        const parsed = sanitizeAiStructuredValue(safeJsonParse<Record<string, unknown>>(cachedRaw, {}));
        return jsonResponse(
          {
            lessonPlan: {
              ...parsed,
              subjectName,
              gradeLevel,
              textbookSeries,
              lessonTitle,
              durationPeriods,
            },
          },
          200,
          cors,
        );
      }

      const prompt = `Soạn Kế hoạch bài dạy chuẩn Công văn 5512/BGDĐT dạng JSON cho môn ${subjectName}, ${gradeLevel}, bộ sách ${textbookSeries}, bài "${lessonTitle}", thời lượng ${durationPeriods} tiết.
${teacherNote ? `Lưu ý thêm từ giáo viên:\n${wrapUntrustedBlock("teacher_note", teacherNote, 1000)}` : ""}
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
          systemInstruction: `Chuyên gia Sư phạm CV 5512.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          responseMimeType: "application/json",
        });
        const parsed = sanitizeAiStructuredValue(safeJsonParse<Record<string, unknown>>(rawJson, {}));
        const serializedClean = JSON.stringify(parsed);
        await env.KV.put(`ai:lp:${cacheKey}`, serializedClean, { expirationTtl: 604800 });
        await env.DB.prepare(
          "INSERT OR IGNORE INTO ai_response_cache (cache_key, question_id, mode, model_used, response_text, hit_count, estimated_tokens_saved) VALUES (?, NULL, 'cv5512_lesson', 'gemini-4-hydrogen', ?, 1, 0)",
        )
          .bind(cacheKey, serializedClean)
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
      const gateBlock = await enforceWorkerFeatureAccess("teacher_ai_admin_report", env, authCtx, cors);
      if (gateBlock) return gateBlock;
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!checkRateLimit(`ai-report:${rateKey}`, 10)) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ tổng hợp báo cáo AI trong phút." }, 429, cors);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Dịch vụ tổng hợp báo cáo AI tạm thời chưa khả dụng." }, 503, cors);
      }
      const cleanInput = sanitizeAdminReportInput(await request.json());
      const cacheKey = await sha256Hex(
        `report::${cleanInput.reportType}::${cleanInput.classroomName}::${cleanInput.academicYear}::${cleanInput.semester}::${JSON.stringify(cleanInput.stats)}::${cleanInput.teacherNotes}`,
      );
      const cachedRaw = await env.KV.get(`ai:rpt:${cacheKey}`);
      if (cachedRaw) {
        return jsonResponse(
          {
            report: sanitizeAiStructuredValue(safeJsonParse<Record<string, unknown>>(cachedRaw, {})),
          },
          200,
          cors,
        );
      }
      const prompt = `Tổng hợp báo cáo giáo dục chuẩn Việt Nam dạng JSON dựa trên số liệu sau (không bịa số liệu):
- Loại báo cáo: ${cleanInput.reportType}
- Lớp: ${cleanInput.classroomName} | Năm học: ${cleanInput.academicYear} | Học kỳ: ${cleanInput.semester}
- Giáo viên: ${cleanInput.teacherName}
- Thống kê: Sĩ số ${cleanInput.stats.totalStudents}, đã nộp ${cleanInput.stats.submittedCount}, ĐTB ${cleanInput.stats.avgScore10}/10 (Tốt ${cleanInput.stats.excellentCount}, Khá ${cleanInput.stats.goodCount}, Đạt ${cleanInput.stats.passCount}, Chưa đạt ${cleanInput.stats.failCount})
- Chủ đề yếu: ${cleanInput.stats.weakTopics.join(", ") || "Không có"}
${cleanInput.teacherNotes ? `Ghi chú giáo viên:\n${wrapUntrustedBlock("teacher_notes", cleanInput.teacherNotes, 1200)}` : ""}
Trả về JSON: { "title": "...", "periodLabel": "...", "executiveSummary": "...", "metricsHighlights": ["..."], "weakTopicsAnalysis": "...", "actionPlan": "...", "parentBroadcastMessage": "..." }`;
      try {
        const rawJson = await callGeminiGenerateContent({
          apiKey: env.GEMINI_API_KEY,
          model: "gemini-3.1-flash-lite",
          prompt,
          systemInstruction: `Thư ký Tổ Chuyên môn Giáo dục.\n${AI_GUARDRAIL_SYSTEM_RULE}`,
          responseMimeType: "application/json",
        });
        const parsed = sanitizeAiStructuredValue(safeJsonParse<Record<string, unknown>>(rawJson, {}));
        await env.KV.put(`ai:rpt:${cacheKey}`, JSON.stringify(parsed), { expirationTtl: 86400 });
        invalidateKvKeys(ctx, env.KV, ["cache:snapshot"]);
        return jsonResponse(
          { report: parsed },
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
