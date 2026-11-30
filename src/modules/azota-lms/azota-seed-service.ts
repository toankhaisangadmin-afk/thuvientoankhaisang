/**
 * TẦNG KIẾN TRÚC & DỊCH VỤ DỮ LIỆU AZOTA APPLIED MATH LIBRARIES (v2.0 — IndexedDB + Clean Repo)
 * Đã nâng cấp từ localStorage (5MB limit) sang Async IndexedDB (50-500MB+)
 * với tự động di trú dữ liệu cũ và cache RAM tốc độ cao.
 */

import type { AzotaExamDocument } from "./azota-types";
import rawSeedData from "./azota-seed-data.json";
import {
  idbGet,
  idbPut,
  STORE_AZOTA_EXAMS,
  STORE_USER_ATTEMPTS,
} from "../../infrastructure/storage/indexedDbStore";

export const AZOTA_APPLIED_MATH_STORAGE_KEY = "toankhaisang:azota_applied_math_seed:v1";
export const AZOTA_USER_ATTEMPTS_STORAGE_KEY = "toankhaisang:user_attempts:v1";
const IDB_SEED_RECORD_KEY = "azota_applied_math_seed_v2";
const IDB_ATTEMPTS_RECORD_KEY = "azota_user_attempts_v2";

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

        const prompt = q.promptLatex || "";
        const singleDollarCount = (prompt.match(/(?<!\$)\$(?!\$)/g) || []).length;
        if (singleDollarCount % 2 !== 0) {
          console.warn(`[LaTeX Warning] Câu hỏi ${q.id} có số lượng ký hiệu $ đơn lẻ lẻ (${singleDollarCount}).`);
        }
      });
    }
  });

  return { isValid: errors.length === 0, errors };
}

