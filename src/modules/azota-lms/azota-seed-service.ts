/**
 * TẦNG KIẾN TRÚC & DỊCH VỤ DỮ LIỆU AZOTA APPLIED MATH LIBRARIES (v1.0 — Enterprise Grade)
 * Tích hợp theo "Tài liệu Kiến trúc & Tư duy Thiết kế: Nạp Kho Đề Toán Thực Tế"
 */

import type { AzotaExamDocument, AzotaNormalizedQuestion } from "./azota-types";
import rawSeedData from "./azota-seed-data.json";

export const AZOTA_APPLIED_MATH_STORAGE_KEY = "toankhaisang:azota_applied_math_seed:v1";
export const AZOTA_USER_ATTEMPTS_STORAGE_KEY = "toankhaisang:user_attempts:v1";

export type GradeLevel = 10 | 11 | 12;

export interface AppliedMathQuestion {
  id: string;
  examId: string;
  order: number;
  promptLatex: string;
  optionsLatex?: Array<{ id: "A" | "B" | "C" | "D"; text: string }>;
  answerKey: string;
  solutionLatex: string;
  realWorldContext?: string;
  difficulty: "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";
}

export interface AppliedMathExamSet {
  id: string;
  code: string;
  title: string;
  grade: GradeLevel;
  source: "azota_seed";
  durationMinutes: number;
  questionCount: number;
  questions: AppliedMathQuestion[];
}

export interface AzotaSeedPayload {
  version: string;
  seededAt: string;
  totalExams: number;
  totalQuestions: number;
  exams: AppliedMathExamSet[];
}

export interface SeedResult {
  ok: boolean;
  message: string;
  examCount: number;
  questionCount: number;
  validationErrors?: string[];
}

export interface UserExamAttemptRecord {
  attemptId: string;
  examId: string;
  userId: string;
  startedAt: string;
  submittedAt?: string;
  score10: number;
  answers: Record<string, string>;
  isCompleted: boolean;
}

/**
 * 1. Kiểm định chất lượng & Toàn vẹn LaTeX (Validation Pipeline)
 */
export function validateAppliedMathPayload(payload: AzotaSeedPayload): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!payload || !Array.isArray(payload.exams)) {
    return { isValid: false, errors: ["Payload không hợp lệ hoặc thiếu mảng exams."] };
  }

  if (payload.exams.length === 0) {
    errors.push("Danh sách đề thi trống.");
  }

  const seenExamIds = new Set<string>();
  const seenQIds = new Set<string>();

  payload.exams.forEach((ex, exIdx) => {
    if (!ex.id) errors.push(`Đề thi số ${exIdx + 1} thiếu ID.`);
    if (seenExamIds.has(ex.id)) errors.push(`Trùng lặp ID đề thi: "${ex.id}".`);
    seenExamIds.add(ex.id);

    if (!Array.isArray(ex.questions) || ex.questions.length === 0) {
      errors.push(`Đề thi "${ex.title || ex.id}" không có câu hỏi.`);
    } else {
      ex.questions.forEach((q, qIdx) => {
        if (!q.id) errors.push(`Đề "${ex.id}" có câu hỏi vị trí ${qIdx + 1} thiếu ID.`);
        if (seenQIds.has(q.id)) errors.push(`Trùng lặp ID câu hỏi: "${q.id}".`);
        seenQIds.add(q.id);

        // Kiểm tra LaTeX delimiter balance ($ và $$)
        const prompt = q.promptLatex || "";
        const singleDollarCount = (prompt.match(/(?<!\$)\$(?!\$)/g) || []).length;
        if (singleDollarCount % 2 !== 0) {
          // Cảnh báo nhẹ nhưng không chặn hoàn toàn nếu do ký hiệu tiền tệ
          console.warn(`[LaTeX Warning] Câu hỏi ${q.id} có số lượng ký hiệu $ đơn lẻ lẻ (${singleDollarCount}).`);
        }
      });
    }
  });

  return { isValid: errors.length === 0, errors };
}

