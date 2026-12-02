/**
 * @tks/library-normalizer — Bộ Chuẩn Hóa & Nạp Đề Cũ Đa Định Dạng
 *
 * Hỗ trợ tự động nhận diện và chuyển đổi các nguồn dữ liệu cũ:
 * 1. TKS Library v2 JSON (`tks.library.v2`)
 * 2. VinaTest Seed JSON (`questions[]` + `documentRepository[]`)
 * 3. Azota LMS JSON (`AzotaLocalDatabasePayload` hoặc `AzotaExamDocument` đơn/mảng)
 * 4. Danh mục 2.067 đề (`DolExamCatalog`: `thptExams[]` + `dgnlExams[]`)
 * 5. Văn bản đề thi Word / PDF / Azota copy (`Câu 1:`, `A. B. C. D.`, `*A.` hoặc Bảng đáp án cuối đề `1A 2B 3C...`)
 * 6. Bảng Excel / CSV / TSV (`grade,subject,chapter,topic,difficulty,format,content,A,B,C,D,answer,explanation`)
 *
 * Pure TypeScript: 0 phụ thuộc Node `fs`/`crypto`, chạy đồng nhất trên Browser, Cloudflare Workers & Node.
 */

import type { SchoolStage } from "./edu-types";
import {
  CANONICAL_PURPOSE_LABELS,
  CANONICAL_SUBJECTS,
  TKS_LIBRARY_SCHEMA_VERSION,
  type CanonicalExamPartSummary,
  type CanonicalExamRecord,
  type CanonicalQuestionRecord,
  type CurriculumFramework,
  type ExamPurposeCode,
  type ExamQuestionLinkRecord,
  type ExamSourceType,
  type LegacyImportDefaults,
  type LegacyImportFormat,
  type LegacyImportPreviewResult,
  type LibraryOriginSource,
  type LibraryQuestionFormat,
  type TksLibraryPackageV2,
} from "./library-schema";
import type {
  DifficultyLevel,
  MultipleChoiceQuestion,
  QuestionOption,
  StructuredStepExplanation,
  TrueFalseStatement,
} from "../modules/vinatest/vinatest-types";
import type {
  AzotaExamDocument,
  AzotaNormalizedQuestion,
} from "../modules/azota-lms/azota-types";

// =============================================================================
// 1. DETERMINISTIC HASHING, SANITIZATION & TAXONOMY INFERENCE
// =============================================================================

export function computeContentFingerprint(input: string): string {
  const normalized = input
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?()[\]{}"'`]/g, "")
    .trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `h${p1}${p2}`;
}

export function slugifyVietnamese(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 88);
}

export function isBrokenRscPointer(text?: string | null): boolean {
  if (!text) return false;
  const t = text.trim();
  return /^\$[0-9a-zA-Z]{1,4}$/.test(t) || /^\$L[0-9a-zA-Z]+$/.test(t);
}

export function cleanLegacyMathText(text?: string | null, fallback = ""): string {
  if (!text || typeof text !== "string") return fallback;
  if (isBrokenRscPointer(text)) return fallback;
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\\dfrac/g, "\\frac")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractHttpsMediaUrls(text?: string | null): string[] {
  if (!text || typeof text !== "string") return [];
  const urls = new Set<string>();
  const httpsMatches = text.match(
    /https:\/\/[^\s)"'<>]+\.(?:png|jpe?g|webp|gif|svg|mp3|wav|m4a)(?:\?[^\s)"'<>]*)?/gi,
  );
  if (httpsMatches) {
    for (const u of httpsMatches) urls.add(u);
  }
  const r2Matches = text.match(/\/api\/(?:files|cf\/media)\/[^\s)"'<>]+/gi);
  if (r2Matches) {
    for (const u of r2Matches) urls.add(u);
  }
  return Array.from(urls);
}

export function inferGradeNumber(raw?: unknown, fallback = 12): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(0, Math.min(12, Math.round(raw)));
  }
  if (typeof raw === "string") {
    const m = raw.match(/(\d{1,2})/);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n >= 0 && n <= 12) return n;
    }
  }
  return fallback;
}

export function gradeToSchoolStage(grade: number): SchoolStage {
  if (grade <= 0) return "preschool";
  if (grade <= 5) return "primary";
  if (grade <= 9) return "middle";
  return "high";
}

export function inferSubjectId(raw?: unknown, fallback = "math"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const low = raw.toLowerCase().trim();
  const exact = CANONICAL_SUBJECTS.find((s) => s.id === low);
  if (exact) return exact.id;
  for (const s of CANONICAL_SUBJECTS) {
    if (s.aliases.some((alias) => low.includes(alias))) {
      return s.id;
    }
  }
  return fallback;
}

export function inferDifficulty(raw?: unknown): DifficultyLevel {
  const low = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (low.includes("van_dung_cao") || low.includes("vdc") || low.includes("van dung cao") || low === "4") {
    return "van_dung_cao";
  }
  if (low.includes("van_dung") || low.includes("vd") || low.includes("van dung") || low === "3") {
    return "van_dung";
  }
  if (low.includes("nhan_biet") || low.includes("nb") || low.includes("nhan biet") || low === "1") {
    return "nhan_biet";
  }
  return "thong_hieu";
}

export function inferYearFromText(text?: string | null): number | undefined {
  if (!text) return undefined;
  const matches = text.match(/20[12][0-9]/g);
  if (!matches || matches.length === 0) return undefined;
  return Number.parseInt(matches[matches.length - 1], 10);
}

export function inferPurposeCode(raw?: string | null): ExamPurposeCode {
  const low = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (low.includes("dgnl") || low.includes("danh gia nang luc")) return "DGNL";
  if (low.includes("dgtd") || low.includes("danh gia tu duy")) return "DGTD";
  if (low.includes("tn thpt") || low.includes("tot nghiep") || low.includes("thpt qg")) return "THPT_QG";
  if (low.includes("giua ky 1") || low.includes("gk1") || low.includes("giua hk1")) return "GIUA_HK1";
  if (low.includes("giua ky 2") || low.includes("gk2") || low.includes("giua hk2")) return "GIUA_HK2";
  if (low.includes("hoc ky 1") || low.includes("hk1") || low.includes("ck1")) return "CUOI_HK1";
  if (low.includes("hoc ky 2") || low.includes("hk2") || low.includes("ck2")) return "CUOI_HK2";
  if (low.includes("kscl") || low.includes("khao sat")) return "KHAO_SAT";
  if (low.includes("chuyen de")) return "CHUYEN_DE";
  return "OTHER";
}

