/**
 * @tks/library-schema — Chuẩn Hóa Cấu Trúc Dữ Liệu Thư Viện Toán Khai Sáng (v2)
 *
 * Thiết kế 100% Pure TypeScript (0 phụ thuộc React/Node/Cloudflare/Firebase):
 * - Dễ quản lý & cập nhật: Chuẩn hóa taxonomy (Cấp học · Khối · Môn · Chương · Chủ đề · Dạng toán),
 *   có `version`, `updatedAt`, `deletedAt` (soft-delete) và `approvalStatus`.
 * - Dễ khai thác: Tách bạch Đề thi (`CanonicalExamRecord`), Ngân hàng Câu hỏi (`CanonicalQuestionRecord`)
 *   và Bảng liên kết N-N (`ExamQuestionLinkRecord`) để 1 câu hỏi tái sử dụng cho nhiều đề & ma trận.
 * - Dễ mở rộng nhiều GV/HS: Gắn `tenantId`, `authorUid`, `visibilityScope`, `parentQuestionId` (fork/remix).
 * - Dễ nạp đề cũ: Gắn `contentHash` chống trùng lặp tự động + `legacyId` & `originSource`.
 */

import type { SchoolStage, VisibilityScope } from "./edu-types";
import type {
  DifficultyLevel,
  ExamQuestionFormat,
  QuestionKind,
  QuestionOption,
  StructuredStepExplanation,
  TrueFalseStatement,
} from "../modules/vinatest/vinatest-types";

export const TKS_LIBRARY_SCHEMA_VERSION = "tks.library.v2" as const;

export type LibraryQuestionFormat = ExamQuestionFormat | "essay";

export type CurriculumFramework =
  | "GDPT_2018"
  | "GDPT_2006"
  | "DGNL_HQG"
  | "DGTD_BKHN"
  | "CHUYEN_HSG"
  | "CUSTOM";

export type ExamPurposeCode =
  | "THPT_QG"
  | "DGNL"
  | "DGTD"
  | "GIUA_HK1"
  | "CUOI_HK1"
  | "GIUA_HK2"
  | "CUOI_HK2"
  | "KHAO_SAT"
  | "CHUYEN_DE"
  | "OTHER";

export type ExamSourceType =
  | "official"
  | "school_mock"
  | "reference"
  | "teacher_custom"
  | "legacy_import";

export type LibraryOriginSource =
  | "tks_v2"
  | "vinatest"
  | "azota"
  | "dol_catalog"
  | "word_text"
  | "csv_tsv"
  | "google_doc"
  | "manual";

export type LibraryApprovalStatus = "draft" | "pending_review" | "approved" | "archived";

export interface SubjectRegistryEntry {
  id: string;
  label: string;
  shortLabel: string;
  aliases: string[];
}

export const CANONICAL_SUBJECTS: SubjectRegistryEntry[] = [
  { id: "math", label: "Toán học", shortLabel: "Toán", aliases: ["toan", "toán", "math", "dai so", "hinh hoc", "giai tich"] },
  { id: "physics", label: "Vật lý", shortLabel: "Lý", aliases: ["ly", "lí", "vat ly", "vat li", "vật lý", "vật lí", "physics"] },
  { id: "chemistry", label: "Hóa học", shortLabel: "Hóa", aliases: ["hoa", "hóa", "hoa hoc", "hóa học", "chemistry"] },
  { id: "biology", label: "Sinh học", shortLabel: "Sinh", aliases: ["sinh", "sinh hoc", "sinh học", "biology"] },
  { id: "english", label: "Tiếng Anh", shortLabel: "Anh", aliases: ["anh", "tieng anh", "tiếng anh", "english"] },
  { id: "literature", label: "Ngữ văn", shortLabel: "Văn", aliases: ["van", "văn", "ngu van", "ngữ văn", "literature"] },
  { id: "history", label: "Lịch sử", shortLabel: "Sử", aliases: ["su", "sử", "lich su", "lịch sử", "history"] },
  { id: "geography", label: "Địa lý", shortLabel: "Địa", aliases: ["dia", "địa", "dia ly", "dia li", "địa lý", "địa lí", "geography"] },
  { id: "civics", label: "GD KT&PL", shortLabel: "KT&PL", aliases: ["gdcd", "gdktpl", "ktpl", "kinh te phap luat", "civics"] },
  { id: "informatics", label: "Tin học", shortLabel: "Tin", aliases: ["tin", "tin hoc", "tin học", "informatics"] },
  { id: "technology", label: "Công nghệ", shortLabel: "CN", aliases: ["cong nghe", "công nghệ", "technology"] },
  { id: "dgnl", label: "ĐGNL & ĐGTD", shortLabel: "ĐGNL", aliases: ["dgnl", "dgtd", "đgnl", "đgtd", "tsa", "aptitude"] },
  { id: "science", label: "Khoa học tự nhiên", shortLabel: "KHTN", aliases: ["khtn", "khoa hoc tu nhien", "science"] },
];

