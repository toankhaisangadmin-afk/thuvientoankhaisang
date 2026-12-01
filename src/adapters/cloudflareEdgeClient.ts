/**
 * @tks/adapters — Cloudflare Edge & Local Dev Parity Client
 * Abstracts backend persistence so Core/UI modules communicate identically
 * with either Cloudflare Workers (VITE_CLOUDFLARE_WORKER_URL) or local /api/cf/* parity routes.
 */

import { auth } from "../lib/firebase";
import type {
  CloudflareEdgeSnapshot,
  EmbedWidgetConfig,
  LiveClassroomSession,
  LiveSessionProvider,
  QrInviteTokenPayload,
} from "../core/edu-types";
import type { GoogleClassroomSyncMap } from "../domain/ports";
import {
  enqueueOfflineOutboxItem,
  flushOfflineOutbox,
} from "../infrastructure/storage/indexedDbStore";

const WORKER_BASE = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_CLOUDFLARE_WORKER_URL || ""
).replace(/\/+$/, "");

function apiUrl(path: string): string {
  if (WORKER_BASE) return `${WORKER_BASE}${path}`;
  return path;
}

async function authHeaders(includeContentType = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeContentType) {
    headers["Content-Type"] = "application/json";
  }
  const user = auth.currentUser;
  if (user) {
    try {
      const idToken = await user.getIdToken();
      headers["Authorization"] = `Bearer ${idToken}`;
    } catch {
      // Unauthenticated preview fallback
    }
  }
  return headers;
}

export async function fetchEdgeSnapshot(): Promise<CloudflareEdgeSnapshot> {
  try {
    const res = await fetch(apiUrl("/api/cf/snapshot"), {
      headers: await authHeaders(false),
    });
    if (!res.ok) {
      throw new Error("Không thể đọc trạng thái hạ tầng Cloudflare.");
    }
    return (await res.json()) as CloudflareEdgeSnapshot;
  } catch {
    return {
      mode: "edge_parity_local",
      d1TablesReady: 15,
      tenantsCount: 2,
      learnersCount: 0,
      examsCount: 0,
      questionsCount: 0,
      mediaMirroredCount: 0,
      mediaExternalPendingCount: 0,
      liveSessionsCount: 0,
      aiCache: {
        totalEntries: 0,
        totalHits: 0,
        estimatedTokensSaved: 0,
        lastUpdatedAt: new Date().toISOString(),
      },
    };
  }
}

