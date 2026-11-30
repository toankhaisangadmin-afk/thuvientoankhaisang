/**
 * @tks/application — Use-Cases Layer (Orchestrates Domain Rules & Clean Ports)
 */

import type {
  AdminReportDraft,
  AdminReportType,
  DigitalGradebookRow,
  GoogleClassroomSyncMap,
  LessonPlan5512,
  SharedResourceRecord,
} from "../../domain/ports";
import { flushEdgeOutboxQueue } from "../../adapters/cloudflareEdgeClient";
import {
  cloudflareEdgeGateway,
  lessonPlanAndReportGateway,
  sharePortalGateway,
} from "../../infrastructure/cloudflare/CloudflareEdgeAdapter";
import { azotaMathRepo } from "../../modules/azota-lms/azota-seed-service";
import type {
  ClassRosterMemberDoc,
  ExamSubmissionDoc,
} from "../../modules/vinatest/vinatest-types";

export async function hydrateOfflineKnowledgeUseCase(): Promise<void> {
  await azotaMathRepo.hydrateFromIndexedDb();
}

export async function loadCrossDeviceSyncMapUseCase(): Promise<GoogleClassroomSyncMap> {
  return cloudflareEdgeGateway.loadSyncMap();
}

export async function saveCrossDeviceSyncMapUseCase(
  nextMap: GoogleClassroomSyncMap,
): Promise<void> {
  await cloudflareEdgeGateway.saveSyncMap(nextMap);
}

export async function flushPendingOfflineDataUseCase(): Promise<{
  flushed: number;
  remaining: number;
}> {
  return flushEdgeOutboxQueue();
}

export async function syncCompletedExamAttemptUseCase(input: {
  examId: string;
  examTitle: string;
  score10: number;
  totalQuestions: number;
  completedAt: string;
  answers: Record<string, string>;
}): Promise<{ ok: boolean; syncedAt: string }> {
  const idempotencyKey = `sub-${input.examId}-${input.completedAt.replace(/[^a-zA-Z0-9]/g, "")}`;
  return cloudflareEdgeGateway.syncOfflineSubmission({
    idempotencyKey,
    ...input,
  });
}

export async function generateCv5512LessonPlanUseCase(input: {
  subjectName: string;
  gradeLevel: string;
  textbookSeries: string;
  lessonTitle: string;
  durationPeriods: number;
  teacherNote?: string;
}): Promise<LessonPlan5512> {
  return lessonPlanAndReportGateway.generateLessonPlan5512(input);
}

export async function listTeacherLessonPlansUseCase(): Promise<LessonPlan5512[]> {
  return lessonPlanAndReportGateway.listMyLessonPlans();
}

export async function saveTeacherLessonPlanUseCase(plan: LessonPlan5512): Promise<LessonPlan5512> {
  return lessonPlanAndReportGateway.saveLessonPlan(plan);
}

export async function deleteTeacherLessonPlanUseCase(id: string): Promise<void> {
  return lessonPlanAndReportGateway.deleteLessonPlan(id);
}

export async function generateAdminReportUseCase(input: {
  reportType: AdminReportType;
  classroomName: string;
  academicYear: string;
  semester: string;
  teacherName: string;
  roster: ClassRosterMemberDoc[];
  submissions: ExamSubmissionDoc[];
  teacherNotes?: string;
}): Promise<AdminReportDraft> {
  const rows = buildDigitalGradebookUseCase(input.roster, input.submissions);
  const scoredRows = rows.filter((r) => r.txScores.length > 0 || r.gkScore !== null || r.ckScore !== null);
  const avgScore10 =
    scoredRows.length > 0
      ? Number((scoredRows.reduce((s, r) => s + r.avgScore10, 0) / scoredRows.length).toFixed(2))
      : 0;
  const excellentCount = scoredRows.filter((r) => r.tt22Classification === "Tốt").length;
  const goodCount = scoredRows.filter((r) => r.tt22Classification === "Khá").length;
  const passCount = scoredRows.filter((r) => r.tt22Classification === "Đạt").length;
  const failCount = scoredRows.filter((r) => r.tt22Classification === "Chưa đạt").length;

  const lowSubs = input.submissions.filter((s) => s.finalScore10 < 6.5);
  const weakTopics = Array.from(new Set(lowSubs.map((s) => s.title))).slice(0, 4);

  return lessonPlanAndReportGateway.generateAdminReport({
    reportType: input.reportType,
    classroomName: input.classroomName,
    academicYear: input.academicYear,
    semester: input.semester,
    teacherName: input.teacherName,
    stats: {
      totalStudents: Math.max(input.roster.length, rows.length),
      submittedCount: input.submissions.length,
      avgScore10,
      excellentCount,
      goodCount,
      passCount,
      failCount,
      weakTopics,
    },
    teacherNotes: input.teacherNotes,
  });
}

