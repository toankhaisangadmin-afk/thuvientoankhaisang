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
import type {
  CanonicalExamRecord,
  CanonicalQuestionRecord,
  LegacyImportDefaults,
  LegacyImportFormat,
  LegacyImportPreviewResult,
  LibraryCatalogSummary,
  LibraryQueryFilters,
  LibraryStatsSummary,
} from "../core/library-schema";
import type {
  FeatureEntitlementConfig,
  IdentityVerificationStatus,
  MemberAccessStatus,
  MemberPlanTier,
} from "../core/feature-entitlements";

const WORKER_BASE = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_CLOUDFLARE_WORKER_URL || ""
).replace(/\/+$/, "");

function apiUrl(path: string): string {
  if (WORKER_BASE) return `${WORKER_BASE}${path}`;
  return path;
}

export async function getEdgeAuthHeaders(includeContentType = true): Promise<Record<string, string>> {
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

const authHeaders = getEdgeAuthHeaders;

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

export async function triggerAdminSeedD1(mediaUrls?: string[]): Promise<{
  ok: boolean;
  examsSeeded: number;
  questionsSeeded: number;
  learnersSeeded: number;
  mediaRegistered?: number;
  message: string;
}> {
  const res = await fetch(apiUrl("/api/cf/admin/seed-d1"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ force: false, mediaUrls: mediaUrls || [] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lỗi đồng bộ dữ liệu thư viện.");
  return data;
}

export async function triggerAdminMirrorMediaR2(): Promise<{
  ok: boolean;
  scannedUrls: number;
  mirroredCount: number;
  skippedCount: number;
  failedCount: number;
  remainingPending?: number;
  sampleAssets: Array<{ sourceUrl: string; r2Url: string; objectKey: string }>;
  message: string;
}> {
  const res = await fetch(apiUrl("/api/cf/admin/mirror-media"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ limit: 30 }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lỗi đồng bộ tệp media về kho lưu trữ.");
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
    throw new Error(data.error || "Không thể tải tệp lên kho lưu trữ.");
  }
  return {
    ok: true,
    objectKey: data.objectKey,
    url: data.url,
    contentType: data.contentType || file.type || "application/octet-stream",
    sizeBytes: data.sizeBytes ?? file.size,
  };
}

// =============================================================================
// STANDARDIZED CANONICAL LIBRARY CLIENT (/api/cf/library/*)
// =============================================================================

export async function fetchLibraryStatsEdge(): Promise<LibraryStatsSummary | null> {
  try {
    const res = await fetch(apiUrl("/api/cf/library/stats"), {
      credentials: "same-origin",
      headers: await authHeaders(false),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { stats?: LibraryStatsSummary };
    return data.stats || null;
  } catch {
    return null;
  }
}

export async function queryLibraryExamsEdge(
  filters: LibraryQueryFilters & { mine?: boolean } = {},
): Promise<{ total: number; exams: CanonicalExamRecord[]; summary?: LibraryCatalogSummary }> {
  const q = new URLSearchParams();
  if (filters.q) q.set("q", filters.q);
  if (filters.grade !== undefined && filters.grade !== "all") q.set("grade", String(filters.grade));
  if (filters.subjectId && filters.subjectId !== "all") q.set("subjectId", filters.subjectId);
  if (filters.purposeCode && filters.purposeCode !== "all") q.set("purposeCode", filters.purposeCode);
  if (filters.approvalStatus && filters.approvalStatus !== "all") q.set("approvalStatus", filters.approvalStatus);
  if (filters.system && filters.system !== "all") q.set("system", filters.system);
  if (filters.year !== undefined && filters.year !== "all") q.set("year", String(filters.year));
  if (filters.sort && filters.sort !== "default") q.set("sort", filters.sort);
  if (filters.includeSummary) q.set("includeSummary", "1");
  if (filters.mine) q.set("mine", "1");
  if (filters.page) q.set("page", String(filters.page));
  if (filters.limit) q.set("limit", String(filters.limit));

  const res = await fetch(apiUrl(`/api/cf/library/exams?${q.toString()}`), {
    credentials: "same-origin",
    headers: await authHeaders(false),
  });
  const data = (await res.json()) as {
    total?: number;
    exams?: CanonicalExamRecord[];
    summary?: LibraryCatalogSummary;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || "Không thể tải danh sách đề thi chuẩn.");
  return { total: data.total || 0, exams: data.exams || [], summary: data.summary };
}

export async function fetchLibraryExamDetailEdge(
  examId: string,
): Promise<{ exam: CanonicalExamRecord; questions: CanonicalQuestionRecord[] }> {
  const res = await fetch(apiUrl(`/api/cf/library/exams/${encodeURIComponent(examId)}`), {
    credentials: "same-origin",
    headers: await authHeaders(false),
  });
  const data = (await res.json()) as {
    exam?: CanonicalExamRecord;
    questions?: CanonicalQuestionRecord[];
    error?: string;
  };
  if (!res.ok || !data.exam) throw new Error(data.error || "Không thể tải chi tiết đề thi.");
  return { exam: data.exam, questions: data.questions || [] };
}

export async function queryLibraryQuestionsEdge(
  filters: LibraryQueryFilters & { mine?: boolean } = {},
): Promise<{ total: number; questions: CanonicalQuestionRecord[] }> {
  const q = new URLSearchParams();
  if (filters.q) q.set("q", filters.q);
  if (filters.grade !== undefined && filters.grade !== "all") q.set("grade", String(filters.grade));
  if (filters.subjectId && filters.subjectId !== "all") q.set("subjectId", filters.subjectId);
  if (filters.format && filters.format !== "all") q.set("format", filters.format);
  if (filters.difficulty && filters.difficulty !== "all") q.set("difficulty", filters.difficulty);
  if (filters.approvalStatus && filters.approvalStatus !== "all") q.set("approvalStatus", filters.approvalStatus);
  if (filters.mine) q.set("mine", "1");
  if (filters.page) q.set("page", String(filters.page));
  if (filters.limit) q.set("limit", String(filters.limit));

  const res = await fetch(apiUrl(`/api/cf/library/questions?${q.toString()}`), {
    credentials: "same-origin",
    headers: await authHeaders(false),
  });
  const data = (await res.json()) as {
    total?: number;
    questions?: CanonicalQuestionRecord[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || "Không thể tải ngân hàng câu hỏi chuẩn.");
  return { total: data.total || 0, questions: data.questions || [] };
}

export async function previewOrCommitLibraryImportEdge(input: {
  format: LegacyImportFormat;
  rawPayload: unknown;
  defaults?: LegacyImportDefaults;
  mode: "preview" | "commit";
  archiveToR2?: boolean;
}): Promise<{
  ok: boolean;
  mode: "preview" | "commit";
  detectedFormat: Exclude<LegacyImportFormat, "auto">;
  diagnostics?: LegacyImportPreviewResult["diagnostics"] & {
    alreadyInDatabase?: number;
    netNewQuestions?: number;
  };
  package?: LegacyImportPreviewResult["package"];
  batchId?: string;
  examsAdded?: number;
  examsSkipped?: number;
  questionsAdded?: number;
  questionsSkipped?: number;
  r2ArchiveKey?: string;
}> {
  const res = await fetch(apiUrl("/api/cf/library/import"), {
    method: "POST",
    credentials: "same-origin",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lỗi chuẩn hóa & nạp dữ liệu thư viện.");
  return data;
}

export async function saveCanonicalQuestionEdge(
  question: Partial<CanonicalQuestionRecord>,
): Promise<{ ok: boolean; id: string }> {
  const isUpdate = Boolean(question.id && !question.parentQuestionId);
  const endpoint = isUpdate
    ? apiUrl(`/api/cf/library/questions/${encodeURIComponent(question.id!)}`)
    : apiUrl("/api/cf/library/questions");
  const res = await fetch(endpoint, {
    method: isUpdate ? "PUT" : "POST",
    credentials: "same-origin",
    headers: await authHeaders(),
    body: JSON.stringify(question),
  });
  const data = (await res.json()) as { ok?: boolean; id?: string; error?: string };
  if (!res.ok || !data.id) throw new Error(data.error || "Không thể lưu câu hỏi chuẩn hóa.");
  return { ok: true, id: data.id };
}

export async function deleteCanonicalQuestionEdge(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/cf/library/questions/${encodeURIComponent(id)}`), {
    method: "DELETE",
    credentials: "same-origin",
    headers: await authHeaders(false),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Không thể xóa câu hỏi.");
  }
}

export async function updateCanonicalExamEdge(
  examId: string,
  updates: Partial<CanonicalExamRecord>,
): Promise<{ ok: boolean; id: string }> {
  const res = await fetch(apiUrl(`/api/cf/library/exams/${encodeURIComponent(examId)}`), {
    method: "PUT",
    credentials: "same-origin",
    headers: await authHeaders(),
    body: JSON.stringify(updates),
  });
  const data = (await res.json()) as { ok?: boolean; id?: string; error?: string };
  if (!res.ok || !data.id) throw new Error(data.error || "Không thể cập nhật đề thi.");
  return { ok: true, id: data.id };
}

export async function deleteCanonicalExamEdge(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/cf/library/exams/${encodeURIComponent(id)}`), {
    method: "DELETE",
    credentials: "same-origin",
    headers: await authHeaders(false),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Không thể xóa đề thi.");
  }
}

export function getLibraryExportDownloadUrl(filters?: { subjectId?: string; grade?: number | "all" }): string {
  const q = new URLSearchParams();
  if (filters?.subjectId && filters.subjectId !== "all") q.set("subjectId", filters.subjectId);
  if (filters?.grade !== undefined && filters.grade !== "all") q.set("grade", String(filters.grade));
  const qs = q.toString();
  return apiUrl(`/api/cf/library/export${qs ? `?${qs}` : ""}`);
}

export interface PracticeAiGradePayload {
  examTitle: string;
  subjectName: string;
  studentName: string;
  mode: string;
  teacherScore10: number;
  totalQuestions: number;
  totalPointsEarned: number;
  partStats: {
    mcqCorrect: number;
    mcqTotal: number;
    tfPoints: number;
    tfTotal: number;
    shortCorrect: number;
    shortTotal: number;
  };
  questionsSummary: Array<{
    index: number;
    format: "mcq" | "true_false" | "short_answer";
    topic: string;
    content: string;
    studentAnswer: string;
    teacherKey: string;
    teacherPoints: number;
    explanation: string;
  }>;
}

export interface PracticeAiGradeApiResponse {
  aiScore10: number;
  agreementSummary: string;
  praiseMessage: string;
  encouragementMessage: string;
  studyNextStep?: string;
  questionHighlights?: Array<{
    index: number;
    status: "aligned" | "partial_credit" | "needs_review";
    note: string;
  }>;
}

export async function gradePracticeExamWithAiEdge(
  payload: PracticeAiGradePayload,
): Promise<PracticeAiGradeApiResponse> {
  const res = await fetch(apiUrl("/api/ai-grade-practice"), {
    method: "POST",
    credentials: "same-origin",
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PracticeAiGradeApiResponse> & {
    error?: string;
  };
  if (!res.ok || typeof data.aiScore10 !== "number") {
    throw new Error(
      res.status === 401
        ? "Hãy đăng nhập tài khoản Google để kích hoạt chấm điểm & nhận xét động viên từ AI."
        : data.error || "Không thể chấm điểm đối chiếu với AI lúc này.",
    );
  }
  return {
    aiScore10: data.aiScore10,
    agreementSummary: data.agreementSummary || "",
    praiseMessage: data.praiseMessage || "",
    encouragementMessage: data.encouragementMessage || "",
    studyNextStep: data.studyNextStep || "",
    questionHighlights: Array.isArray(data.questionHighlights) ? data.questionHighlights : [],
  };
}

export async function fetchFeatureEntitlementConfigEdge(): Promise<FeatureEntitlementConfig | null> {
  try {
    const res = await fetch(apiUrl("/api/cf/feature-config"), {
      credentials: "same-origin",
      headers: await authHeaders(false),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { config?: FeatureEntitlementConfig };
    return data.config || null;
  } catch {
    return null;
  }
}

export async function saveFeatureEntitlementConfigEdge(
  config: FeatureEntitlementConfig,
): Promise<FeatureEntitlementConfig | null> {
  try {
    const res = await fetch(apiUrl("/api/cf/admin/feature-config"), {
      method: "PUT",
      credentials: "same-origin",
      headers: await authHeaders(),
      body: JSON.stringify(config),
    });
    const data = (await res.json().catch(() => ({}))) as {
      config?: FeatureEntitlementConfig;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Không thể đồng bộ cấu hình lên Cloudflare Edge.");
    }
    return data.config || config;
  } catch {
    return null;
  }
}

export async function registerMemberProfileEdge(input: {
  displayName: string;
  role: "student" | "teacher";
  schoolName: string;
  gradeOrSubject: string;
  phone: string;
  nationalOrTeacherCode: string;
  verificationDetail: string;
  turnstileToken?: string;
}): Promise<{ ok: boolean; accessStatus?: MemberAccessStatus; planTier?: MemberPlanTier }> {
  const res = await fetch(apiUrl("/api/cf/member/register"), {
    method: "POST",
    credentials: "same-origin",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    accessStatus?: MemberAccessStatus;
    planTier?: MemberPlanTier;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || "Không thể đồng bộ hồ sơ đăng ký lên máy chủ Edge.");
  }
  return {
    ok: true,
    accessStatus: data.accessStatus,
    planTier: data.planTier,
  };
}

export async function adminReviewMemberAccessEdge(input: {
  targetUid: string;
  targetName?: string;
  targetEmail?: string;
  accessStatus?: MemberAccessStatus;
  planTier?: MemberPlanTier;
  identityStatus?: IdentityVerificationStatus;
  personaMode?: "student" | "teacher" | "volunteer";
}): Promise<boolean> {
  try {
    const res = await fetch(apiUrl("/api/cf/admin/member-access"), {
      method: "POST",
      credentials: "same-origin",
      headers: await authHeaders(),
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch {
    return false;
  }
}