export async function triggerAdminSeedD1(): Promise<{
  ok: boolean;
  examsSeeded: number;
  questionsSeeded: number;
  learnersSeeded: number;
  message: string;
}> {
  const res = await fetch(apiUrl("/api/cf/admin/seed-d1"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ force: false }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lỗi nạp seed data vào D1.");
  return data;
}

export async function triggerAdminMirrorMediaR2(): Promise<{
  ok: boolean;
  scannedUrls: number;
  mirroredCount: number;
  skippedCount: number;
  failedCount: number;
  sampleAssets: Array<{ sourceUrl: string; r2Url: string; objectKey: string }>;
  message: string;
}> {
  const res = await fetch(apiUrl("/api/cf/admin/mirror-media"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ limit: 50 }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lỗi mirror media về R2.");
  return data;
}

export async function fetchLiveSessions(params?: {
  tenantId?: string;
  classroomId?: string;
}): Promise<LiveClassroomSession[]> {
  try {
    const q = new URLSearchParams();
    if (params?.tenantId) q.set("tenantId", params.tenantId);
    if (params?.classroomId) q.set("classroomId", params.classroomId);
    const qs = q.toString();
    const res = await fetch(apiUrl(`/api/cf/live-sessions${qs ? `?${qs}` : ""}`), {
      headers: await authHeaders(false),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { sessions?: LiveClassroomSession[] };
    return data.sessions || [];
  } catch {
    return [];
  }
}

export async function saveLiveClassroomSession(input: {
  tenantId: string;
  classroomId: string;
  classroomName: string;
  title: string;
  subjectName: string;
  teacherUid: string;
  teacherName: string;
  provider: LiveSessionProvider;
  meetingUrl: string;
  meetingCode?: string;
  passcode?: string;
  calendarEventId?: string;
  isLivestream: boolean;
  scheduledStart: string;
  scheduledEnd: string;
}): Promise<LiveClassroomSession> {
  const res = await fetch(apiUrl("/api/cf/live-sessions"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Không thể lưu phòng học trực tuyến.");
  return data.session as LiveClassroomSession;
}

export async function deleteLiveClassroomSession(sessionId: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/cf/live-sessions/${encodeURIComponent(sessionId)}`), {
    method: "DELETE",
    headers: await authHeaders(false),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Không thể xóa phòng học.");
  }
}

export async function checkinLiveSessionAttendance(
  sessionId: string,
  payload: { studentId: string; studentName: string; studentCode?: string },
): Promise<{ ok: boolean; checkedInAt: string; attendeeCount: number }> {
  const res = await fetch(
    apiUrl(`/api/cf/live-sessions/${encodeURIComponent(sessionId)}/checkin`),
    {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    },
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Không thể điểm danh lớp trực tuyến.");
  return data;
}

export async function createQrInviteToken(input: {
  tenantId: string;
  studentCode: string;
  classCodeHash: string;
  studentName: string;
}): Promise<QrInviteTokenPayload> {
  const res = await fetch(apiUrl("/api/cf/vnedu/qr-invite"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Không thể tạo mã mời QR.");
  return data.invite as QrInviteTokenPayload;
}

export async function verifyAndLinkByQrToken(token: string): Promise<{
  ok: boolean;
  studentCode: string;
  classCodeHash: string;
  studentName: string;
  tenantId: string;
}> {
  const res = await fetch(apiUrl("/api/cf/vnedu/link-by-token"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ token }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Mã mời không hợp lệ hoặc đã hết hạn.");
  return data;
}

export async function verifyTuitionInvoiceSettlement(input: {
  invoiceId: string;
  studentCode: string;
  amountVnd: number;
  transactionRef?: string;
}): Promise<{ ok: boolean; status: "paid"; transactionRef: string; settledAt: string }> {
  const res = await fetch(apiUrl("/api/cf/vnedu/tuition/verify"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Chưa xác thực được giao dịch học phí.");
  return data;
}

export async function generateSignedEmbedConfig(input: {
  tenantId: string;
  module: EmbedWidgetConfig["module"];
  targetOrigin: string;
}): Promise<EmbedWidgetConfig> {
  const res = await fetch(apiUrl("/api/cf/embed/token"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Không thể tạo token nhúng.");
  return data.config as EmbedWidgetConfig;
}

export async function fetchWorkspaceSyncMapEdge(): Promise<GoogleClassroomSyncMap | null> {
  if (!auth.currentUser) return null;
  try {
    const res = await fetch(apiUrl("/api/cf/workspace/sync-map"), {
      headers: await authHeaders(false),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { syncMap?: GoogleClassroomSyncMap };
    return data.syncMap || null;
  } catch {
    return null;
  }
}

export async function saveWorkspaceSyncMapEdge(syncMap: GoogleClassroomSyncMap): Promise<boolean> {
  if (!auth.currentUser) return false;
  try {
    const res = await fetch(apiUrl("/api/cf/workspace/sync-map"), {
      method: "PUT",
      headers: await authHeaders(),
      body: JSON.stringify({ syncMap }),
    });
    return res.ok;
  } catch {
    await enqueueOfflineOutboxItem({
      id: `sync-map-${Date.now()}`,
      idempotencyKey: `sync-map-${auth.currentUser.uid}`,
      kind: "workspace_sync_map",
      endpoint: "/api/cf/workspace/sync-map",
      payload: { syncMap },
    });
    return false;
  }
}

export async function syncOfflineExamSubmissionEdge(input: {
  idempotencyKey: string;
  examId: string;
  examTitle: string;
  score10: number;
  totalQuestions: number;
  completedAt: string;
  answers: Record<string, string>;
}): Promise<{ ok: boolean; syncedAt: string }> {
  if (!auth.currentUser || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    await enqueueOfflineOutboxItem({
      id: input.idempotencyKey,
      idempotencyKey: input.idempotencyKey,
      kind: "exam_submission",
      endpoint: "/api/cf/submissions/sync",
      payload: input,
    });
    return { ok: false, syncedAt: "" };
  }
  try {
    const res = await fetch(apiUrl("/api/cf/submissions/sync"), {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw new Error("Sync deferred");
    }
    const data = (await res.json()) as { ok: boolean; syncedAt: string };
    return data;
  } catch {
    await enqueueOfflineOutboxItem({
      id: input.idempotencyKey,
      idempotencyKey: input.idempotencyKey,
      kind: "exam_submission",
      endpoint: "/api/cf/submissions/sync",
      payload: input,
    });
    return { ok: false, syncedAt: "" };
  }
}

export async function flushEdgeOutboxQueue(): Promise<{ flushed: number; remaining: number }> {
  if (!auth.currentUser) return { flushed: 0, remaining: 0 };
  return flushOfflineOutbox(async (item) => {
    const method = item.kind === "workspace_sync_map" ? "PUT" : "POST";
    const res = await fetch(apiUrl(item.endpoint), {
      method,
      headers: await authHeaders(),
      body: JSON.stringify(item.payload),
    });
    return res.ok;
  });
}

export async function generateAiLessonPlan5512Edge(input: {
  subjectName: string;
  gradeLevel: string;
  textbookSeries: string;
  lessonTitle: string;
  durationPeriods: number;
  teacherNote?: string;
}): Promise<Record<string, unknown>> {
  const res = await fetch(apiUrl("/api/ai-lesson-plan"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { lessonPlan?: Record<string, unknown>; error?: string };
  if (!res.ok || !data.lessonPlan) {
    throw new Error(data.error || "Không thể soạn giáo án CV 5512 bằng AI.");
  }
  return data.lessonPlan;
}

export async function fetchMyLessonPlansEdge(): Promise<Array<Record<string, unknown>>> {
  if (!auth.currentUser) return [];
  try {
    const res = await fetch(apiUrl("/api/cf/lesson-plans"), {
      headers: await authHeaders(false),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { lessonPlans?: Array<Record<string, unknown>> };
    return Array.isArray(data.lessonPlans) ? data.lessonPlans : [];
  } catch {
    return [];
  }
}

export async function saveLessonPlanEdge(
  plan: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(apiUrl("/api/cf/lesson-plans"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(plan),
  });
  const data = (await res.json()) as { lessonPlan?: Record<string, unknown>; error?: string };
  if (!res.ok || !data.lessonPlan) {
    throw new Error(data.error || "Không thể lưu giáo án lên Cloud.");
  }
  return data.lessonPlan;
}

export async function deleteLessonPlanEdge(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/cf/lesson-plans/${encodeURIComponent(id)}`), {
    method: "DELETE",
    headers: await authHeaders(false),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Không thể xóa giáo án.");
  }
}

export async function generateAiAdminReportEdge(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(apiUrl("/api/ai-admin-report"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { report?: Record<string, unknown>; error?: string };
  if (!res.ok || !data.report) {
    throw new Error(data.error || "Không thể tạo báo cáo tự động.");
  }
  return data.report;
}

export async function publishSharedResourceEdge(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(apiUrl("/api/cf/share"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { resource?: Record<string, unknown>; error?: string };
  if (!res.ok || !data.resource) {
    throw new Error(data.error || "Không thể tạo liên kết chia sẻ.");
  }
  return data.resource;
}

export async function fetchSharedResourceBySlugEdge(
  slug: string,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(apiUrl(`/api/cf/share/${encodeURIComponent(slug)}`));
    if (!res.ok) return null;
    const data = (await res.json()) as { resource?: Record<string, unknown> };
    return data.resource || null;
  } catch {
    return null;
  }
}

export async function remixSharedResourceEdge(
  slug: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(apiUrl(`/api/cf/share/${encodeURIComponent(slug)}/remix`), {
    method: "POST",
    headers: await authHeaders(),
  });
  const data = (await res.json()) as { resource?: Record<string, unknown>; error?: string };
  if (!res.ok || !data.resource) {
    throw new Error(data.error || "Không thể nhân bản tài nguyên chia sẻ.");
  }
  return data.resource;
}

export async function uploadFileToR2Edge(
  file: File,
  adminToken: string,
  tenantId = "tks-national",
): Promise<{ ok: boolean; objectKey: string; url: string; contentType: string; sizeBytes: number }> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("tenantId", tenantId);
  const res = await fetch(apiUrl("/api/upload"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
    body: formData,
  });
  const data = (await res.json()) as {
    ok?: boolean;
    objectKey?: string;
    url?: string;
    contentType?: string;
    sizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !data.url || !data.objectKey) {
    throw new Error(data.error || "Không thể tải tệp lên Cloudflare R2.");
  }
  return {
    ok: true,
    objectKey: data.objectKey,
    url: data.url,
    contentType: data.contentType || file.type || "application/octet-stream",
    sizeBytes: data.sizeBytes ?? file.size,
  };
}