export function humanizeCatalogSlug(slug: string): string {
  const leaf = slug.split("/").pop() || slug;
  const cleaned = leaf
    .replace(/^dap-an-va-giai-thich-/i, "")
    .replace(/^de-thi-thu-/i, "Đề thi thử ")
    .replace(/^de-chinh-thuc-/i, "Đề chính thức ")
    .replace(/^de-tham-khao-/i, "Đề tham khảo ")
    .replace(/-/g, " ")
    .replace(/\btn thpt\b/gi, "TN THPT")
    .replace(/\bkscl\b/gi, "KSCL")
    .replace(/\bdgnl\b/gi, "ĐGNL")
    .replace(/\bdgtd\b/gi, "ĐGTD")
    .replace(/\bdhqg\b/gi, "ĐHQG")
    .replace(/\btp hcm\b/gi, "TP.HCM")
    .replace(/\btoan\b/gi, "Toán")
    .replace(/\bvat l[yi]\b/gi, "Vật Lý")
    .replace(/\bhoa hoc\b/gi, "Hóa Học")
    .replace(/\bsinh hoc\b/gi, "Sinh Học")
    .replace(/\btieng anh\b/gi, "Tiếng Anh")
    .replace(/\bngu van\b/gi, "Ngữ Văn")
    .replace(/\blich su\b/gi, "Lịch Sử")
    .replace(/\bdia l[yi]\b/gi, "Địa Lý")
    .replace(/\btin hoc\b/gi, "Tin Học")
    .replace(/\bma de\b/gi, "Mã đề")
    .replace(/\blop (\d+)\b/gi, "Lớp $1")
    .replace(/\bnam hoc\b/gi, "Năm học");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function computeExamPartSummary(questions: CanonicalQuestionRecord[]): CanonicalExamPartSummary {
  let mcq = 0;
  let trueFalse = 0;
  let shortAnswer = 0;
  let essay = 0;
  for (const q of questions) {
    if (q.format === "mcq") mcq++;
    else if (q.format === "true_false") trueFalse++;
    else if (q.format === "short_answer") shortAnswer++;
    else essay++;
  }
  return {
    mcq,
    trueFalse,
    shortAnswer,
    essay,
    total: questions.length,
  };
}

// =============================================================================
// 2. AUTO-DETECTION OF LEGACY DATA FORMATS
// =============================================================================

export function detectLegacyFormat(rawInput: unknown): Exclude<LegacyImportFormat, "auto"> {
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        return detectLegacyFormat(parsed);
      } catch {
        return "raw_text_exam";
      }
    }
    const firstLine = trimmed.split(/\r?\n/)[0] || "";
    if (/^("?grade"?|"?subject"?|"?content"?|"?cau_hoi"?|"?môn"?)/i.test(firstLine) && (firstLine.includes(",") || firstLine.includes("\t"))) {
      return "csv_tsv";
    }
    return "raw_text_exam";
  }

  if (Array.isArray(rawInput)) {
    const first = rawInput[0] as Record<string, unknown> | undefined;
    if (first && typeof first === "object") {
      if (Array.isArray(first.questions)) return "azota_json";
      if (typeof first.slug === "string" && typeof first.subjectId === "string") return "catalog_2067_json";
      if (typeof first.content === "string") return "vinatest_json";
    }
    return "vinatest_json";
  }

  if (rawInput && typeof rawInput === "object") {
    const obj = rawInput as Record<string, unknown>;
    if (obj.schemaVersion === TKS_LIBRARY_SCHEMA_VERSION && Array.isArray(obj.questions)) {
      return "tks_v2_json";
    }
    if (Array.isArray(obj.thptExams) || Array.isArray(obj.dgnlExams)) {
      return "catalog_2067_json";
    }
    if (Array.isArray(obj.examLibrary) || Array.isArray(obj.gradeSubjectTaxonomy)) {
      return "azota_json";
    }
    if (Array.isArray(obj.questions) && typeof obj.title === "string" && typeof obj.azotaId === "number") {
      return "azota_json";
    }
    if (Array.isArray(obj.questions) || Array.isArray(obj.documentRepository)) {
      return "vinatest_json";
    }
  }

  return "raw_text_exam";
}

// =============================================================================
// 3. LEGACY TEXT / WORD / PDF PARSER (INCLUDING TRAILING ANSWER KEYS)
// =============================================================================

function extractTrailingAnswerKeyTable(rawText: string): {
  bodyText: string;
  mcqKeyMap: Record<number, "A" | "B" | "C" | "D">;
} {
  const markerMatch = rawText.match(
    /\n\s*(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+(?:THAM\s+KHẢO|CHI\s+TIẾT|TRẮC\s+NGHIỆM)|ANSWER\s+KEY)\s*:?\s*\n([\s\S]+)$/i,
  );
  const mcqKeyMap: Record<number, "A" | "B" | "C" | "D"> = {};
  if (!markerMatch) {
    return { bodyText: rawText, mcqKeyMap };
  }

  const keyBlock = markerMatch[1];
  const pairRegex = /(?:Câu\s*)?(\d{1,3})\s*[.:)\-\s]\s*([ABCD])\b/gi;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(keyBlock)) !== null) {
    const qNum = Number.parseInt(m[1], 10);
    const ans = m[2].toUpperCase() as "A" | "B" | "C" | "D";
    if (qNum > 0 && qNum <= 200) {
      mcqKeyMap[qNum] = ans;
    }
  }

  const bodyText =
    Object.keys(mcqKeyMap).length > 0 ? rawText.slice(0, markerMatch.index).trim() : rawText;
  return { bodyText, mcqKeyMap };
}