export const CANONICAL_DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  nhan_biet: "Nhận biết",
  thong_hieu: "Thông hiểu",
  van_dung: "Vận dụng",
  van_dung_cao: "Vận dụng cao",
};

export const CANONICAL_FORMAT_LABELS: Record<LibraryQuestionFormat, string> = {
  mcq: "Phần I · Trắc nghiệm 4 lựa chọn",
  true_false: "Phần II · Đúng/Sai 4 mệnh đề",
  short_answer: "Phần III · Trả lời ngắn",
  essay: "Tự luận / Chấm tay",
};

export const CANONICAL_PURPOSE_LABELS: Record<ExamPurposeCode, string> = {
  THPT_QG: "Tốt nghiệp THPT",
  DGNL: "Đánh giá năng lực",
  DGTD: "Đánh giá tư duy",
  GIUA_HK1: "Giữa Học kỳ 1",
  CUOI_HK1: "Cuối Học kỳ 1",
  GIUA_HK2: "Giữa Học kỳ 2",
  CUOI_HK2: "Cuối Học kỳ 2",
  KHAO_SAT: "Khảo sát chất lượng",
  CHUYEN_DE: "Chuyên đề ôn luyện",
  OTHER: "Đề tham khảo khác",
};

export interface CanonicalTaxonomyPath {
  stage: SchoolStage;
  grade: number; // 1..12 (0 for preschool)
  subjectId: string;
  chapterCode?: string;
  chapterTitle: string;
  topicId?: string;
  topicTitle: string;
  microSkill: string;
  tags: string[];
}

export interface CanonicalQuestionRecord {
  id: string;
  schemaVersion: typeof TKS_LIBRARY_SCHEMA_VERSION;
  contentHash: string;
  legacyId?: string;

  tenantId: string;
  visibilityScope: VisibilityScope;
  approvalStatus: LibraryApprovalStatus;

  authorUid: string;
  authorName: string;
  parentQuestionId?: string;

  curriculum: CurriculumFramework;
  taxonomy: CanonicalTaxonomyPath;

  format: LibraryQuestionFormat;
  questionType: QuestionKind;
  difficulty: DifficultyLevel;

  content: string;
  options?: QuestionOption[];
  correctOptionId?: "A" | "B" | "C" | "D";
  statements?: TrueFalseStatement[];
  shortAnswerValue?: string;
  essayRubric?: string;

  explanation: string;
  structuredExplanation?: StructuredStepExplanation;
  mediaUrls: string[];

  year?: number;
  sourceLabel?: string;
  originSource: LibraryOriginSource;

  version: number;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface CanonicalExamPartSummary {
  mcq: number;
  trueFalse: number;
  shortAnswer: number;
  essay: number;
  total: number;
}

export interface CanonicalExamRecord {
  id: string;
  slug: string;
  schemaVersion: typeof TKS_LIBRARY_SCHEMA_VERSION;
  contentHash: string;
  legacyId?: string;

  tenantId: string;
  visibilityScope: VisibilityScope;
  approvalStatus: LibraryApprovalStatus;