/**
 * 2. Chuyển đổi dữ liệu chuẩn từ rawSeedData sang AppliedMathExamSet
 */
export function convertRawSeedToAppliedMathExams(): AppliedMathExamSet[] {
  const payload = rawSeedData as unknown as AzotaLocalDatabasePayloadModel;
  const rawExams = payload.examLibrary || [];

  return rawExams.map((ex, idx) => {
    const grade: GradeLevel = ex.gradeLevel === 10 || ex.gradeLevel === 11 ? ex.gradeLevel : 12;
    const examId = `azota-math-g${grade}-${ex.id || idx + 1}`;

    const questions: AppliedMathQuestion[] = (ex.questions || []).map((q, qIdx) => ({
      id: `q-${examId}-${q.id || qIdx + 1}`,
      examId,
      order: q.rawIndex || qIdx + 1,
      promptLatex: (q.content || "").trim(),
      optionsLatex: q.options ? q.options.map((o) => ({ id: o.id, text: o.text.trim() })) : undefined,
      answerKey: q.correctOptionId || q.shortAnswerValue || "A",
      solutionLatex: (q.explanation || "").trim(),
      realWorldContext: q.topic || q.chapter || "Ứng dụng thực tiễn THPT",
      difficulty: q.difficulty || "thong_hieu",
    }));

    return {
      id: examId,
      code: ex.hashId || `azt${idx}`,
      title: ex.title || `Bộ đề Toán thực tế ${idx + 1}`,
      grade,
      source: "azota_seed",
      durationMinutes: ex.durationMinutes || 90,
      questionCount: questions.length,
      questions,
    };
  });
}

interface AzotaLocalDatabasePayloadModel {
  examLibrary: AzotaExamDocument[];
}

/**
 * 3. Nạp Kho Đề Toán Thực Tế xuống LocalStorage với QuotaExceededError & Overwrite Flag
 */
export function seedAzotaAppliedMathExamsToLocalStorage(
  rawExams?: AppliedMathExamSet[],
  options: { overwrite?: boolean; storageKey?: string } = {}
): SeedResult {
  const {
    overwrite = false,
    storageKey = AZOTA_APPLIED_MATH_STORAGE_KEY,
  } = options;

  if (typeof window === "undefined" || !window.localStorage) {
    return {
      ok: false,
      message: "Môi trường hiện tại không hỗ trợ window.localStorage.",
      examCount: 0,
      questionCount: 0,
    };
  }

  if (!overwrite && window.localStorage.getItem(storageKey)) {
    try {
      const existing = JSON.parse(window.localStorage.getItem(storageKey)!) as AzotaSeedPayload;
      return {
        ok: true,
        message: `Đã có sẵn kho dữ liệu trong localStorage (${existing.totalExams} đề, ${existing.totalQuestions} câu).`,
        examCount: existing.totalExams,
        questionCount: existing.totalQuestions,
      };
    } catch {
      // nếu parse lỗi thì tiến hành seed lại bên dưới
    }
  }

  const examsToSeed = rawExams && rawExams.length > 0 ? rawExams : convertRawSeedToAppliedMathExams();

  const totalQuestions = examsToSeed.reduce((sum, ex) => sum + ex.questions.length, 0);

  const payload: AzotaSeedPayload = {
    version: "1.0.0",
    seededAt: new Date().toISOString(),
    totalExams: examsToSeed.length,
    totalQuestions,
    exams: examsToSeed,
  };

  const validation = validateAppliedMathPayload(payload);
  if (!validation.isValid) {
    return {
      ok: false,
      message: "Dữ liệu seed không vượt qua kiểm định tính toàn vẹn LaTeX/Schema.",
      examCount: examsToSeed.length,
      questionCount: totalQuestions,
      validationErrors: validation.errors,
    };
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    return {
      ok: true,
      message: `Đã nạp thành công ${examsToSeed.length} bộ đề Toán thực tế (${totalQuestions} câu hỏi chuẩn LaTeX) vào localStorage.`,
      examCount: examsToSeed.length,
      questionCount: totalQuestions,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "QuotaExceededError";
    return {
      ok: false,
      message: `Không thể ghi vào localStorage do vượt hạn mức 5MB: ${errMsg}. Đề xuất chuyển sang IndexedDB.`,
      examCount: examsToSeed.length,
      questionCount: totalQuestions,
    };
  }
}

/**
 * 4. Tách biệt Dữ liệu Tĩnh (Seed) và Dữ liệu Động (User Attempts & Progress)
 */
export function saveUserExamAttempt(attempt: UserExamAttemptRecord): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(AZOTA_USER_ATTEMPTS_STORAGE_KEY);
    const list: UserExamAttemptRecord[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((a) => a.attemptId === attempt.attemptId);
    if (idx >= 0) {
      list[idx] = attempt;
    } else {
      list.unshift(attempt);
    }
    window.localStorage.setItem(AZOTA_USER_ATTEMPTS_STORAGE_KEY, JSON.stringify(list.slice(0, 50))); // giữ 50 bài gần nhất
  } catch (err) {
    console.warn("[UserAttempts] Không thể lưu lịch sử làm bài:", err);
  }
}