function parseCsvRow(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

// =============================================================================
// 4. MASTER NORMALIZATION ENGINE -> TksLibraryPackageV2
// =============================================================================

export function normalizeLegacyLibraryPayload(
  rawInput: unknown,
  defaults: LegacyImportDefaults = {},
  requestedFormat: LegacyImportFormat = "auto",
): LegacyImportPreviewResult {
  const detectedFormat =
    requestedFormat === "auto" ? detectLegacyFormat(rawInput) : requestedFormat;
  const now = new Date().toISOString();
  const tenantId = defaults.tenantId || "tks-national";
  const visibilityScope = defaults.visibilityScope || "federated_global";
  const approvalStatus = defaults.approvalStatus || "approved";
  const authorUid = defaults.authorUid || "system-importer";
  const authorName = defaults.authorName || "Thư viện Toán Khai Sáng";
  const defaultGrade = defaults.grade ?? 12;
  const defaultSubject = defaults.subjectId || "math";
  const defaultCurriculum: CurriculumFramework = defaults.curriculum || "GDPT_2018";
  const defaultSourceType: ExamSourceType = defaults.sourceType || "legacy_import";

  const warnings: string[] = [];
  const externalMediaSet = new Set<string>();
  const questionByHash = new Map<string, CanonicalQuestionRecord>();
  const exams: CanonicalExamRecord[] = [];
  const links: ExamQuestionLinkRecord[] = [];
  let questionsParsed = 0;
  let dedupedInternal = 0;
  let skippedInvalid = 0;

  const registerQuestion = (
    draft: Omit<
      CanonicalQuestionRecord,
      "schemaVersion" | "contentHash" | "createdAt" | "updatedAt" | "version" | "usageCount"
    > & { createdAt?: string; updatedAt?: string; version?: number; usageCount?: number },
  ): CanonicalQuestionRecord | null => {
    const cleanContent = cleanLegacyMathText(draft.content);
    if (!cleanContent || cleanContent.length < 4) {
      skippedInvalid++;
      return null;
    }
    questionsParsed++;

    const hashSeed = [
      draft.taxonomy.subjectId,
      draft.format,
      cleanContent,
      (draft.options || []).map((o) => o.text).join("|"),
      (draft.statements || []).map((s) => s.text).join("|"),
      draft.shortAnswerValue || "",
    ].join("::");
    const contentHash = computeContentFingerprint(hashSeed);

    const existing = questionByHash.get(contentHash);
    if (existing) {
      dedupedInternal++;
      return existing;
    }

    const mediaUrls = Array.from(
      new Set([
        ...(draft.mediaUrls || []),
        ...extractHttpsMediaUrls(cleanContent),
        ...extractHttpsMediaUrls(draft.explanation),
      ]),
    );
    for (const u of mediaUrls) {
      if (u.startsWith("https://")) externalMediaSet.add(u);
    }

    const record: CanonicalQuestionRecord = {
      ...draft,
      content: cleanContent,
      explanation: cleanLegacyMathText(draft.explanation),
      mediaUrls,
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      contentHash,
      version: draft.version ?? 1,
      usageCount: draft.usageCount ?? 0,
      createdAt: draft.createdAt || now,
      updatedAt: draft.updatedAt || now,
      deletedAt: null,
    };
    questionByHash.set(contentHash, record);
    return record;
  };

  let parsedObj: unknown = rawInput;
  if (
    typeof rawInput === "string" &&
    detectedFormat !== "raw_text_exam" &&
    detectedFormat !== "csv_tsv"
  ) {
    try {
      parsedObj = JSON.parse(rawInput);
    } catch {
      warnings.push("JSON đầu vào không hợp lệ, chuyển sang phân tích văn bản thô.");
    }
  }

  // --- A. TKS v2 Canonical Package ---
  if (detectedFormat === "tks_v2_json" && parsedObj && typeof parsedObj === "object") {
    const pkg = parsedObj as Partial<TksLibraryPackageV2>;
    const qMap = new Map<string, CanonicalQuestionRecord>();
    for (const q of pkg.questions || []) {
      const reg = registerQuestion({
        ...q,
        tenantId: q.tenantId || tenantId,
        visibilityScope: q.visibilityScope || visibilityScope,
        approvalStatus: q.approvalStatus || approvalStatus,
        authorUid: q.authorUid || authorUid,
        authorName: q.authorName || authorName,
        originSource: q.originSource || "tks_v2",
      });
      if (reg) qMap.set(q.id, reg);
    }
    for (const ex of pkg.exams || []) {
      const remappedQIds = (ex.questionIds || [])
        .map((qid) => qMap.get(qid)?.id || qid)
        .filter(Boolean);
      const examHash = ex.contentHash || computeContentFingerprint(`${ex.title}|${ex.grade}|${remappedQIds.join(",")}`);
      exams.push({
        ...ex,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: examHash,
        tenantId: ex.tenantId || tenantId,
        visibilityScope: ex.visibilityScope || visibilityScope,
        approvalStatus: ex.approvalStatus || approvalStatus,
        questionIds: remappedQIds,
        version: ex.version ?? 1,
        attemptCount: ex.attemptCount ?? 0,
        createdAt: ex.createdAt || now,
        updatedAt: ex.updatedAt || now,
        deletedAt: null,
      });
      remappedQIds.forEach((qid, idx) => {
        const qObj = qMap.get(qid);
        const pg =
          qObj?.format === "true_false"
            ? 2
            : qObj?.format === "short_answer"
              ? 3
              : qObj?.format === "essay"
                ? 4
                : 1;
        links.push({ examId: ex.id, questionId: qid, sortOrder: idx + 1, partGroup: pg, points: 0.25 });
      });
    }
  }

  // --- B. VinaTest Legacy JSON ---
  else if (detectedFormat === "vinatest_json") {
    const rawList = Array.isArray(parsedObj)
      ? parsedObj
      : ((parsedObj as { questions?: MultipleChoiceQuestion[] })?.questions || []);
    const docsList =
      !Array.isArray(parsedObj) && parsedObj && typeof parsedObj === "object"
        ? (parsedObj as { documentRepository?: Array<Record<string, unknown>> }).documentRepository || []
        : [];

    const docQuestionIds: string[] = [];
    for (const rawQ of rawList as MultipleChoiceQuestion[]) {
      if (!rawQ) continue;
      const gradeNum = inferGradeNumber(rawQ.grade, defaultGrade);
      const subjectId = inferSubjectId(rawQ.subjectId, defaultSubject);
      const format: LibraryQuestionFormat = rawQ.format || "mcq";
      const reg = registerQuestion({
        id: rawQ.id || `q-${computeContentFingerprint(rawQ.content || String(Math.random()))}`,
        legacyId: rawQ.id,
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName,
        curriculum: defaultCurriculum,
        taxonomy: {
          stage: gradeToSchoolStage(gradeNum),
          grade: gradeNum,
          subjectId,
          chapterTitle: cleanLegacyMathText(rawQ.chapter, "Tổng hợp"),
          topicId: rawQ.topicId,
          topicTitle: cleanLegacyMathText(rawQ.topic, "Chuyên đề trọng tâm"),
          microSkill: cleanLegacyMathText(rawQ.questionCategory, "Vận dụng kiến thức"),
          tags: Array.isArray(rawQ.trackIds) ? rawQ.trackIds : [],
        },
        format,
        questionType: rawQ.questionType || "calculation",
        difficulty: inferDifficulty(rawQ.difficulty),
        content: rawQ.content,
        options: rawQ.options,
        correctOptionId: rawQ.correctOptionId,
        statements: rawQ.statements,
        shortAnswerValue: rawQ.shortAnswerValue,
        explanation: rawQ.explanation || "",
        structuredExplanation: rawQ.structuredExplanation,
        mediaUrls: rawQ.imageUrl ? [rawQ.imageUrl] : [],
        year: defaults.year,
        sourceLabel: defaults.sourceName || "Thư viện Toán Khai Sáng",
        originSource: "vinatest",
      });
      if (reg) docQuestionIds.push(reg.id);
    }

    for (const d of docsList) {
      const docTitle = String(d.title || "Đề thi chuẩn hóa Toán Khai Sáng");
      const gradeNum = inferGradeNumber(d.grade, defaultGrade);
      const subjectId = inferSubjectId(String(d.subjectId || defaultSubject), defaultSubject);
      const purposeCode = inferPurposeCode(docTitle);
      const examId = String(d.id || `ex-${computeContentFingerprint(docTitle)}`);
      exams.push({
        id: examId,
        slug: slugifyVietnamese(docTitle) || examId,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: computeContentFingerprint(`${docTitle}|${gradeNum}|${subjectId}`),
        legacyId: String(d.id || ""),
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName: String(d.authorName || authorName),
        title: docTitle,
        description: String(d.sourceType || "Tài liệu đề thi chuẩn hóa"),
        stage: gradeToSchoolStage(gradeNum),
        grade: gradeNum,
        subjectId,
        curriculum: defaultCurriculum,
        purposeCode,
        purposeLabel: CANONICAL_PURPOSE_LABELS[purposeCode],
        year: typeof d.year === "number" ? d.year : inferYearFromText(docTitle),
        sourceType: defaultSourceType,
        originSource: "vinatest",
        durationMinutes: Number(d.durationMinutes || 90),
        tags: [subjectId, `lop-${gradeNum}`],
        partSummary: {
          mcq: Number(d.questionCount || 0),
          trueFalse: 0,
          shortAnswer: 0,
          essay: 0,
          total: Number(d.questionCount || 0),
        },
        questionIds: [],
        externalPdfUrl: typeof d.pdfUrl === "string" ? d.pdfUrl : undefined,
        externalWordUrl: typeof d.wordUrl === "string" ? d.wordUrl : undefined,
        version: 1,
        attemptCount: Number(d.communityAttempts || 0),
        avgScore10: typeof d.communityAvgScore === "number" ? d.communityAvgScore : null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }

    if (docQuestionIds.length > 0 && docsList.length === 0) {
      const title = defaults.examTitle || defaults.sourceName || "Bộ câu hỏi chuẩn hóa Toán Khai Sáng";
      const qs = Array.from(questionByHash.values());
      const examId = `ex-${computeContentFingerprint(`${title}|${docQuestionIds.join(",")}`)}`;
      exams.push({
        id: examId,
        slug: slugifyVietnamese(title) || examId,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: computeContentFingerprint(`${title}|${docQuestionIds.length}`),
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName,
        title,
        description: "Chuẩn hóa tự động từ gói dữ liệu JSON đề cũ",
        stage: gradeToSchoolStage(defaultGrade),
        grade: defaultGrade,
        subjectId: defaultSubject,
        curriculum: defaultCurriculum,
        purposeCode: defaults.purposeCode || "CHUYEN_DE",
        purposeLabel: CANONICAL_PURPOSE_LABELS[defaults.purposeCode || "CHUYEN_DE"],
        year: defaults.year,
        sourceType: defaultSourceType,
        originSource: "vinatest",
        durationMinutes: defaults.durationMinutes || 90,
        tags: [defaultSubject, `lop-${defaultGrade}`],
        partSummary: computeExamPartSummary(qs),
        questionIds: qs.map((q) => q.id),
        version: 1,
        attemptCount: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      qs.forEach((q, idx) => {
        const pg = q.format === "true_false" ? 2 : q.format === "short_answer" ? 3 : q.format === "essay" ? 4 : 1;
        links.push({ examId, questionId: q.id, sortOrder: idx + 1, partGroup: pg, points: 0.25 });
      });
    }
  }

  // --- C. Azota LMS JSON (Single Exam, Array of Exams, or Full Payload) ---
  else if (detectedFormat === "azota_json") {
    let azotaExams: AzotaExamDocument[] = [];
    if (Array.isArray(parsedObj)) {
      azotaExams = parsedObj as AzotaExamDocument[];
    } else if (parsedObj && typeof parsedObj === "object") {
      const obj = parsedObj as Record<string, unknown>;
      if (Array.isArray(obj.examLibrary)) azotaExams = obj.examLibrary as AzotaExamDocument[];
      else if (Array.isArray(obj.exams)) azotaExams = obj.exams as AzotaExamDocument[];
      else if (Array.isArray(obj.questions)) azotaExams = [obj as unknown as AzotaExamDocument];
    }

    for (const ex of azotaExams) {
      if (!ex || !ex.title) continue;
      const gradeNum = inferGradeNumber(ex.gradeLevel, defaultGrade);
      const subjectId = inferSubjectId(ex.subjectName || String(ex.subjectId || ""), defaultSubject);
      const purposeCode = inferPurposeCode(ex.purposeName || ex.title);
      const examQuestions: CanonicalQuestionRecord[] = [];
      const examId = ex.id || `az-${ex.azotaId || computeContentFingerprint(ex.title)}`;

      for (const aq of (ex.questions || []) as AzotaNormalizedQuestion[]) {
        const qId = aq.id || `${examId}-q${aq.rawIndex || examQuestions.length + 1}`;
        const reg = registerQuestion({
          id: qId,
          legacyId: String(aq.azotaQuestionId || aq.id || ""),
          tenantId,
          visibilityScope,
          approvalStatus,
          authorUid,
          authorName: ex.authorName || authorName,
          curriculum: defaultCurriculum,
          taxonomy: {
            stage: gradeToSchoolStage(gradeNum),
            grade: gradeNum,
            subjectId,
            chapterTitle: cleanLegacyMathText(aq.chapter, ex.purposeName || "Tổng hợp"),
            topicTitle: cleanLegacyMathText(aq.topic, ex.title),
            microSkill: cleanLegacyMathText(aq.questionCategory, "Kỹ năng giải toán"),
            tags: [ex.sourceOrigin || "azota"],
          },
          format: aq.format || "mcq",
          questionType: "calculation",
          difficulty: inferDifficulty(aq.difficulty),
          content: aq.content,
          options: aq.options?.map((o) => ({ id: o.id, text: cleanLegacyMathText(o.text) })),
          correctOptionId: aq.correctOptionId,
          statements: aq.statements?.map((st) => ({
            id: st.id,
            text: cleanLegacyMathText(st.text),
            isTrue: st.isTrue,
            explanation: cleanLegacyMathText(st.explanation),
          })),
          shortAnswerValue: aq.shortAnswerValue,
          explanation: aq.explanation || "",
          mediaUrls: [...(aq.imageUrls || []), ...(aq.explanationImageUrls || [])],
          year: inferYearFromText(ex.title) || defaults.year,
          sourceLabel: ex.title,
          originSource: "azota",
          createdAt: ex.createdAt || now,
          updatedAt: ex.updatedAt || now,
        });
        if (reg) examQuestions.push(reg);
      }

      exams.push({
        id: examId,
        slug: slugifyVietnamese(ex.title) || examId,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: computeContentFingerprint(`${ex.title}|${gradeNum}|${examQuestions.map((q) => q.contentHash).join(",")}`),
        legacyId: String(ex.azotaId || ex.id),
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName: ex.authorName || authorName,
        title: ex.title,
        description: ex.purposeName || "Đề thi chuẩn hóa Toán Khai Sáng",
        stage: gradeToSchoolStage(gradeNum),
        grade: gradeNum,
        subjectId,
        curriculum: defaultCurriculum,
        purposeCode,
        purposeLabel: ex.purposeName || CANONICAL_PURPOSE_LABELS[purposeCode],
        year: inferYearFromText(ex.title) || defaults.year,
        sourceType: ex.sourceOrigin === "teacher_private" ? "teacher_custom" : "legacy_import",
        originSource: "azota",
        durationMinutes: Number(ex.durationMinutes || 90),
        tags: [subjectId, `lop-${gradeNum}`, ex.sourceOrigin || "azota"],
        partSummary: computeExamPartSummary(examQuestions),
        questionIds: examQuestions.map((q) => q.id),
        version: 1,
        attemptCount: Number(ex.totalShares || 0),
        createdAt: ex.createdAt || now,
        updatedAt: ex.updatedAt || now,
        deletedAt: null,
      });

      examQuestions.forEach((q, idx) => {
        const pg = q.format === "true_false" ? 2 : q.format === "short_answer" ? 3 : q.format === "essay" ? 4 : 1;
        links.push({ examId, questionId: q.id, sortOrder: idx + 1, partGroup: pg, points: 0.25 });
      });
    }
  }

  // --- D. 2.067 Catalog JSON ---
  else if (detectedFormat === "catalog_2067_json") {
    const entries: Array<Record<string, unknown>> = [];
    if (Array.isArray(parsedObj)) {
      entries.push(...(parsedObj as Array<Record<string, unknown>>));
    } else if (parsedObj && typeof parsedObj === "object") {
      const obj = parsedObj as Record<string, unknown>;
      if (Array.isArray(obj.thptExams)) entries.push(...(obj.thptExams as Array<Record<string, unknown>>));
      if (Array.isArray(obj.dgnlExams)) entries.push(...(obj.dgnlExams as Array<Record<string, unknown>>));
    }
    for (const e of entries) {
      const slugRaw = String(e.slug || "");
      if (!slugRaw) continue;
      const title = humanizeCatalogSlug(slugRaw);
      const gradeNum = inferGradeNumber(title, defaultGrade);
      const subjectId = inferSubjectId(String(e.subjectId || ""), defaultSubject);
      const purposeCode = inferPurposeCode(slugRaw);
      const examId = `cat-${computeContentFingerprint(slugRaw)}`;
      exams.push({
        id: examId,
        slug: slugifyVietnamese(slugRaw) || examId,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: computeContentFingerprint(slugRaw),
        legacyId: slugRaw,
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName,
        title,
        description: "Danh mục đề thi lịch sử đã chuẩn hóa taxonomy",
        stage: gradeToSchoolStage(gradeNum),
        grade: gradeNum,
        subjectId,
        curriculum: purposeCode === "DGNL" ? "DGNL_HQG" : defaultCurriculum,
        purposeCode,
        purposeLabel: CANONICAL_PURPOSE_LABELS[purposeCode],
        year: inferYearFromText(slugRaw),
        sourceType: slugRaw.includes("chinh-thuc")
          ? "official"
          : slugRaw.includes("thi-thu")
            ? "school_mock"
            : "reference",
        originSource: "dol_catalog",
        durationMinutes: subjectId === "math" || subjectId === "dgnl" ? 90 : 50,
        tags: [subjectId, `lop-${gradeNum}`, purposeCode.toLowerCase()],
        partSummary: { mcq: 0, trueFalse: 0, shortAnswer: 0, essay: 0, total: 0 },
        questionIds: [],
        externalPdfUrl: typeof e.pdfPageUrl === "string" ? e.pdfPageUrl : undefined,
        version: 1,
        attemptCount: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }
  }

  // --- E. CSV / TSV Spreadsheet Import ---
  else if (detectedFormat === "csv_tsv") {
    const text = typeof rawInput === "string" ? rawInput.trim() : "";
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length >= 2) {
      const delimiter = lines[0].includes("\t") ? "\t" : ",";
      const headers = parseCsvRow(lines[0], delimiter).map((h) => h.toLowerCase().trim());
      const col = (row: string[], names: string[]): string => {
        for (const n of names) {
          const idx = headers.indexOf(n);
          if (idx >= 0 && row[idx] !== undefined) return row[idx];
        }
        return "";
      };

      const importedQs: CanonicalQuestionRecord[] = [];
      for (let i = 1; i < lines.length; i++) {
        const row = parseCsvRow(lines[i], delimiter);
        const content = col(row, ["content", "cau_hoi", "question", "noi_dung"]);
        if (!content) continue;
        const gradeNum = inferGradeNumber(col(row, ["grade", "lop", "khoi"]), defaultGrade);
        const subjectId = inferSubjectId(col(row, ["subject", "subjectid", "mon"]), defaultSubject);
        const fmtRaw = col(row, ["format", "dang"]).toLowerCase();
        const format: LibraryQuestionFormat =
          fmtRaw.includes("true") || fmtRaw.includes("dung")
            ? "true_false"
            : fmtRaw.includes("short") || fmtRaw.includes("ngan")
              ? "short_answer"
              : fmtRaw.includes("essay") || fmtRaw.includes("tu_luan")
                ? "essay"
                : "mcq";
        const ans = col(row, ["answer", "dap_an", "key"]).trim();
        const optA = col(row, ["a", "opt_a"]);
        const optB = col(row, ["b", "opt_b"]);
        const optC = col(row, ["c", "opt_c"]);
        const optD = col(row, ["d", "opt_d"]);

        const reg = registerQuestion({
          id: `csv-${computeContentFingerprint(`${i}|${content}`)}`,
          tenantId,
          visibilityScope,
          approvalStatus,
          authorUid,
          authorName,
          curriculum: defaultCurriculum,
          taxonomy: {
            stage: gradeToSchoolStage(gradeNum),
            grade: gradeNum,
            subjectId,
            chapterTitle: col(row, ["chapter", "chuong"]) || "Tổng hợp",
            topicTitle: col(row, ["topic", "chu_de", "bai"]) || "Chuyên đề",
            microSkill: col(row, ["skill", "micro_skill", "dang_toan"]) || "Bài tập tổng hợp",
            tags: ["csv-import"],
          },
          format,
          questionType: "calculation",
          difficulty: inferDifficulty(col(row, ["difficulty", "muc_do", "level"])),
          content,
          options:
            format === "mcq"
              ? [
                  { id: "A", text: optA || "Phương án A" },
                  { id: "B", text: optB || "Phương án B" },
                  { id: "C", text: optC || "Phương án C" },
                  { id: "D", text: optD || "Phương án D" },
                ]
              : undefined,
          correctOptionId:
            format === "mcq" && ["A", "B", "C", "D"].includes(ans.toUpperCase())
              ? (ans.toUpperCase() as "A" | "B" | "C" | "D")
              : format === "mcq"
                ? "A"
                : undefined,
          shortAnswerValue: format === "short_answer" ? ans : undefined,
          explanation: col(row, ["explanation", "loi_giai", "huong_dan"]),
          mediaUrls: [],
          year: defaults.year,
          sourceLabel: defaults.sourceName || "CSV/Excel Import",
          originSource: "csv_tsv",
        });
        if (reg) importedQs.push(reg);
      }

      if (importedQs.length > 0) {
        const title = defaults.examTitle || defaults.sourceName || "Đề nhập từ Bảng tính CSV/Excel";
        const examId = `ex-${computeContentFingerprint(`${title}|${importedQs.length}`)}`;
        exams.push({
          id: examId,
          slug: slugifyVietnamese(title) || examId,
          schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
          contentHash: computeContentFingerprint(`${title}|${importedQs.map((q) => q.contentHash).join(",")}`),
          tenantId,
          visibilityScope,
          approvalStatus,
          authorUid,
          authorName,
          title,
          description: `Nhập tự động ${importedQs.length} câu hỏi từ bảng CSV/TSV`,
          stage: gradeToSchoolStage(defaultGrade),
          grade: defaultGrade,
          subjectId: defaultSubject,
          curriculum: defaultCurriculum,
          purposeCode: defaults.purposeCode || "CHUYEN_DE",
          purposeLabel: CANONICAL_PURPOSE_LABELS[defaults.purposeCode || "CHUYEN_DE"],
          year: defaults.year,
          sourceType: defaultSourceType,
          originSource: "csv_tsv",
          durationMinutes: defaults.durationMinutes || 60,
          tags: [defaultSubject, `lop-${defaultGrade}`, "csv"],
          partSummary: computeExamPartSummary(importedQs),
          questionIds: importedQs.map((q) => q.id),
          version: 1,
          attemptCount: 0,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        importedQs.forEach((q, idx) => {
          const pg = q.format === "true_false" ? 2 : q.format === "short_answer" ? 3 : q.format === "essay" ? 4 : 1;
          links.push({ examId, questionId: q.id, sortOrder: idx + 1, partGroup: pg, points: 0.25 });
        });
      }
    }
  }

  // --- F. Raw Text / Legacy Word & PDF Paste (with Trailing Answer Table Support) ---
  else {
    const rawStr = typeof rawInput === "string" ? rawInput : JSON.stringify(rawInput || "");
    const { bodyText, mcqKeyMap } = extractTrailingAnswerKeyTable(rawStr);
    const blocks = bodyText
      .split(/(?=\n?\s*(?:Câu|Bài|Question)\s+\d+\s*[.:])/i)
      .map((b) => b.trim())
      .filter((b) => /^(?:Câu|Bài|Question)\s+\d+/i.test(b));

    const parsedQuestions: CanonicalQuestionRecord[] = [];

    blocks.forEach((block, blockIdx) => {
      const lines = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) return;

      const headerNumMatch = lines[0].match(/^(?:Câu|Bài|Question)\s+(\d+)/i);
      const qNum = headerNumMatch ? Number.parseInt(headerNumMatch[1], 10) : blockIdx + 1;
      let firstLine = lines[0].replace(/^(?:Câu|Bài|Question)\s+\d+\s*[.:]\s*/i, "").trim();

      // Extract optional bracket tags e.g. [Vận dụng] [Chương: Hàm số]
      let tagChapter = "";
      let tagDifficulty: DifficultyLevel | null = null;
      firstLine = firstLine.replace(/\[([^\]]+)\]/g, (_, inner: string) => {
        const low = inner.toLowerCase();
        if (low.includes("nhận biết") || low.includes("thông hiểu") || low.includes("vận dụng")) {
          tagDifficulty = inferDifficulty(inner);
        } else if (low.includes("chương") || low.includes("chuyên đề")) {
          tagChapter = inner.replace(/^(?:chương|chuyên đề)\s*:\s*/i, "").trim();
        }
        return "";
      }).trim();

      const optionLines: Array<{ id: "A" | "B" | "C" | "D"; text: string; isCorrect: boolean }> = [];
      const tfLines: TrueFalseStatement[] = [];
      let shortAns = "";
      let inlineMcqAns: "A" | "B" | "C" | "D" | undefined;
      const expLines: string[] = [];
      let readingExplanation = false;
      const stemExtra: string[] = [];

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];

        // Support inline multi-option row like "A. 1   B. 2   C. 3   D. 4"
        const inlineQuad = line.match(
          /^(\*)?A[.)]\s*(.+?)\s+(\*)?B[.)]\s*(.+?)\s+(\*)?C[.)]\s*(.+?)\s+(\*)?D[.)]\s*(.+)$/,
        );
        if (inlineQuad) {
          optionLines.push(
            { id: "A", text: inlineQuad[2].trim(), isCorrect: Boolean(inlineQuad[1]) },
            { id: "B", text: inlineQuad[4].trim(), isCorrect: Boolean(inlineQuad[3]) },
            { id: "C", text: inlineQuad[6].trim(), isCorrect: Boolean(inlineQuad[5]) },
            { id: "D", text: inlineQuad[8].trim(), isCorrect: Boolean(inlineQuad[7]) },
          );
          readingExplanation = false;
          continue;
        }

        const optMatch = line.match(/^(\*)?([A-D])[.)]\s*(.+)$/);
        const tfMatch = line.match(/^(\*)?([a-d])\)\s*(.+)$/);
        const ansMatch = line.match(/^(?:Đáp\s*(?:án|số)|Chọn|DS)\s*[:=]\s*(.+)$/i);
        const expMatch = line.match(/^(?:Lời\s*giải|Hướng\s*dẫn|HD)\s*[:=]\s*(.*)$/i);

        if (expMatch) {
          readingExplanation = true;
          if (expMatch[1].trim()) expLines.push(expMatch[1].trim());
        } else if (ansMatch) {
          readingExplanation = false;
          const val = ansMatch[1].trim();
          if (/^[A-D]$/i.test(val)) {
            inlineMcqAns = val.toUpperCase() as "A" | "B" | "C" | "D";
          } else {
            shortAns = val;
          }
        } else if (optMatch && !readingExplanation) {
          optionLines.push({
            id: optMatch[2].toUpperCase() as "A" | "B" | "C" | "D",
            text: optMatch[3].trim(),
            isCorrect: Boolean(optMatch[1]),
          });
        } else if (tfMatch && !readingExplanation) {
          const sId = tfMatch[2].toLowerCase() as "a" | "b" | "c" | "d";
          let stmtText = tfMatch[3].trim();
          let isTrue = Boolean(tfMatch[1]);
          if (/\((?:Đúng|Đ)\)\s*$/i.test(stmtText)) {
            isTrue = true;
            stmtText = stmtText.replace(/\((?:Đúng|Đ)\)\s*$/i, "").trim();
          } else if (/\((?:Sai|S)\)\s*$/i.test(stmtText)) {
            isTrue = false;
            stmtText = stmtText.replace(/\((?:Sai|S)\)\s*$/i, "").trim();
          }
          tfLines.push({ id: sId, text: stmtText, isTrue });
        } else if (readingExplanation) {
          expLines.push(line);
        } else {
          stemExtra.push(line);
        }
      }

      const fullStem = [firstLine, ...stemExtra].filter(Boolean).join("\n");
      const explanation = expLines.join("\n").trim();

      let format: LibraryQuestionFormat = "essay";
      let options: QuestionOption[] | undefined;
      let correctOptionId: "A" | "B" | "C" | "D" | undefined;
      let statements: TrueFalseStatement[] | undefined;
      let shortAnswerValue: string | undefined;

      if (tfLines.length >= 2) {
        format = "true_false";
        statements = tfLines;
      } else if (optionLines.length >= 2) {
        format = "mcq";
        options = optionLines.map((o) => ({ id: o.id, text: o.text }));
        correctOptionId =
          optionLines.find((o) => o.isCorrect)?.id ||
          inlineMcqAns ||
          mcqKeyMap[qNum] ||
          "A";
      } else if (shortAns) {
        format = "short_answer";
        shortAnswerValue = shortAns;
      }

      const reg = registerQuestion({
        id: `txt-${computeContentFingerprint(`${qNum}|${fullStem}`)}`,
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName,
        curriculum: defaultCurriculum,
        taxonomy: {
          stage: gradeToSchoolStage(defaultGrade),
          grade: defaultGrade,
          subjectId: defaultSubject,
          chapterTitle: tagChapter || defaults.examTitle || "Tổng hợp",
          topicTitle: defaults.examTitle || "Đề thi chuẩn hóa",
          microSkill:
            format === "true_false"
              ? "Trắc nghiệm Đúng/Sai"
              : format === "short_answer"
                ? "Trả lời ngắn"
                : format === "essay"
                  ? "Tự luận"
                  : "Trắc nghiệm 4 lựa chọn",
          tags: ["raw-text-import"],
        },
        format,
        questionType: "calculation",
        difficulty: tagDifficulty || "thong_hieu",
        content: fullStem,
        options,
        correctOptionId,
        statements,
        shortAnswerValue,
        explanation,
        mediaUrls: [],
        year: defaults.year || inferYearFromText(defaults.examTitle),
        sourceLabel: defaults.examTitle || defaults.sourceName || "Đề văn bản cũ",
        originSource: "word_text",
      });
      if (reg) parsedQuestions.push(reg);
    });

    if (parsedQuestions.length > 0) {
      const title = defaults.examTitle || defaults.sourceName || "Đề thi nhập từ Văn bản / Word cũ";
      const examId = `ex-${computeContentFingerprint(`${title}|${parsedQuestions.length}`)}`;
      const purposeCode = defaults.purposeCode || inferPurposeCode(title);
      exams.push({
        id: examId,
        slug: slugifyVietnamese(title) || examId,
        schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
        contentHash: computeContentFingerprint(`${title}|${parsedQuestions.map((q) => q.contentHash).join(",")}`),
        tenantId,
        visibilityScope,
        approvalStatus,
        authorUid,
        authorName,
        title,
        description: `Bóc tách tự động ${parsedQuestions.length} câu hỏi (${Object.keys(mcqKeyMap).length > 0 ? "đã khớp bảng đáp án cuối đề" : "chuẩn BGD 2025"})`,
        stage: gradeToSchoolStage(defaultGrade),
        grade: defaultGrade,
        subjectId: defaultSubject,
        curriculum: defaultCurriculum,
        purposeCode,
        purposeLabel: CANONICAL_PURPOSE_LABELS[purposeCode],
        year: defaults.year || inferYearFromText(title),
        sourceType: defaultSourceType,
        originSource: "word_text",
        durationMinutes: defaults.durationMinutes || 90,
        tags: [defaultSubject, `lop-${defaultGrade}`],
        partSummary: computeExamPartSummary(parsedQuestions),
        questionIds: parsedQuestions.map((q) => q.id),
        version: 1,
        attemptCount: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      parsedQuestions.forEach((q, idx) => {
        const pg = q.format === "true_false" ? 2 : q.format === "short_answer" ? 3 : q.format === "essay" ? 4 : 1;
        links.push({ examId, questionId: q.id, sortOrder: idx + 1, partGroup: pg, points: 0.25 });
      });
    } else if (rawStr.trim().length > 0) {
      warnings.push("Không tìm thấy cấu trúc 'Câu 1:', 'Câu 2:'... trong văn bản.");
    }
  }

  const questions = Array.from(questionByHash.values());

  return {
    detectedFormat,
    package: {
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      exportedAt: now,
      tenantId,
      sourceName: defaults.sourceName || defaults.examTitle || `Import (${detectedFormat})`,
      exams,
      questions,
      links,
    },
    diagnostics: {
      examsParsed: exams.length,
      questionsParsed,
      dedupedInternal,
      skippedInvalid,
      externalMediaUrls: Array.from(externalMediaSet),
      warnings,
    },
  };
}

