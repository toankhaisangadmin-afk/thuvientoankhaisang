/**
 * Bộ Kiểu Dữ Liệu Quy Chuẩn: Azota Teacher LMS & Standard Exam Library (v1.0 — REA Deep-Engineered)
 * Tích hợp vào dự án toankhaisang.app (Zero-Conflict Namespace & 100% tương thích với vinatest-types.ts)
 */

export type AzotaDocumentType =
  | "exam"          // typeEnum = 0: Đề thi chuẩn (3 phần hoặc trắc nghiệm/tự luận)
  | "lecture"       // typeEnum = 1: Bài giảng
  | "homework"      // typeEnum = 2: Bài tập giao cho lớp
  | "teaching_plan" // typeEnum = 3: Giáo án / Kế hoạch bài dạy
  | "reference";    // typeEnum = 4: Tài liệu tham khảo / Chuyên đề

export type AzotaRawAnswerType = 1 | 2 | 3 | 4 | 5 | 8 | 9 | 10 | 11 | 12;

export type AzotaDifficultyLevel = "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";

export type AzotaNormalizedQuestionFormat = "mcq" | "true_false" | "short_answer" | "essay";

export interface AzotaSubjectItem {
  id: number;
  name: string;
  key: string;
  tagName: string | null;
}

export interface AzotaGradeTaxonomy {
  gradeId: number;
  gradeName: string;
  subjects: AzotaSubjectItem[];
}

export interface AzotaExamPurpose {
  id: number;
  code: string;
  description: string;
  semester: 1 | 2 | 3;
  levelIds: string | null;
}

export interface AzotaQuestionOption {
  id: "A" | "B" | "C" | "D";
  text: string;
  rawHtml?: string;
}

export interface AzotaTrueFalseStatement {
  id: "a" | "b" | "c" | "d";
  key: "A" | "B" | "C" | "D";
  text: string;
  isTrue: boolean;
  explanation?: string;
}

export interface AzotaNormalizedQuestion {
  id: string;
  azotaQuestionId: number;
  azotaDocumentId: number;
  rawIndex: number;
  partGroupId: 1 | 2 | 3;
  partGroupTitle: string;
  rawAnswerType: AzotaRawAnswerType;
  format: AzotaNormalizedQuestionFormat;
  difficulty: AzotaDifficultyLevel;
  grade: "GRADE_10" | "GRADE_11" | "GRADE_12";
  subjectId: string;
  chapter: string;
  topic: string;
  questionCategory: string;
  content: string;
  imageUrls: string[];
  options?: AzotaQuestionOption[];
  correctOptionId?: "A" | "B" | "C" | "D";
  statements?: AzotaTrueFalseStatement[];
  shortAnswerValue?: string;
  explanation: string;
  explanationImageUrls?: string[];
}

export interface AzotaExamDocument {
  id: string;
  azotaId: number;
  hashId: string;
  examHashId?: string | null;
  title: string;
  type: AzotaDocumentType;
  gradeLevel: 10 | 11 | 12;
  subjectId: number;
  subjectName: string;
  purposeId: number | null;
  purposeName: string;
  authorName: string;
  authorTenantId: number;
  totalShares: number;
  durationMinutes: number;
  createdAt: string;
  updatedAt: string;
  sourceOrigin: "azota_market" | "teacher_private" | "matrix_worksheet";
  questionCount: number;
  partCounts: {
    part1Mcq: number;
    part2TrueFalse: number;
    part3ShortAnswer: number;
  };
  questions: AzotaNormalizedQuestion[];
}

export interface AzotaClassroomStudent {
  id: string;
  studentCode: string;
  fullName: string;
  gender: "Nam" | "Nữ";
  dateOfBirth?: string;
  phone?: string;
  parentPhone?: string;
  email?: string;
  isVerifiedAccount: boolean;
  completedAssignments: number;
  averageScore10: number;
  lastActiveAt?: string;
}

export interface AzotaClassroom {
  id: string;
  azotaClassroomId: number;
  hashId: string;
  name: string;
  schoolYear: string;
  gradeLevel: 10 | 11 | 12;
  groupName: string;
  allowFreeChooseName: boolean;
  showMarkTableToStudent: boolean;
  allowSelfRegister: boolean;
  students: AzotaClassroomStudent[];
  createdAt: string;
}

export type AzotaWhoAllowMode =
  | "all_with_link"
  | "assigned_classrooms"
  | "selected_students"
  | "password_protected";

export type AzotaWhenShowResultMode =
  | "immediately"
  | "after_all_completed"
  | "never";

export type AzotaWhenShowAnswerMode =
  | "immediately"
  | "after_end_time"
  | "min_score_reached"
  | "never";

export interface AzotaTrueFalseScoreScale {
  correct1Point: number;
  correct2Point: number;
  correct3Point: number;
  correct4Point: number;
}

export interface AzotaAssignmentConfig {
  id: string;
  shareCode: string;
  shareUrl: string;
  assignmentKind: "exam" | "homework";
  examId: string;
  examTitle: string;
  durationMinutes: number;
  startTime: string | null;
  endTime: string | null;
  password?: string;
  whoAllow: AzotaWhoAllowMode;
  classroomIds: string[];
  assignedStudentIds: string[];
  isTakeTestOnce: boolean;
  mixQuestion: boolean;
  fixGroupOrder: boolean;
  autoMonitorAntiCheat: boolean;
  whenShowResult: AzotaWhenShowResultMode;
  whenShowAnswer: AzotaWhenShowAnswerMode;
  viewAnswerResultMinMark: number;
  allowPracticeMistake: boolean;
  trueFalseScoreScale: AzotaTrueFalseScoreScale;
  part1TotalPoints: number;
  part2TotalPoints: number;
  part3TotalPoints: number;
  createdAt: string;
}

export interface AzotaStudentSubmission {
  id: string;
  assignmentId: string;
  examId: string;
  classroomId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  startedAt: string;
  submittedAt: string;
  durationSeconds: number;
  tabSwitchCount: number;
  score10: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctMcqCount: number;
  totalMcqCount: number;
  mcqAnswers: Record<string, "A" | "B" | "C" | "D">;
  trueFalseAnswers: Record<string, Partial<Record<"a" | "b" | "c" | "d", boolean>>>;
  shortAnswers: Record<string, string>;
  teacherRemark?: string;
}

export interface AzotaLocalDatabasePayload {
  schemaVersion: string;
  extractedAt: string;
  authenticatedTeacherProfile: {
    userId: number;
    fullName: string;
    email: string;
    role: string;
    avatarUrl: string;
  };
  gradeSubjectTaxonomy: AzotaGradeTaxonomy[];
  examPurposes: AzotaExamPurpose[];
  classrooms: AzotaClassroom[];
  examLibrary: AzotaExamDocument[];
  assignments: AzotaAssignmentConfig[];
  submissions: AzotaStudentSubmission[];
}
