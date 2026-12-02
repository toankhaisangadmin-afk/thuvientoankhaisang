/**
 * Bộ kiểu dữ liệu chuẩn hóa Nền tảng Giáo dục Toán Khai Sáng (toankhaisang.app)
 */

export type UserRoleMode = "student" | "teacher";
export type QuestionKind = "theory" | "calculation";
export type DifficultyLevel = "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";

/**
 * 3 Trạng thái Streak chuẩn MODULE 884057 (PRACTICE_MANAGEMENT_API):
 * - STREAK: Đã hoàn thành luyện tập trong ngày
 * - FREEZE: Đã kích hoạt Đóng băng bảo vệ chuỗi Streak
 * - NOT_STREAK: Chưa học / Đứt chuỗi
 */
export type StreakStatus = "STREAK" | "FREEZE" | "NOT_STREAK";

export interface StreakDayRecord {
  date: string; // YYYY-MM-DD
  label: string; // T2, T3, ... CN
  status: StreakStatus;
}

export interface StreakState {
  currentStreakDays: number;
  bestStreakDays: number;
  freezeTokens: number;
  todayStatus: StreakStatus;
  weeklyDays: StreakDayRecord[];
}

/**
 * 3 Dạng câu hỏi theo cấu trúc Đề thi Tốt nghiệp THPT & ĐGNL mới (2025-2026):
 * - mcq: Phần I — Trắc nghiệm 4 phương án A, B, C, D
 * - true_false: Phần II — Trắc nghiệm Đúng/Sai (4 mệnh đề a, b, c, d tính điểm lũy tiến 0.1 -> 0.25 -> 0.5 -> 1.0)
 * - short_answer: Phần III — Trả lời ngắn điền đáp số (ví dụ: -17, 2.5, 4)
 */
export type ExamQuestionFormat = "mcq" | "true_false" | "short_answer";

/**
 * 3 Chế độ làm bài luyện thi & thách đấu trên Toán Khai Sáng:
 * - chill_step: "Vừa học vừa chill" (Không giới hạn giờ, làm từng câu bấm Check đáp án & xem giải thích 4 bước ngay)
 * - serious_timed: "Học thi nghiêm túc" (Đếm ngược thời gian, làm hết bài mới chấm điểm)
 * - pvp_5q: "Thách đấu nhận sao 5 câu" (Tách riêng Chỉ Lý thuyết hoặc Tổng hợp)
 */
export type PracticeExecutionMode = "chill_step" | "serious_timed" | "pvp_5q";

export interface StarRewardTier {
  minScore: number;
  maxScore: number;
  stars: number;
  badge: string;
}

export interface StarRulesConfig {
  initialStars: number;
  referralRewardStars: number;
  mockExamRewards: StarRewardTier[];
  pvpBattleRewards: {
    questionCount: number;
    timeLimitSeconds: number;
    winnerStars: number;
    drawStars: number;
    participantStars: number;
  };
}

export interface ExamTrack {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  icon: string;
  themeColor: string;
  gradeLevel: 9 | 10 | 11 | 12;
  subjects: string[];
}

export interface SubjectTopic {
  id: string;
  grade?: 10 | 11 | 12;
  chapterCode?: string; // VD: "C1", "C2", "C3"
  title: string;
  subTopics?: string[]; // Bóc tách tới từng bài học nhỏ theo SGK
  questionCount: number;
  attemptedCount?: number;
  accuracyPct?: number;
}

export interface ExamSubject {
  id: string;
  name: string;
  grade: number;
  icon: string;
  color: string;
  communityAttempts?: number;
  communityMinutes?: number;
  topics: SubjectTopic[];
}

export interface QuestionOption {
  id: "A" | "B" | "C" | "D";
  text: string;
}

export interface TrueFalseStatement {
  id: "a" | "b" | "c" | "d";
  text: string;
  isTrue: boolean;
  grade?: string;
  chapter?: string;
  topic?: string;
  questionCategory?: string; // Dạng toán vi mô (Micro-skill) trên từng mệnh đề
  difficulty?: DifficultyLevel;
  explanation?: string;
}

