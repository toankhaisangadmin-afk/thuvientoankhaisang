/**
 * @tks/domain-ports — Pure Clean Architecture Ports & Contracts
 * Zero dependencies on React, Browser DOM, Firebase, Cloudflare, or Google SDKs.
 */

import type {
  CloudflareEdgeSnapshot,
  EmbedWidgetConfig,
  LiveClassroomSession,
  LiveSessionProvider,
  QrInviteTokenPayload,
} from "../../core/edu-types";

export interface GoogleClassroomCourse {
  id: string;
  name: string;
  section?: string;
  descriptionHeading?: string;
  room?: string;
  ownerId?: string;
  courseState?: string;
  alternateLink?: string;
  enrollmentCode?: string;
}

export interface GoogleClassroomStudent {
  courseId: string;
  userId: string;
  fullName: string;
  emailAddress?: string;
  photoUrl?: string;
}

export interface GoogleClassroomCourseWorkItem {
  id: string;
  title: string;
  state?: string;
  maxPoints?: number;
  alternateLink?: string;
  associatedWithDeveloper?: boolean;
}

export interface GoogleClassroomSubmissionItem {
  id: string;
  courseWorkId: string;
  userId: string;
  state?: string;
  draftGrade?: number;
  assignedGrade?: number;
}

export interface GoogleClassroomSyncMap {
  classroomToCourse: Record<
    string,
    {
      courseId: string;
      courseName: string;
      driveFolderId?: string;
      driveFolderUrl?: string;
    }
  >;
  studentToGoogleUser: Record<
    string,
    {
      googleUserId: string;
      fullName: string;
      email?: string;
    }
  >;
  assignmentToCourseWork: Record<
    string,
    {
      courseId: string;
      courseWorkId: string;
      alternateLink?: string;
    }
  >;
}

export interface OfflineOutboxItem {
  id: string;
  idempotencyKey: string;
  kind: "exam_submission" | "workspace_sync_map";
  endpoint: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount: number;
}

export interface IWorkspaceGateway {
  listCourses(accessToken?: string | null): Promise<GoogleClassroomCourse[]>;
  listStudents(courseId: string, accessToken?: string | null): Promise<GoogleClassroomStudent[]>;
  createCourseWork(
    params: {
      courseId: string;
      title: string;
      description: string;
      linkUrl?: string;
      maxPoints?: number;
      assigneeMode?: "ALL_STUDENTS" | "INDIVIDUAL_STUDENTS";
      studentIds?: string[];
    },
    accessToken?: string | null,
  ): Promise<{ courseWorkId: string; alternateLink: string }>;
  createMaterial(
    params: {
      courseId: string;
      title: string;
      description?: string;
      linkUrl?: string;
      assigneeMode?: "ALL_STUDENTS" | "INDIVIDUAL_STUDENTS";
      studentIds?: string[];
    },
    accessToken?: string | null,
  ): Promise<{ materialId: string; alternateLink: string }>;
  pushGrade(
    params: {
      courseId: string;
      courseWorkId: string;
      submissionId: string;
      assignedGrade: number;
      draftGrade?: number;
      shouldReturn?: boolean;
    },
    accessToken?: string | null,
  ): Promise<void>;
  exportSheets(
    params: {
      spreadsheetTitle: string;
      sheetTitle: string;
      headers: string[];
      rows: Array<Array<string | number>>;
    },
    accessToken?: string | null,
  ): Promise<{ spreadsheetId: string; spreadsheetUrl: string }>;
}

export interface IEdgeSyncGateway {
  getSnapshot(): Promise<CloudflareEdgeSnapshot>;
  fetchLiveSessions(params?: {
    tenantId?: string;
    classroomId?: string;
  }): Promise<LiveClassroomSession[]>;
  saveLiveSession(input: {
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
  }): Promise<LiveClassroomSession>;
  loadSyncMap(): Promise<GoogleClassroomSyncMap>;
  saveSyncMap(nextMap: GoogleClassroomSyncMap): Promise<void>;
  createQrInvite(input: {
    tenantId: string;
    studentCode: string;
    classCodeHash: string;
    studentName: string;
  }): Promise<QrInviteTokenPayload>;
  generateEmbedConfig(input: {
    tenantId: string;
    module: EmbedWidgetConfig["module"];
    targetOrigin: string;
  }): Promise<EmbedWidgetConfig>;
  syncOfflineSubmission(input: {
    idempotencyKey: string;
    examId: string;
    examTitle: string;
    score10: number;
    totalQuestions: number;
    completedAt: string;
    answers: Record<string, string>;
  }): Promise<{ ok: boolean; syncedAt: string }>;
}

