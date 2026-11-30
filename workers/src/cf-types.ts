/**
 * Minimal Web-Standard Cloudflare Workers Runtime Binding Types
 * Allows TypeScript strict type-checking without extra dev dependencies.
 */

export interface CfD1PreparedStatement {
  bind(...values: unknown[]): CfD1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface CfD1Database {
  prepare(query: string): CfD1PreparedStatement;
  batch<T = unknown>(statements: CfD1PreparedStatement[]): Promise<Array<{ results: T[]; success: boolean }>>;
}

export interface CfKVNamespace {
  get(key: string, type?: "text"): Promise<string | null>;
  get<T = unknown>(key: string, type: "json"): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface CfR2ObjectBody {
  body: ReadableStream | null;
  httpEtag: string;
  size: number;
  httpMetadata?: { contentType?: string };
}

export interface CfR2Bucket {
  get(key: string): Promise<CfR2ObjectBody | null>;
  head(key: string): Promise<{ key: string; size: number } | null>;
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

export interface WorkerEnv {
  DB: CfD1Database;
  CACHE_KV: CfKVNamespace;
  MEDIA_R2: CfR2Bucket;
  GOOGLE_FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  R2_PUBLIC_BASE_URL?: string;
  GEMINI_API_KEY: string;
  RESEND_API_KEY?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  EMBED_SIGNING_SECRET?: string;
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
}