interface AzotaLocalDatabasePayloadModel {
  examLibrary: AzotaExamDocument[];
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

function buildSeedPayload(rawExams?: AppliedMathExamSet[]): AzotaSeedPayload {
  const examsToSeed =
    rawExams && rawExams.length > 0 ? rawExams : convertRawSeedToAppliedMathExams();
  const totalQuestions = examsToSeed.reduce((sum, ex) => sum + ex.questions.length, 0);
  return {
    version: "2.0.0",
    seededAt: new Date().toISOString(),
    totalExams: examsToSeed.length,
    totalQuestions,
    exams: examsToSeed,
  };
}

/**
 * 3. Nạp Kho Đề Toán Thực Tế xuống IndexedDB (bất đồng bộ, tránh tràn 5MB localStorage)
 * Tự động dọn khóa localStorage cũ sau khi lưu vào IndexedDB thành công.
 */
export async function seedAzotaAppliedMathExamsToIndexedDb(
  rawExams?: AppliedMathExamSet[],
  options: { overwrite?: boolean } = {},
): Promise<SeedResult> {
  if (!options.overwrite) {
    const existing = await idbGet<AzotaSeedPayload>(STORE_AZOTA_EXAMS, IDB_SEED_RECORD_KEY);
    if (existing && Array.isArray(existing.exams) && existing.exams.length > 0) {
      return {
        ok: true,
        message: `Đã nạp sẵn kho đề trong IndexedDB (${existing.totalExams} đề, ${existing.totalQuestions} câu).`,
        examCount: existing.totalExams,
        questionCount: existing.totalQuestions,
      };
    }
  }

  const payload = buildSeedPayload(rawExams);
  const validation = validateAppliedMathPayload(payload);
  if (!validation.isValid) {
    return {
      ok: false,
      message: "Dữ liệu seed không vượt qua kiểm định tính toàn vẹn LaTeX/Schema.",
      examCount: payload.totalExams,
      questionCount: payload.totalQuestions,
      validationErrors: validation.errors,
    };
  }

  const saved = await idbPut(STORE_AZOTA_EXAMS, IDB_SEED_RECORD_KEY, payload);
  if (saved && typeof window !== "undefined" && window.localStorage) {
    try {
      // Giải phóng quota 5MB localStorage từ phiên bản v1
      window.localStorage.removeItem(AZOTA_APPLIED_MATH_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    message: saved
      ? `Đã lưu an toàn ${payload.totalExams} bộ đề (${payload.totalQuestions} câu LaTeX) vào IndexedDB.`
      : `Đã nạp ${payload.totalExams} bộ đề (${payload.totalQuestions} câu) trên bộ nhớ RAM.`,
    examCount: payload.totalExams,
    questionCount: payload.totalQuestions,
  };
}

/**
 * Backward-compatible synchronous helper (kept for callers expecting SeedResult)
 */
export function seedAzotaAppliedMathExamsToLocalStorage(
  rawExams?: AppliedMathExamSet[],
  options: { overwrite?: boolean; storageKey?: string } = {},
): SeedResult {
  const payload = buildSeedPayload(rawExams);
  void seedAzotaAppliedMathExamsToIndexedDb(rawExams, { overwrite: options.overwrite });
  return {
    ok: true,
    message: `Đã chuẩn hóa ${payload.totalExams} bộ đề (${payload.totalQuestions} câu LaTeX) và đang đồng bộ xuống IndexedDB.`,
    examCount: payload.totalExams,
    questionCount: payload.totalQuestions,
  };
}

/**
 * 4. Lưu lịch sử làm bài vào IndexedDB + giữ bản gọn nhẹ cho truy xuất nhanh
 */
export function saveUserExamAttempt(attempt: UserExamAttemptRecord): void {
  if (typeof window === "undefined") return;
  let updatedList: UserExamAttemptRecord[] = [attempt];
  try {
    const raw = window.localStorage.getItem(AZOTA_USER_ATTEMPTS_STORAGE_KEY);
    const list: UserExamAttemptRecord[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((a) => a.attemptId === attempt.attemptId);
    if (idx >= 0) {
      list[idx] = attempt;
    } else {
      list.unshift(attempt);
    }
    updatedList = list.slice(0, 50);
    window.localStorage.setItem(AZOTA_USER_ATTEMPTS_STORAGE_KEY, JSON.stringify(updatedList));
  } catch (err) {
    console.warn("[UserAttempts] Chuyển sang lưu thuần IndexedDB:", err);
  }
  void idbPut(STORE_USER_ATTEMPTS, IDB_ATTEMPTS_RECORD_KEY, updatedList);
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
 * 5. In-Memory Indexing + Async IndexedDB Hydration Repository
 */
class AzotaMathRepository {
  private cache: AzotaSeedPayload | null = null;
  private questionIndexMap = new Map<string, AppliedMathQuestion>();

  private rebuildIndex(payload: AzotaSeedPayload): void {
    this.cache = payload;
    this.questionIndexMap.clear();
    for (const ex of payload.exams) {
      for (const q of ex.questions) {
        this.questionIndexMap.set(q.id, q);
      }
    }
  }

  public async hydrateFromIndexedDb(): Promise<AzotaSeedPayload> {
    if (this.cache) return this.cache;

    const fromIdb = await idbGet<AzotaSeedPayload>(STORE_AZOTA_EXAMS, IDB_SEED_RECORD_KEY);
    if (fromIdb && Array.isArray(fromIdb.exams) && fromIdb.exams.length > 0) {
      this.rebuildIndex(fromIdb);
      return fromIdb;
    }

    // Migrate legacy v1 localStorage if present
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const legacyRaw = window.localStorage.getItem(AZOTA_APPLIED_MATH_STORAGE_KEY);
        if (legacyRaw) {
          const legacyParsed = JSON.parse(legacyRaw) as AzotaSeedPayload;
          if (Array.isArray(legacyParsed.exams) && legacyParsed.exams.length > 0) {
            await idbPut(STORE_AZOTA_EXAMS, IDB_SEED_RECORD_KEY, legacyParsed);
            window.localStorage.removeItem(AZOTA_APPLIED_MATH_STORAGE_KEY);
            this.rebuildIndex(legacyParsed);
            return legacyParsed;
          }
        }
      } catch {
        // ignore malformed legacy JSON
      }
    }

    const freshPayload = buildSeedPayload();
    await idbPut(STORE_AZOTA_EXAMS, IDB_SEED_RECORD_KEY, freshPayload);
    this.rebuildIndex(freshPayload);
    return freshPayload;
  }

  public getPayload(): AzotaSeedPayload {
    if (this.cache) return this.cache;

    const payload = buildSeedPayload();
    this.rebuildIndex(payload);
    // Async hydrate/persist in background to avoid blocking UI thread
    void this.hydrateFromIndexedDb();
    return payload;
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
