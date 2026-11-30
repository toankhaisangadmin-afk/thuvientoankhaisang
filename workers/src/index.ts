/**
 * Toán Khai Sáng — Cloudflare Worker Edge Gateway (D1 + KV + R2 + Gemini AI Cache)
 * Deployable via `npx wrangler deploy --config cloudflare/wrangler.toml`.
 */

import type { WorkerEnv } from "./cf-types";
import {
  signHmacSha256Hex,
  verifyFirebaseBearerToken,
  verifyHmacSha256Hex,
  type VerifiedFirebaseUser,
} from "./auth";

const ROOT_ADMIN_EMAIL = "toankhaisangadmin@gmail.com";

function isSafeHttpsExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.startsWith("127.") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      h === "169.254.169.254"
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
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
  if (origin && (allowed.includes(origin) || origin.endsWith(".run.app"))) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders,
    },
  });
}

async function checkRateLimit(
  kv: WorkerEnv["CACHE_KV"],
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

async function isAdminUser(env: WorkerEnv, user: VerifiedFirebaseUser | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === ROOT_ADMIN_EMAIL) return true;
  const row = await env.DB.prepare("SELECT is_admin FROM users WHERE uid = ?")
    .bind(user.uid)
    .first<{ is_admin: number }>();
  return Boolean(row?.is_admin === 1);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const cors = buildCorsHeaders(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1. Public R2 Media Streaming with CDN Cache Headers
    if (request.method === "GET" && pathname.startsWith("/api/cf/media/")) {
      const objectKey = decodeURIComponent(pathname.replace("/api/cf/media/", ""));
      if (!objectKey || objectKey.includes("..")) {
        return jsonResponse({ error: "Invalid object key" }, 400, cors);
      }
      const obj = await env.MEDIA_R2.get(objectKey);
      if (!obj || !obj.body) {
        return jsonResponse({ error: "Media not found in R2" }, 404, cors);
      }
      return new Response(obj.body, {
        status: 200,
        headers: {
          "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
          "Cache-Control": "public, max-age=31536000, immutable",
          ETag: obj.httpEtag,
          ...cors,
        },
      });
    }

    const user = await verifyFirebaseBearerToken(
      request.headers.get("Authorization"),
      env.GOOGLE_FIREBASE_PROJECT_ID,
      env.CACHE_KV,
    );

    // 2. Snapshot Status
    if (request.method === "GET" && pathname === "/api/cf/snapshot") {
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

      return jsonResponse(
        {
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
        },
        200,
        cors,
      );
    }

    // 3. Live Classroom Sessions (Google Meet / Zoom / Livestream)
    if (request.method === "GET" && pathname === "/api/cf/live-sessions") {
      const tenantId = url.searchParams.get("tenantId") || "tks-national";
      const classroomId = url.searchParams.get("classroomId");
      const stmt = classroomId
        ? env.DB.prepare(
            "SELECT * FROM live_sessions WHERE tenant_id = ? AND classroom_id = ? ORDER BY scheduled_start DESC LIMIT 50",
          ).bind(tenantId, classroomId)
        : env.DB.prepare(
            "SELECT * FROM live_sessions WHERE tenant_id = ? ORDER BY scheduled_start DESC LIMIT 50",
          ).bind(tenantId);
      const rows = await stmt.all<Record<string, unknown>>();
      const sessions = rows.results.map((r) => ({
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
      return jsonResponse({ sessions }, 200, cors);
    }

    if (request.method === "POST" && pathname === "/api/cf/live-sessions") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập Google." }, 401, cors);
      const body = (await request.json()) as Record<string, unknown>;
      const meetingUrl = String(body.meetingUrl || "");
      if (!isSafeHttpsExternalUrl(meetingUrl)) {
        return jsonResponse({ error: "Liên kết phòng học phải là HTTPS công khai hợp lệ." }, 400, cors);
      }
      const id = `live-${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO live_sessions (id, tenant_id, classroom_id, classroom_name, title, subject_name, teacher_uid, teacher_name, provider, meeting_url, meeting_code, passcode_encrypted, calendar_event_id, is_livestream, scheduled_start, scheduled_end, status, attendee_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 0, ?)`,
      )
        .bind(
          id,
          String(body.tenantId || "tks-national"),
          String(body.classroomId || "2694109"),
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
      return jsonResponse({ ok: true, session: { id, ...body, teacherUid: user.uid, createdAt: now } }, 201, cors);
    }

    if (request.method === "POST" && pathname.match(/^\/api\/cf\/live-sessions\/[^/]+\/checkin$/)) {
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
      const row = await env.DB.prepare("SELECT attendee_count FROM live_sessions WHERE id = ?")
        .bind(sessionId)
        .first<{ attendee_count: number }>();
      return jsonResponse(
        { ok: true, checkedInAt: new Date().toISOString(), attendeeCount: row?.attendee_count || 1 },
        200,
        cors,
      );
    }

    // 4. Server-Verified VietQR Payment Webhook (HMAC-SHA256)
    if (request.method === "POST" && pathname === "/api/cf/webhooks/vietqr") {
      const rawBody = await request.text();
      const signature = request.headers.get("X-Webhook-Signature") || "";
      const secret = env.PAYMENT_WEBHOOK_SECRET;
      if (!secret) {
        return jsonResponse({ error: "PAYMENT_WEBHOOK_SECRET chưa được cấu hình." }, 503, cors);
      }
      const validSig = await verifyHmacSha256Hex(secret, rawBody, signature);
      if (!validSig) {
        return jsonResponse({ error: "Chữ ký webhook thanh toán không hợp lệ." }, 403, cors);
      }
      const payload = JSON.parse(rawBody) as {
        invoiceId: string;
        transactionRef: string;
        amountVnd: number;
      };
      const paidAt = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT OR IGNORE INTO payment_webhook_logs (id, invoice_id, transaction_ref, amount_vnd, signature_verified, raw_payload) VALUES (?, ?, ?, ?, 1, ?)",
        ).bind(`wh-${crypto.randomUUID().slice(0, 10)}`, payload.invoiceId, payload.transactionRef, payload.amountVnd, rawBody),
        env.DB.prepare(
          "UPDATE tuition_invoices SET status = 'paid', payment_method = 'VietQR Napas 247', transaction_ref = ?, paid_at = ? WHERE id = ? AND total_amount_vnd <= ?",
        ).bind(payload.transactionRef, paidAt, payload.invoiceId, payload.amountVnd),
      ]);
      return jsonResponse({ ok: true, settledAt: paidAt }, 200, cors);
    }

    // 5. Admin-Only External Media Mirroring to Cloudflare R2
    if (request.method === "POST" && pathname === "/api/cf/admin/mirror-media") {
      if (!(await isAdminUser(env, user))) {
        return jsonResponse({ error: "Chỉ Quản trị viên mới có quyền đồng bộ media lên R2." }, 403, cors);
      }
      const pending = await env.DB.prepare(
        "SELECT id, object_key, source_url, content_type FROM media_assets WHERE source_url IS NOT NULL LIMIT 30",
      ).all<{ id: string; object_key: string; source_url: string; content_type: string }>();

      let mirroredCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      for (const item of pending.results) {
        if (!isSafeHttpsExternalUrl(item.source_url)) {
          failedCount++;
          continue;
        }
        const existing = await env.MEDIA_R2.head(item.object_key);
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
          await env.MEDIA_R2.put(item.object_key, buf, {
            httpMetadata: { contentType: resp.headers.get("content-type") || item.content_type },
          });
          await env.DB.prepare("UPDATE media_assets SET size_bytes = ? WHERE id = ?")
            .bind(buf.byteLength, item.id)
            .run();
          mirroredCount++;
        } catch {
          failedCount++;
        }
      }
      return jsonResponse({ ok: true, mirroredCount, skippedCount, failedCount }, 200, cors);
    }

    // 6. Signed Embed Token Generator for 3rd-Party Webapps
    if (request.method === "POST" && pathname === "/api/cf/embed/token") {
      if (!user) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
      const body = (await request.json()) as {
        tenantId?: string;
        module?: string;
        targetOrigin?: string;
      };
      const secret = env.EMBED_SIGNING_SECRET || env.GOOGLE_FIREBASE_PROJECT_ID;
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

    // 7. Edge AI Tutor with Two-Tier KV + D1 Cache & Rate Limiting
    if (request.method === "POST" && pathname === "/api/ai-tutor") {
      const rateKey = user?.uid || request.headers.get("CF-Connecting-IP") || "anon";
      if (!(await checkRateLimit(env.CACHE_KV, rateKey, 20))) {
        return jsonResponse({ error: "Vượt giới hạn tốc độ hỏi Gia sư AI trong phút." }, 429, cors);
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
        const kvCached = await env.CACHE_KV.get(`ai:${cacheKey}`);
        if (kvCached) {
          await env.DB.prepare(
            "UPDATE ai_response_cache SET hit_count = hit_count + 1, estimated_tokens_saved = estimated_tokens_saved + 650, last_hit_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE cache_key = ?",
          )
            .bind(cacheKey)
            .run();
          return jsonResponse({ reply: kvCached, cached: true }, 200, cors);
        }
      }

      const modelName = body.followUpMessage ? "gemini-3.1-flash-lite" : "gemini-4-hydrogen";
      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: body.followUpMessage || body.prompt || "" }] }],
          }),
        },
      );
      const geminiJson = (await geminiRes.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const reply = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!reply) {
        return jsonResponse({ error: "Gia sư AI chưa trả về kết quả hợp lệ." }, 502, cors);
      }

      if (isInitialHint) {
        await env.CACHE_KV.put(`ai:${cacheKey}`, reply, { expirationTtl: 604800 });
        await env.DB.prepare(
          "INSERT OR IGNORE INTO ai_response_cache (cache_key, question_id, mode, model_used, response_text, hit_count, estimated_tokens_saved) VALUES (?, ?, 'socratic_3step', ?, ?, 1, 0)",
        )
          .bind(cacheKey, body.question?.id || null, modelName, reply)
          .run();
      }
      return jsonResponse({ reply, cached: false, model: modelName }, 200, cors);
    }

    return jsonResponse({ error: "Edge endpoint not found" }, 404, cors);
  },
};