  authorUid: string;
  authorName: string;

  title: string;
  description: string;
  stage: SchoolStage;
  grade: number;
  subjectId: string;
  curriculum: CurriculumFramework;
  purposeCode: ExamPurposeCode;
  purposeLabel: string;
  year?: number;
  sourceType: ExamSourceType;
  originSource: LibraryOriginSource;
  durationMinutes: number;
  tags: string[];

  partSummary: CanonicalExamPartSummary;
  questionIds: string[];

  payloadR2Key?: string;
  externalPdfUrl?: string;
  externalWordUrl?: string;

  version: number;
  attemptCount: number;
  avgScore10?: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface ExamQuestionLinkRecord {
  examId: string;
  questionId: string;
  sortOrder: number;
  partGroup: 1 | 2 | 3 | 4;
  points: number;
}

export interface LibraryImportBatchRecord {
  id: string;
  sourceFormat: LegacyImportFormat;
  sourceName: string;
  importedByUid: string;
  importedByName: string;
  tenantId: string;
  examsAdded: number;
  questionsAdded: number;
  questionsSkipped: number;
  r2ArchiveKey?: string;
  createdAt: string;
}

export interface TksLibraryPackageV2 {
  schemaVersion: typeof TKS_LIBRARY_SCHEMA_VERSION;
  exportedAt: string;
  tenantId: string;
  sourceName: string;
  exams: CanonicalExamRecord[];
  questions: CanonicalQuestionRecord[];
  links: ExamQuestionLinkRecord[];
}

export type LegacyImportFormat =
  | "auto"
  | "tks_v2_json"
  | "vinatest_json"
  | "azota_json"
  | "catalog_2067_json"
  | "raw_text_exam"
  | "csv_tsv";

export interface LegacyImportDefaults {
  tenantId?: string;
  visibilityScope?: VisibilityScope;
  approvalStatus?: LibraryApprovalStatus;
  authorUid?: string;
  authorName?: string;
  grade?: number;
  subjectId?: string;
  curriculum?: CurriculumFramework;
  purposeCode?: ExamPurposeCode;
  year?: number;
  sourceType?: ExamSourceType;
  sourceName?: string;
  examTitle?: string;
  durationMinutes?: number;
}

export interface LegacyImportPreviewResult {
  detectedFormat: Exclude<LegacyImportFormat, "auto">;
  package: TksLibraryPackageV2;
  diagnostics: {
    examsParsed: number;
    questionsParsed: number;
    dedupedInternal: number;
    skippedInvalid: number;
    externalMediaUrls: string[];
    warnings: string[];
  };
}

export interface LibraryQueryFilters {
  q?: string;
  grade?: number | "all";
  subjectId?: string | "all";
  format?: LibraryQuestionFormat | "all";
  difficulty?: DifficultyLevel | "all";
  purposeCode?: ExamPurposeCode | "all";
  sourceType?: ExamSourceType | "all";
  approvalStatus?: LibraryApprovalStatus | "all";
  visibilityScope?: VisibilityScope | "all";
  authorUid?: string;
  year?: number | "all";
  system?: "all" | "thpt" | "dgnl";
  sort?: "default" | "newest" | "title";
  includeSummary?: boolean;
  page?: number;
  limit?: number;
}

export interface LibraryCatalogSummary {
  totalExams: number;
  totalThptExams: number;
  totalDgnlExams: number;
  availableYears: number[];
  bySubject: Record<string, number>;
}

export interface LibraryStatsSummary {
  totalExams: number;
  totalQuestions: number;
  totalLinks: number;
  totalBatches: number;
  byGrade: Array<{ grade: number; count: number }>;
  bySubject: Array<{ subjectId: string; label: string; count: number }>;
  byFormat: Array<{ format: LibraryQuestionFormat; count: number }>;
  byDifficulty: Array<{ difficulty: DifficultyLevel; count: number }>;
  byApprovalStatus: Array<{ status: LibraryApprovalStatus; count: number }>;
  recentBatches: LibraryImportBatchRecord[];
}