// =============================================================================
// 5. ADAPTERS: CONVERT CANONICAL V2 RECORDS BACK TO ARENA / AZOTA LMS FORMATS
// =============================================================================

export function toMultipleChoiceQuestion(q: CanonicalQuestionRecord): MultipleChoiceQuestion {
  const format = q.format === "essay" ? "short_answer" : q.format;
  const structuredExplanation: StructuredStepExplanation | undefined =
    q.structuredExplanation ||
    (q.explanation
      ? {
          givenInfo: "Xem dữ kiện đề bài.",
          conceptHint: q.taxonomy.microSkill || q.taxonomy.topicTitle || "Nhận diện dạng toán.",
          stepByStep: q.explanation,
        }
      : undefined);

  return {
    id: q.id,
    subjectId: q.taxonomy.subjectId,
    topicId: q.taxonomy.topicId || slugifyVietnamese(q.taxonomy.topicTitle) || "general",
    trackIds: q.taxonomy.tags.length > 0 ? q.taxonomy.tags : ["track-thpt-qg"],
    format,
    questionType: q.questionType,
    difficulty: q.difficulty,
    grade: `GRADE_${q.taxonomy.grade}`,
    chapter: q.taxonomy.chapterTitle,
    topic: q.taxonomy.topicTitle,
    questionCategory: q.taxonomy.microSkill,
    imageUrl: q.mediaUrls[0],
    content: q.content,
    options: q.options,
    correctOptionId: q.correctOptionId,
    statements: q.statements,
    shortAnswerValue: q.shortAnswerValue || q.essayRubric,
    explanation: q.explanation,
    structuredExplanation,
  };
}

