/**
 * Edge-Native Firebase JWT Verifier (WebCrypto RS256 + Google JWKS cached in KV)
 * Zero Node-only dependencies; runs in <2ms on Cloudflare Workers.
 */

import type { CfKVNamespace } from "./cf-types";

export interface VerifiedFirebaseUser {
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

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const JWKS_CACHE_KEY = "auth:firebase_jwks_v1";

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

async function loadFirebaseJwks(kv?: CfKVNamespace): Promise<JwkEntry[]> {
  if (kv) {
    const cached = await kv.get<{ keys: JwkEntry[] }>(JWKS_CACHE_KEY, "json");
    if (cached?.keys?.length) return cached.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error("Không thể tải khóa công khai xác thực Google.");
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = data.keys || [];
  if (kv && keys.length > 0) {
    await kv.put(JWKS_CACHE_KEY, JSON.stringify({ keys }), { expirationTtl: 3600 });
  }
  return keys;
}

export async function verifyFirebaseBearerToken(
  authHeader: string | null,
  projectId: string,
  kv?: CfKVNamespace,
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const segments = token.split(".");
  if (segments.length !== 3) return null;

  try {
    const header = decodeJwtPart<{ kid?: string; alg?: string }>(segments[0]);
    const payload = decodeJwtPart<{
      sub?: string;
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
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

export async function signHmacSha256Hex(secret: string, message: string): Promise<string> {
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

export async function verifyHmacSha256Hex(
  secret: string,
  message: string,
  expectedHex: string,
): Promise<boolean> {
  const computed = await signHmacSha256Hex(secret, message);
  if (computed.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}
