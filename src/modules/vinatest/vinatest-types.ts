/**
 * Bộ kiểu dữ liệu hợp nhất: com.nguyenkhuyenapp (NK-VinaTest) + dolthpt.vn (DOL THPT 2025-2026)
 * Tích hợp vào dự án toankhaisang.app (Zero-Conflict Namespace)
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
 * 2 Chế độ làm bài học từ DOL THPT + Chế độ Thách đấu 5 câu của NK-VinaTest:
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
  subTopics?: string[]; // Bóc tách tới từng bài học nhỏ kiểu DOL THPT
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
  structuredExplanation?: StructuredStepExplanation; // Lời giải 4 bước chuẩn DOL + Socratic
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

export interface ExamAttemptRecord {
  id: string;
  mode: "topic" | "mock_exam" | "pvp_battle" | "class_exam";
  executionMode?: PracticeExecutionMode;
  title: string;
  subjectId: string;
  totalQuestions: number;
  correctCount: number;
  score10: number;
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