export function toAzotaExamDocument(
  exam: CanonicalExamRecord,
  questions: CanonicalQuestionRecord[],
): AzotaExamDocument {
  const gradeLevel = (exam.grade === 10 || exam.grade === 11 ? exam.grade : 12) as 10 | 11 | 12;
  const azotaQuestions: AzotaNormalizedQuestion[] = questions.map((q, idx) => {
    const partGroupId = q.format === "true_false" ? 2 : q.format === "short_answer" ? 3 : 1;
    return {
      id: q.id,
      azotaQuestionId: idx + 1,
      azotaDocumentId: 1,
      rawIndex: idx + 1,
      partGroupId,
      partGroupTitle:
        partGroupId === 1
          ? "Phần I. Trắc nghiệm 4 lựa chọn"
          : partGroupId === 2
            ? "Phần II. Trắc nghiệm Đúng/Sai"
            : "Phần III. Trả lời ngắn",
      rawAnswerType: partGroupId === 2 ? 9 : partGroupId === 3 ? 11 : 1,
      format: q.format,
      difficulty: q.difficulty,
      grade: `GRADE_${gradeLevel}`,
      subjectId: q.taxonomy.subjectId,
      chapter: q.taxonomy.chapterTitle,
      topic: q.taxonomy.topicTitle,
      questionCategory: q.taxonomy.microSkill,
      content: q.content,
      imageUrls: q.mediaUrls,
      options: q.options,
      correctOptionId: q.correctOptionId,
      statements: q.statements?.map((st) => ({
        id: st.id,
        key: st.id.toUpperCase() as "A" | "B" | "C" | "D",
        text: st.text,
        isTrue: st.isTrue,
        explanation: st.explanation,
      })),
      shortAnswerValue: q.shortAnswerValue,
      explanation: q.explanation,
    };
  });

  return {
    id: exam.id,
    azotaId: 0,
    hashId: exam.contentHash,
    title: exam.title,
    type: "exam",
    gradeLevel,
    subjectId: 40,
    subjectName: exam.subjectId,
    purposeId: null,
    purposeName: exam.purposeLabel,
    authorName: exam.authorName,
    authorTenantId: 0,
    totalShares: exam.attemptCount,
    durationMinutes: exam.durationMinutes,
    createdAt: exam.createdAt,
    updatedAt: exam.updatedAt,
    sourceOrigin: exam.originSource === "azota" ? "azota_market" : "teacher_private",
    questionCount: azotaQuestions.length,
    partCounts: {
      part1Mcq: exam.partSummary.mcq,
      part2TrueFalse: exam.partSummary.trueFalse,
      part3ShortAnswer: exam.partSummary.shortAnswer,
    },
    questions: azotaQuestions,
  };
}