export interface StructuredStepExplanation {
  givenInfo: string;     // 📃 Thông tin đề bài cho
  conceptHint: string;   // ❓ Hiểu câu hỏi & Nhận diện dạng toán (Socratic / Linear Math)
  stepByStep: string;    // 🔎 Hướng dẫn cách làm từng bước
  commonTrap?: string;   // ⚠️ Bẫy thường gặp cần tránh
}

export interface MultipleChoiceQuestion {
  id: string;
  subjectId: string;
  topicId: string;
  trackIds: string[];
  format?: ExamQuestionFormat;          // Mặc định 'mcq'
  questionType: QuestionKind;           // 'theory' | 'calculation'
  difficulty: DifficultyLevel;
  grade?: string;                       // GRADE_10 | GRADE_11 | GRADE_12
  chapter?: string;                     // Tên chương SGK chuẩn
  topic?: string;                       // Tên bài học chuẩn
  questionCategory?: string;            // Dạng toán vi mô (Micro-skill) phục vụ phân tích chuyên sâu
  imageUrl?: string;                    // Ảnh đồ thị / hình vẽ minh họa
  content: string;                      // Hỗ trợ LaTeX $...$
  options?: QuestionOption[];           // Cho format === 'mcq'
  correctOptionId?: "A" | "B" | "C" | "D";
  statements?: TrueFalseStatement[];    // Cho format === 'true_false' (Phần II)
  shortAnswerValue?: string;            // Cho format === 'short_answer' (Phần III)
  explanation: string;
  structuredExplanation?: StructuredStepExplanation; // Lời giải 4 bước chuẩn Toán Khai Sáng + Socratic
  reportedError?: boolean;
}

export interface ExamDocumentItem {
  id: string;
  title: string;
  subjectId: string;
  trackId: string;
  grade: number;
  sourceType?: "Chính thức" | "Thi thử Sở/Trường" | "Tham khảo" | "Đề Khai Sáng";
  year?: number;
  pdfUrl: string;
  wordUrl: string;
  questionCount: number;
  durationMinutes: number;
  communityAttempts?: number;           // VD: 35420 lượt làm
  communityAvgScore?: number;           // VD: TB 6.8 (Benchmark độ khó đề)
  hasDetailedSolution: boolean;
  authorName: string;
  downloads: number;
}

export interface ClassroomAssignedExam {
  id: string;
  title: string;
  subjectId?: string;
  durationMinutes: number;
  questionCount: number;
}

export interface ClassroomComment {
  id: string;
  authorName: string;
  isTeacher?: boolean;
  content: string;
  createdAt?: string;
}

export interface ClassroomDiscussion {
  id: string;
  isAnonymous: boolean;
  authorAlias: string;
  content: string;
  createdAt: string;
  comments: ClassroomComment[];
}

export interface ClassroomItem {
  id: string;
  name: string;
  code: string;
  grade: 9 | 10 | 11 | 12;
  subjects: string[];
  teacherName: string;
  memberCount: number;
  assignedExams: ClassroomAssignedExam[];
  discussions: ClassroomDiscussion[];
}

export interface PracticeAiGradeResult {
  status: "idle" | "loading" | "ready" | "error";
  aiScore10?: number;
  agreementSummary?: string;
  praiseMessage?: string;
  encouragementMessage?: string;
  studyNextStep?: string;
  questionHighlights?: Array<{
    index: number;
    status: "aligned" | "partial_credit" | "needs_review";
    note: string;
  }>;
  gradedAt?: string;
  error?: string;
}

export interface ExamAttemptRecord {
  id: string;
  mode: "topic" | "mock_exam" | "pvp_battle" | "class_exam";
  executionMode?: PracticeExecutionMode;
  title: string;
  subjectId: string;
  totalQuestions: number;
  correctCount: number;
  score10: number;
  teacherScore10?: number;
  aiScore10?: number;
  aiAgreementSummary?: string;
  aiPraiseMessage?: string;
  aiEncouragementMessage?: string;
  starsEarned: number;
  xpEarned?: number;
  durationSeconds: number;
  completedAt: string;
}