export function loadUserExamAttempts(userId?: string): UserExamAttemptRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AZOTA_USER_ATTEMPTS_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as UserExamAttemptRecord[];
    if (userId) {
      return list.filter((a) => a.userId === userId);
    }
    return list;
  } catch {
    return [];
  }
}

/**
 * 5. In-Memory Indexing & Caching Repository (Tăng tốc truy vấn RAM không cần parse lặp lại)
 */
class AzotaMathRepository {
  private cache: AzotaSeedPayload | null = null;
  private questionIndexMap = new Map<string, AppliedMathQuestion>();

  public getPayload(): AzotaSeedPayload {
    if (this.cache) return this.cache;

    // Tự động seed nếu chưa có trong localStorage
    const seedRes = seedAzotaAppliedMathExamsToLocalStorage(undefined, { overwrite: false });
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(AZOTA_APPLIED_MATH_STORAGE_KEY);
        if (raw) {
          this.cache = JSON.parse(raw) as AzotaSeedPayload;
        }
      } catch (err) {
        console.warn("[AzotaMathRepo] Lỗi đọc cache:", err);
      }
    }

    if (!this.cache) {
      // Fallback in-memory object
      const fallbackExams = convertRawSeedToAppliedMathExams();
      this.cache = {
        version: "1.0.0",
        seededAt: new Date().toISOString(),
        totalExams: fallbackExams.length,
        totalQuestions: fallbackExams.reduce((sum, e) => sum + e.questions.length, 0),
        exams: fallbackExams,
      };
    }

    // Xây dựng index map cho từng câu hỏi
    this.questionIndexMap.clear();
    for (const ex of this.cache.exams) {
      for (const q of ex.questions) {
        this.questionIndexMap.set(q.id, q);
      }
    }

    return this.cache;
  }

  public getExamsByGrade(grade: GradeLevel): AppliedMathExamSet[] {
    const p = this.getPayload();
    return p.exams.filter((e) => e.grade === grade);
  }

  public searchQuestions(keyword: string): AppliedMathQuestion[] {
    const p = this.getPayload();
    const kw = keyword.toLowerCase().trim();
    if (!kw) return [];
    const results: AppliedMathQuestion[] = [];
    for (const ex of p.exams) {
      for (const q of ex.questions) {
        if (
          q.promptLatex.toLowerCase().includes(kw) ||
          q.solutionLatex.toLowerCase().includes(kw) ||
          q.realWorldContext?.toLowerCase().includes(kw)
        ) {
          results.push(q);
        }
      }
    }
    return results;
  }

  public getQuestionById(qId: string): AppliedMathQuestion | undefined {
    this.getPayload();
    return this.questionIndexMap.get(qId);
  }

  public clearCache(): void {
    this.cache = null;
    this.questionIndexMap.clear();
  }
}

export const azotaMathRepo = new AzotaMathRepository();
