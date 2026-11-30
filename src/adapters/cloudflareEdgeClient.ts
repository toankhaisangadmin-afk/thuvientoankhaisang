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
  const res = await fetch(apiUrl("/api/cf/snapshot"), {
    headers: await authHeaders(false),
  });
  if (!res.ok) {
    throw new Error("Không thể đọc trạng thái hạ tầng Cloudflare.");
  }
  return (await res.json()) as CloudflareEdgeSnapshot;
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