export interface StudyGoalConfig {
  targetExamName: string;               // VD: "Kỳ thi Tốt nghiệp THPT & ĐGNL 2027"
  targetExamDate: string;               // VD: "2027-06-11"
  targetBlock: string;                  // VD: "A00 (Toán - Lý - Hóa)" | "B00 (Toán - Hóa - Sinh)"
  targetScore: number;                  // VD: 9.0
  currentStreakDays: number;
  bestStreakDays: number;
}

export interface CatalogExamEntry {
  slug: string;
  subjectId: string;
  solutionUrl: string;
  pdfPageUrl: string;
  practiceUrl: string;
}

export interface DolExamCatalog {
  harvestedAt: string;
  totalThptExams: number;
  totalDgnlExams: number;
  totalExams: number;
  thptExams: CatalogExamEntry[];
  dgnlExams: CatalogExamEntry[];
}

export interface PersistedUserDatabase {
  library: VinaTestDataLibrary;
  stars: number;
  xp: number;
  history: ExamAttemptRecord[];
  studyGoal: StudyGoalConfig;
  streak: StreakState;
  updatedAt: string;
}

export interface VinaTestDataLibrary {
  meta: {
    sourceApp: string;
    version: string;
    exportedAt: string;
    description: string;
  };
  defaultStudyGoal?: StudyGoalConfig;
  starRules: StarRulesConfig;
  tracks: ExamTrack[];
  subjects: ExamSubject[];
  questions: MultipleChoiceQuestion[];
  documentRepository: ExamDocumentItem[];
  classrooms: ClassroomItem[];
}

// =============================================================================
// 5-PILLAR ECOSYSTEM FIRESTORE TYPES
// =============================================================================

export type PersonaMode = "student" | "teacher" | "volunteer";
export type ThemePreference = "daylight" | "paper" | "dark";
export type AcademicSemester = "HK1" | "HK2" | "Ôn thi THPT";
export type TargetStudentGroup = "Chính khóa" | "Bù lỗ hổng" | "Bứt phá 9+";
export type AssignmentGradingMode = "auto_only" | "hybrid_ai_teacher" | "teacher_official";
export type QuestionApprovalStatus = "draft" | "approved";

export type MemberAccessStatus = "pending" | "approved" | "revoked";
export type MemberPlanTier = "free" | "paid";
export type IdentityVerificationStatus =
  | "unverified"
  | "pending_review"
  | "verified"
  | "rejected";

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  personaMode: PersonaMode;
  stars: number;
  xp: number;
  mentorXp: number;
  streakDays?: number;
  bestStreakDays?: number;
  freezeTokens?: number;
  todayStreakStatus?: StreakStatus;
  strongTopics?: string[];
  themePreference?: ThemePreference;
  dailyMicroGoalCount?: number;
  helpedCount?: number;
  accountStatus?: "active" | "suspended";
  accessStatus?: MemberAccessStatus;
  planTier?: MemberPlanTier;
  identityStatus?: IdentityVerificationStatus;
  registrationCompleted?: boolean;
  registeredRole?: "student" | "teacher";
  schoolName?: string;
  gradeOrSubject?: string;
  identityNote?: string;
  googleEmailVerified?: boolean;
  registeredAt?: unknown;
  approvedBy?: string;
  approvedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateContactDoc {
  uid: string;
  email?: string;
  phone?: string;
  verificationDetail?: string;
  nationalOrTeacherCode?: string;
  parentEmail?: string;
  parentZalo?: string;
  parentMessenger?: string;
  updatedAt?: unknown;
}