export interface IAiTutorGateway {
  askSocraticHint(params: {
    prompt: string;
    question: {
      id?: string;
      content?: string;
      grade?: string;
      chapter?: string;
      topic?: string;
      questionCategory?: string;
      difficulty?: string;
    };
    followUpMessage?: string;
    conversationHistory?: Array<{ role: "user" | "assistant"; text: string }>;
    onChunk?: (partialText: string) => void;
  }): Promise<{ reply: string; cached?: boolean; model?: string }>;
}

export interface LessonPlanActivityStage {
  title: string;
  durationMin: number;
  goal: string;
  content: string;
  expectedProduct: string;
  organization: string;
}

export interface LessonPlanQuickQuizSeed {
  content: string;
  options: Array<{ id: "A" | "B" | "C" | "D"; text: string }>;
  correctOptionId: "A" | "B" | "C" | "D";
  explanation: string;
}

export interface LessonPlan5512 {
  id: string;
  authorUid: string;
  authorName: string;
  subjectName: string;
  gradeLevel: string;
  textbookSeries: string;
  lessonTitle: string;
  durationPeriods: number;
  objectives: {
    knowledge: string;
    competencies: string;
    qualities: string;
  };
  equipment: string;
  activities: {
    khoiDong: LessonPlanActivityStage;
    hinhThanhKienThuc: LessonPlanActivityStage;
    luyenTap: LessonPlanActivityStage;
    vanDung: LessonPlanActivityStage;
  };
  homework: string;
  quickQuizSeeds: LessonPlanQuickQuizSeed[];
  googleDocUrl?: string;
  googleSlidesUrl?: string;
  shareSlug?: string;
  cached?: boolean;
  model?: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminReportType =
  | "to_chuyen_mon_tuan"
  | "ban_giam_hieu_ky"
  | "bien_ban_hop_phu_huynh";

export interface AdminReportDraft {
  reportType: AdminReportType;
  title: string;
  periodLabel: string;
  classroomName: string;
  executiveSummary: string;
  metricsHighlights: string[];
  weakTopicsAnalysis: string;
  actionPlan: string;
  parentBroadcastMessage: string;
  cached?: boolean;
  model?: string;
}

export type MoetGradingBand = "TT22_THCS_THPT" | "TT27_TIEU_HOC" | "TT89_CBT_COMMON";

export interface DigitalGradebookRow {
  studentId: string;
  studentName: string;
  targetGroup: string;
  txScores: number[];
  gkScore: number | null;
  ckScore: number | null;
  avgScore10: number;
  tt22Classification: "Tốt" | "Khá" | "Đạt" | "Chưa đạt";
  tt27Level: "Hoàn thành tốt" | "Hoàn thành" | "Chưa hoàn thành";
  isIepMode: boolean;
  iepProgressNote: string;
  teacherComment: string;
  digitalSignStatus: "draft" | "gvbm_signed" | "gvcn_verified";
}

export interface SharedResourceRecord {
  id: string;
  shareSlug: string;
  resourceType: "lesson_plan" | "exam_matrix" | "material";
  authorUid: string;
  authorName: string;
  title: string;
  subjectName: string;
  gradeLevel: string;
  summary: string;
  payload: Record<string, unknown>;
  googleDriveUrl?: string;
  allowRemix: boolean;
  viewCount: number;
  remixCount: number;
  createdAt: string;
}

export interface ILessonPlanAndReportGateway {
  generateLessonPlan5512(input: {
    subjectName: string;
    gradeLevel: string;
    textbookSeries: string;
    lessonTitle: string;
    durationPeriods: number;
    teacherNote?: string;
  }): Promise<LessonPlan5512>;
  listMyLessonPlans(): Promise<LessonPlan5512[]>;
  saveLessonPlan(plan: LessonPlan5512): Promise<LessonPlan5512>;
  deleteLessonPlan(id: string): Promise<void>;
  generateAdminReport(input: {
    reportType: AdminReportType;
    classroomName: string;
    academicYear: string;
    semester: string;
    teacherName: string;
    stats: {
      totalStudents: number;
      submittedCount: number;
      avgScore10: number;
      excellentCount: number;
      goodCount: number;
      passCount: number;
      failCount: number;
      weakTopics: string[];
    };
    teacherNotes?: string;
  }): Promise<AdminReportDraft>;
}

export interface ISharePortalGateway {
  publishSharedResource(input: {
    resourceType: SharedResourceRecord["resourceType"];
    title: string;
    subjectName: string;
    gradeLevel: string;
    summary: string;
    payload: Record<string, unknown>;
    googleDriveUrl?: string;
    allowRemix?: boolean;
  }): Promise<SharedResourceRecord>;
  getSharedResourceBySlug(slug: string): Promise<SharedResourceRecord | null>;
  remixSharedResource(slug: string): Promise<SharedResourceRecord>;
}