export function buildDigitalGradebookUseCase(
  roster: ClassRosterMemberDoc[],
  submissions: ExamSubmissionDoc[],
  iepStudentIds: Set<string> = new Set(),
  signedStudentIds: Set<string> = new Set(),
): DigitalGradebookRow[] {
  const byStudent = new Map<string, { name: string; targetGroup: string; subs: ExamSubmissionDoc[] }>();
  for (const m of roster) {
    byStudent.set(m.studentId, {
      name: m.studentName,
      targetGroup: m.targetGroup || "Chính khóa",
      subs: [],
    });
  }
  for (const s of submissions) {
    const existing = byStudent.get(s.studentId);
    if (existing) {
      existing.subs.push(s);
    } else {
      byStudent.set(s.studentId, {
        name: s.studentName,
        targetGroup: "Chính khóa",
        subs: [s],
      });
    }
  }

  const rows: DigitalGradebookRow[] = [];
  for (const [studentId, entry] of byStudent.entries()) {
    const scores = entry.subs.map((s) => Number(s.finalScore10.toFixed(2)));
    const txScores = scores.slice(0, 3);
    const gkScore = scores.length >= 2 ? scores[scores.length - 2] : scores[0] ?? null;
    const ckScore = scores.length >= 1 ? scores[scores.length - 1] : null;
    const txSum = txScores.reduce((a, b) => a + b, 0);
    const denom = txScores.length + (gkScore !== null ? 2 : 0) + (ckScore !== null ? 3 : 0);
    const avgScore10 =
      denom > 0
        ? Number(((txSum + (gkScore ?? 0) * 2 + (ckScore ?? 0) * 3) / denom).toFixed(2))
        : 0;

    const tt22Classification: DigitalGradebookRow["tt22Classification"] =
      avgScore10 >= 8.0 ? "Tốt" : avgScore10 >= 6.5 ? "Khá" : avgScore10 >= 5.0 ? "Đạt" : "Chưa đạt";
    const tt27Level: DigitalGradebookRow["tt27Level"] =
      avgScore10 >= 8.0
        ? "Hoàn thành tốt"
        : avgScore10 >= 5.0
          ? "Hoàn thành"
          : "Chưa hoàn thành";

    const isIepMode = iepStudentIds.has(studentId);
    const iepProgressNote = isIepMode
      ? `TT 89/2026 (Đánh giá tiến bộ cá nhân): Hoàn thành ${entry.subs.length} nhiệm vụ học tập phù hợp năng lực riêng.`
      : "";

    const teacherComment = isIepMode
      ? iepProgressNote
      : avgScore10 >= 8
        ? "Tích cực chủ động, vận dụng tốt kiến thức trọng tâm vào bài tập."
        : avgScore10 >= 6.5
          ? "Nắm được kiến thức cơ bản, cần rèn thêm độ chính xác ở câu vận dụng."
          : entry.subs.length > 0
            ? "Cần ôn tập củng cố kiến thức nền tảng và hoàn thành bài luyện bù."
            : "Chưa có dữ liệu bài kiểm tra trong kỳ.";

    rows.push({
      studentId,
      studentName: entry.name,
      targetGroup: entry.targetGroup,
      txScores,
      gkScore,
      ckScore,
      avgScore10,
      tt22Classification,
      tt27Level,
      isIepMode,
      iepProgressNote,
      teacherComment,
      digitalSignStatus: signedStudentIds.has(studentId) ? "gvbm_signed" : "draft",
    });
  }

  return rows.sort((a, b) => a.studentName.localeCompare(b.studentName, "vi"));
}

export async function publishSharedResourceUseCase(input: {
  resourceType: SharedResourceRecord["resourceType"];
  title: string;
  subjectName: string;
  gradeLevel: string;
  summary: string;
  payload: Record<string, unknown>;
  googleDriveUrl?: string;
  allowRemix?: boolean;
}): Promise<SharedResourceRecord> {
  return sharePortalGateway.publishSharedResource(input);
}

export async function loadSharedResourceUseCase(slug: string): Promise<SharedResourceRecord | null> {
  return sharePortalGateway.getSharedResourceBySlug(slug);
}

export async function remixSharedResourceUseCase(slug: string): Promise<SharedResourceRecord> {
  return sharePortalGateway.remixSharedResource(slug);
}