export interface CanonicalQuestionDoc extends MultipleChoiceQuestion {
  authorId: string;
  authorName: string;
  crossTopics?: string[];
  parentQuestionId?: string;
  approvalStatus: QuestionApprovalStatus;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassroomDoc {
  id: string;
  teacherId: string;
  teacherName: string;
  name: string;
  code: string;
  academicYear: string;
  semester: AcademicSemester;
  grade: number;
  subjects?: string[];
  memberCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EnrolledClassRefDoc {
  classroomId: string;
  className: string;
  code?: string;
  academicYear?: string;
  semester?: string;
  teacherName?: string;
  joinedAt?: unknown;
}

export interface ClassRosterMemberDoc {
  studentId: string;
  studentName: string;
  targetGroup: TargetStudentGroup;
  parentEmail?: string;
  parentZalo?: string;
  parentMessenger?: string;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassAssignmentDoc {
  id: string;
  classroomId: string;
  teacherId: string;
  title: string;
  subjectId: string;
  targetGroup: "all" | TargetStudentGroup;
  questionIds: string[];
  durationMinutes: number;
  dueDate?: string;
  gradingMode: AssignmentGradingMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassDiscussionDoc {
  id: string;
  classroomId: string;
  authorId: string;
  authorAlias: string;
  isAnonymous: boolean;
  content: string;
  createdAt?: unknown;
}

export interface ClassDiscussionReplyDoc {
  id: string;
  authorId: string;
  authorName: string;
  isTeacher: boolean;
  content: string;
  createdAt?: unknown;
}

export interface ExamSubmissionDoc {
  id: string;
  classroomId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  teacherId: string;
  subjectId: string;
  title: string;
  answersMap?: Record<string, string>;
  tfAnswersMap?: Record<string, Record<string, boolean>>;
  shortAnswersMap?: Record<string, string>;
  essayExplanation?: string;
  autoScore10: number;
  totalQuestions: number;
  correctCount: number;
  aiGradingStatus: "none" | "completed";
  aiScore10?: number;
  aiFeedback?: string;
  teacherReviewStatus: "none" | "requested" | "graded";
  teacherScore10?: number;
  teacherFeedback?: string;
  finalScore10: number;
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export interface PersonalVaultItemDoc {
  id: string;
  ownerId: string;
  itemType: "saved_question" | "custom_deck";
  title: string;
  questionId?: string;
  questionIds?: string[];
  note?: string;
  mastered: boolean;
  reviewStage?: number;
  nextReviewAt?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PeerHelpTicketDoc {
  id: string;
  requesterId: string;
  requesterName: string;
  classroomId?: string;
  subjectId: string;
  questionId: string;
  questionContent: string;
  studentAttemptNote?: string;
  targetHelperType: "peer_top" | "volunteer" | "teacher" | "any";
  assignedHelperId?: string;
  assignedHelperName?: string;
  status: "open" | "in_progress" | "resolved";
  helpfulRating?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PeerHelpMessageDoc {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: "requester" | "helper" | "teacher";
  content: string;
  createdAt?: unknown;
}

export interface ParentReportDoc {
  id: string;
  teacherId: string;
  teacherName: string;
  classroomId: string;
  classroomName: string;
  studentId: string;
  studentName: string;
  academicYear?: string;
  semester?: string;
  avgScore10: number;
  completedCount: number;
  strengths?: string;
  weaknesses?: string;
  teacherComment: string;
  sentChannels: Array<"email" | "zalo" | "messenger" | "web_link">;
  createdAt?: unknown;
}

export interface ParentReportReplyDoc {
  id: string;
  reportId: string;
  parentName: string;
  message: string;
  acknowledgedByTeacher: boolean;
  createdAt?: unknown;
}

export type AdminAuditActionType =
  | "role_change"
  | "user_status"
  | "admin_grant"
  | "question_review"
  | "ticket_triage"
  | "report_export"
  | "access_review"
  | "plan_tier_change"
  | "feature_config";

export interface AdminRecordDoc {
  uid: string;
  email: string;
  displayName: string;
  grantedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminAuditLogDoc {
  id: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actionType: AdminAuditActionType;
  targetType: "user" | "question" | "ticket" | "classroom" | "system";
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

