/**
 * Bộ Công Cụ Quản Lý Kho Dữ Liệu Chuyên Sâu, Bóc Tách Đề Thi, Chẩn Đoán Vi Mô & RAG AI
 * Hệ sinh thái Giáo dục Toán Khai Sáng (toankhaisang.app)
 */

import katex from "katex";
import { cleanMathAndRscText, isUnresolvedRscPointer } from "./MathRenderer";
import type {
  DifficultyLevel,
  MultipleChoiceQuestion,
  StructuredStepExplanation,
  VinaTestDataLibrary,
} from "./vinatest-types";

export function isValidQuestionContent(q: MultipleChoiceQuestion): boolean {
  return Boolean(q.content && !isUnresolvedRscPointer(q.content));
}

export function formatCatalogSlugTitle(slug: string): string {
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
    .replace(/\bgdkt ?pl\b/gi, "GD KT&PL")
    .replace(/\bkt pl\b/gi, "GD KT&PL")
    .replace(/\btoan\b/gi, "Toán")
    .replace(/\bvat l[yi]\b/gi, "Vật Lý")
    .replace(/\bhoa hoc\b/gi, "Hóa Học")
    .replace(/\bsinh hoc\b/gi, "Sinh Học")
    .replace(/\btieng anh\b/gi, "Tiếng Anh")
    .replace(/\bngu van\b/gi, "Ngữ Văn")
    .replace(/\blich su\b/gi, "Lịch Sử")
    .replace(/\bdia l[yi]\b/gi, "Địa Lý")
    .replace(/\btin hoc\b/gi, "Tin Học")
    .replace(/\bcong nghe\b/gi, "Công Nghệ")
    .replace(/\bma de\b/gi, "Mã đề")
    .replace(/\blop (\d+)\b/gi, "Lớp $1")
    .replace(/\bnam hoc\b/gi, "Năm học");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * 1. Hợp nhất thư viện JSON import vào kho dữ liệu hiện tại (Idempotent Merge)
 */
export function mergeVinaTestLibrary(
  current: VinaTestDataLibrary,
  incomingJson: Partial<VinaTestDataLibrary>,
): { merged: VinaTestDataLibrary; addedQuestions: number; addedDocs: number } {
  const existingQIds = new Set(current.questions.map((q) => q.id));
  const incomingQuestions = Array.isArray(incomingJson.questions) ? incomingJson.questions : [];
  const newQuestions = incomingQuestions.filter(
    (q) => q && q.id && !existingQIds.has(q.id) && isValidQuestionContent(q),
  );

  const existingDocIds = new Set(current.documentRepository.map((d) => d.id));
  const incomingDocs = Array.isArray(incomingJson.documentRepository)
    ? incomingJson.documentRepository
    : [];
  const newDocs = incomingDocs.filter((d) => d && d.id && !existingDocIds.has(d.id));

  return {
    merged: {
      ...current,
      questions: [...newQuestions, ...current.questions],
      documentRepository: [...newDocs, ...current.documentRepository],
    },
    addedQuestions: newQuestions.length,
    addedDocs: newDocs.length,
  };
}

/**
 * 1B. Đồng bộ hóa kho thư viện đã lưu (localStorage/Cloud) với dữ liệu gốc chuẩn (Seed v6.2+)
 * - Loại bỏ câu hỏi lỗi RSC ($xx), bỏ bản sao trùng lặp và cập nhật phân loại môn học chính xác
 * - Giữ nguyên các câu hỏi do giáo viên/học sinh tự import hoặc phê duyệt từ Cloud
 */
export function reconcileLibraryWithSeed(
  savedLibrary: Partial<VinaTestDataLibrary> | null | undefined,
  seedLibrary: VinaTestDataLibrary,
): VinaTestDataLibrary {
  if (!savedLibrary) {
    return {
      ...seedLibrary,
      questions: seedLibrary.questions.filter((q) => isValidQuestionContent(q)),
    };
  }

  const seedQMap = new Map<string, MultipleChoiceQuestion>();
  for (const q of seedLibrary.questions) {
    if (isValidQuestionContent(q)) {
      seedQMap.set(q.id, q);
    }
  }

  // Giữ các câu hỏi hợp lệ do người dùng import / câu Cloud không nằm trong tập seed cũ (dol-* hoặc seed đã cập nhật)
  const customQuestions: MultipleChoiceQuestion[] = [];
  const seenIds = new Set<string>();
  const savedQuestions = Array.isArray(savedLibrary.questions) ? savedLibrary.questions : [];

  for (const q of savedQuestions) {
    if (!q || !q.id || !isValidQuestionContent(q)) continue;
    const normalizedId = q.id.replace(/^dol-/, "tks-");
    if (seedQMap.has(q.id) || seedQMap.has(normalizedId)) {
      // Seed question will come fresh from seedLibrary with cleaned fields & accurate subjectId
      continue;
    }
    if (q.id.startsWith("dol-")) {
      // Drop obsolete unresolved legacy seed records that were removed in newer seed versions
      continue;
    }
    if (!seenIds.has(q.id)) {
      seenIds.add(q.id);
      customQuestions.push(q);
    }
  }

  const reconciledQuestions: MultipleChoiceQuestion[] = [...customQuestions];
  for (const q of seedLibrary.questions) {
    if (!isValidQuestionContent(q)) continue;
    if (!seenIds.has(q.id)) {
      seenIds.add(q.id);
      reconciledQuestions.push(q);
    }
  }

  // Reconcile documentRepository: seed docs override stale seed entries, preserve custom docs
  const seedDocIds = new Set(seedLibrary.documentRepository.map((d) => d.id));
  const savedDocs = Array.isArray(savedLibrary.documentRepository)
    ? savedLibrary.documentRepository
    : [];
  const customDocs = savedDocs.filter((d) => d && d.id && !seedDocIds.has(d.id));
  const seenDocIds = new Set<string>();
  const reconciledDocs = [...seedLibrary.documentRepository, ...customDocs].filter((d) => {
    if (!d?.id || seenDocIds.has(d.id)) return false;
    seenDocIds.add(d.id);
    return true;
  });

  // Merge subjects & tracks preserving all newly added subjects (biology, history, dgnl, ...)
  const seedSubIds = new Set(seedLibrary.subjects.map((s) => s.id));
  const customSubjects = (Array.isArray(savedLibrary.subjects) ? savedLibrary.subjects : []).filter(
    (s) => s && s.id && !seedSubIds.has(s.id),
  );

  const seedTrackIds = new Set(seedLibrary.tracks.map((t) => t.id));
  const customTracks = (Array.isArray(savedLibrary.tracks) ? savedLibrary.tracks : []).filter(
    (t) => t && t.id && !seedTrackIds.has(t.id),
  );

  return {
    meta: seedLibrary.meta,
    defaultStudyGoal: savedLibrary.defaultStudyGoal || seedLibrary.defaultStudyGoal,
    starRules: seedLibrary.starRules,
    tracks: [...seedLibrary.tracks, ...customTracks],
    subjects: [...seedLibrary.subjects, ...customSubjects],
    questions: reconciledQuestions,
    documentRepository: reconciledDocs,
    classrooms:
      Array.isArray(savedLibrary.classrooms) && savedLibrary.classrooms.length > 0
        ? savedLibrary.classrooms
        : seedLibrary.classrooms,
  };
}

/**
 * 2. Chuyển đổi cây AST Slate JSON sang chuỗi Markdown + LaTeX ($...$)
 */
export function slateAstToLatexMarkdown(input: unknown): string {
  if (!input) return "";
  let nodes: unknown = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        nodes = JSON.parse(trimmed);
      } catch {
        return trimmed;
      }
    } else {
      return trimmed;
    }
  }
  const arr = Array.isArray(nodes) ? nodes : [nodes];

  function walk(node: unknown): string {
    if (!node || typeof node !== "object") return "";
    const rec = node as Record<string, unknown>;
    if (rec.type === "math_formula" && typeof rec.formula === "string") {
      const f = rec.formula.trim();
      return rec.displayMode ? `\n$$${f}$$\n` : `$${f}$`;
    }
    if (typeof rec.text === "string") {
      let t = rec.text;
      if (rec.bold && t.trim()) t = `**${t}**`;
      else if (rec.italic && t.trim()) t = `*${t}*`;
      return t;
    }
    const childrenText = Array.isArray(rec.children) ? rec.children.map(walk).join("") : "";
    if (rec.type === "p") return `${childrenText}\n`;
    if (rec.type === "li") return `• ${childrenText.trim()}\n`;
    if (rec.type === "ul" || rec.type === "ol") return `${childrenText}\n`;
    return childrenText;
  }

  return arr
    .map(walk)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 3. Bóc tách lời giải 4 bước trực quan (📃 Dữ kiện -> ❓ Hiểu câu hỏi -> 🔎 Cách làm -> ❌ Bẫy)
 */
export function parseStructured4StepExplanation(
  markdownText: string,
): StructuredStepExplanation | undefined {
  if (!markdownText) return undefined;
  const clean = markdownText.replace(/\*\*/g, "");
  const extractSection = (startMarker: string, endMarkers: string[]) => {
    const startIdx = clean.indexOf(startMarker);
    if (startIdx === -1) return "";
    const afterStart = clean.slice(startIdx + startMarker.length).replace(/^[:\s]+/, "");
    let minEnd = afterStart.length;
    for (const em of endMarkers) {
      const idx = afterStart.indexOf(em);
      if (idx !== -1 && idx < minEnd) minEnd = idx;
    }
    return afterStart.slice(0, minEnd).trim();
  };

  const givenInfo = extractSection("Thông tin đề bài cho", ["❓", "Hiểu câu hỏi", "🔎", "✅"]);
  const conceptHint = extractSection("Hiểu câu hỏi", ["🔎", "Hướng dẫn cách làm", "✅"]);
  const stepByStep = extractSection("Hướng dẫn cách làm", ["✅", "Đáp án:", "❌"]);
  const commonTrap = extractSection("Các đáp án khác", []);

  if (!givenInfo && !conceptHint && !stepByStep) return undefined;
  return {
    givenInfo: givenInfo || "Xem dữ kiện trong đề bài.",
    conceptHint: conceptHint || "Nhận diện dạng toán trọng tâm của chuyên đề.",
    stepByStep: stepByStep || clean,
    commonTrap: commonTrap || undefined,
  };
}

/**
 * 4. Phân tích văn bản đề thi Word / PDF thuần TypeScript
 */
export function parseRawExamTextToQuestions(
  rawText: string,
  defaults: { subjectId: string; topicId: string; trackIds: string[] },
): MultipleChoiceQuestion[] {
  const blocks = rawText
    .replace(/\r\n/g, "\n")
    .split(/(?=\n?\s*(?:Câu|Question)\s+\d+\s*[:.])/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const results: MultipleChoiceQuestion[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const headerRemoved = block.replace(/^(?:Câu|Question)\s+\d+\s*[:.]\s*/i, "").trim();

    const optAMatch = headerRemoved.match(/\n\s*[*]?A[.:)]\s*(.+)/);
    const optBMatch = headerRemoved.match(/\n\s*[*]?B[.:)]\s*(.+)/);
    const optCMatch = headerRemoved.match(/\n\s*[*]?C[.:)]\s*(.+)/);
    const optDMatch = headerRemoved.match(/\n\s*[*]?D[.:)]\s*(.+)/);

    if (!optAMatch || !optBMatch || !optCMatch || !optDMatch) continue;

    const firstOptIdx = headerRemoved.search(/\n\s*[*]?A[.:)]\s*/);
    const content = firstOptIdx > 0 ? headerRemoved.slice(0, firstOptIdx).trim() : headerRemoved;

    const ansMatch = headerRemoved.match(/(?:Đáp án|Answer)\s*[:=]\s*([ABCD])/i);
    let correctOptionId: "A" | "B" | "C" | "D" = "A";
    if (ansMatch) {
      correctOptionId = ansMatch[1].toUpperCase() as "A" | "B" | "C" | "D";
    } else if (/\n\s*\*B[.:)]/.test(headerRemoved)) {
      correctOptionId = "B";
    } else if (/\n\s*\*C[.:)]/.test(headerRemoved)) {
      correctOptionId = "C";
    } else if (/\n\s*\*D[.:)]/.test(headerRemoved)) {
      correctOptionId = "D";
    }

    const expMatch = headerRemoved.match(/(?:Giải thích|Lời giải|Hướng dẫn)\s*[:]\s*([\s\S]+)$/i);
    const explanation = expMatch
      ? expMatch[1].trim()
      : "Áp dụng định lý và công thức trọng tâm của chuyên đề để suy ra đáp án đúng.";

    const isCalc =
      /(?:tính|tìm giá trị|nghiệm của|bằng bao nhiêu|cực đại|tích phân|\\int|\d+\s*[+\-*/=]\s*\d+)/i.test(
        content,
      );

    results.push({
      id: `q-imp-${Date.now()}-${i + 1}`,
      subjectId: defaults.subjectId,
      topicId: defaults.topicId,
      trackIds: defaults.trackIds,
      format: "mcq",
      questionType: isCalc ? "calculation" : "theory",
      difficulty: isCalc ? "thong_hieu" : "nhan_biet",
      grade: "GRADE_12",
      chapter: "Chuyên đề tự chọn",
      topic: "Bài tập rèn luyện",
      questionCategory: isCalc ? "Bài toán tính toán & vận dụng" : "Nhận biết lý thuyết & công thức",
      content,
      options: [
        { id: "A", text: optAMatch[1].trim() },
        { id: "B", text: optBMatch[1].trim() },
        { id: "C", text: optCMatch[1].trim() },
        { id: "D", text: optDMatch[1].trim() },
      ],
      correctOptionId,
      explanation,
      structuredExplanation: parseStructured4StepExplanation(explanation),
    });
  }

  return results;
}

/**
 * ============================================================================
 * 5. ENGINE PHÂN TÍCH CHUYÊN SÂU & SINH ĐỀ CÁ NHÂN HÓA (NEXT-GEN CAPABILITIES)
 * ============================================================================
 */

export interface MicroSkillStat {
  questionCategory: string;
  chapter: string;
  topic: string;
  grade: string;
  difficulty: DifficultyLevel;
  totalQuestions: number;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
}

/**
 * Thống kê toàn bộ Ngân hàng câu hỏi theo Dạng toán vi mô (questionCategory), Chương, Khối lớp & Độ khó Bloom
 */
export function analyzeMicroSkillWarehouse(
  questions: MultipleChoiceQuestion[],
  subjectId?: string,
): MicroSkillStat[] {
  const filtered = subjectId ? questions.filter((q) => q.subjectId === subjectId) : questions;
  const map = new Map<string, MicroSkillStat>();

  for (const q of filtered) {
    const cat = (q.questionCategory || q.topic || "Chuyên đề tổng hợp").trim();
    const key = `${q.grade || "GRADE_12"}__${q.chapter || ""}__${cat}`;
    const existing = map.get(key) || {
      questionCategory: cat,
      chapter: q.chapter || "Chương tổng hợp",
      topic: q.topic || "Bài học trọng tâm",
      grade: q.grade || "GRADE_12",
      difficulty: q.difficulty || "nhan_biet",
      totalQuestions: 0,
      mcqCount: 0,
      trueFalseCount: 0,
      shortAnswerCount: 0,
    };
    existing.totalQuestions += 1;
    const fmt = q.format || "mcq";
    if (fmt === "true_false") existing.trueFalseCount += 1;
    else if (fmt === "short_answer") existing.shortAnswerCount += 1;
    else existing.mcqCount += 1;
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) => b.totalQuestions - a.totalQuestions);
}

/**
 * Tự động sinh Đề Thi / Đề Luyện Bù theo Ma trận 3 Phần tùy chỉnh (Dành cho Giáo viên & Adaptive Learning)
 */
export function buildCustomMatrixExam(
  questions: MultipleChoiceQuestion[],
  opts: {
    subjectId: string;
    grade?: string;
    chapterKeyword?: string;
    categoryKeyword?: string;
    part1McqCount: number;
    part2TrueFalseCount: number;
    part3ShortAnswerCount: number;
  },
): MultipleChoiceQuestion[] {
  let pool = questions.filter((q) => q.subjectId === opts.subjectId && isValidQuestionContent(q));
  if (pool.length === 0) {
    return [];
  }
  if (opts.grade) {
    const byGrade = pool.filter((q) => (q.grade || "GRADE_12") === opts.grade);
    if (byGrade.length > 0) pool = byGrade;
  }
  if (opts.chapterKeyword?.trim()) {
    const kw = opts.chapterKeyword.trim().toLowerCase();
    const byChap = pool.filter(
      (q) =>
        (q.chapter || "").toLowerCase().includes(kw) ||
        (q.topic || "").toLowerCase().includes(kw) ||
        (q.questionCategory || "").toLowerCase().includes(kw),
    );
    if (byChap.length > 0) pool = byChap;
  }
  if (opts.categoryKeyword?.trim()) {
    const kw = opts.categoryKeyword.trim().toLowerCase();
    const byCat = pool.filter((q) => (q.questionCategory || "").toLowerCase().includes(kw));
    if (byCat.length > 0) pool = byCat;
  }

  const mcqs = pool.filter((q) => (q.format || "mcq") === "mcq").slice(0, opts.part1McqCount);
  const tfs = pool.filter((q) => q.format === "true_false").slice(0, opts.part2TrueFalseCount);
  const sas = pool.filter((q) => q.format === "short_answer").slice(0, opts.part3ShortAnswerCount);

  return [...mcqs, ...tfs, ...sas];
}

/**
 * Xây dựng Prompt RAG (Retrieval-Augmented Generation) cho Gia sư AI Socratic trên toankhaisang.app
 * Nhúng sẵn siêu dữ liệu vi mô (Chương, Bài, Dạng toán, Lời giải 4 bước, Bẫy phòng thi) để AI hướng dẫn chính xác 100%
 */
export function buildSocraticRagTutorPrompt(
  q: MultipleChoiceQuestion,
  studentAnswer?: string,
): string {
  const cleanExp = cleanMathAndRscText(
    q.explanation,
    `Vận dụng kiến thức trọng tâm của bài "${q.topic || "chuyên đề"}" để giải quyết bài toán.`,
  );
  const stepInfo = q.structuredExplanation
    ? `
- Dữ kiện đề cho: ${cleanMathAndRscText(q.structuredExplanation.givenInfo)}
- Dạng toán & Hướng tư duy: ${cleanMathAndRscText(q.structuredExplanation.conceptHint)}
- Các bước giải chuẩn: ${cleanMathAndRscText(q.structuredExplanation.stepByStep)}
- Bẫy thường gặp: ${cleanMathAndRscText(q.structuredExplanation.commonTrap) || "Không có"}`
    : cleanExp;

  const optionsInfo =
    q.options && q.options.length > 0
      ? `\n- Các phương án: ${q.options.map((o) => `${o.id}. ${cleanMathAndRscText(o.text)}`).join(" | ")}`
      : "";

  const tfInfo =
    q.statements && q.statements.length > 0
      ? `\n- Các mệnh đề Đúng/Sai: ${q.statements.map((s) => `${s.id}) ${cleanMathAndRscText(s.text)} [${s.isTrue ? "ĐÚNG" : "SAI"}]`).join(" | ")}`
      : "";

  return `Bạn là Gia sư Toán Khai Sáng theo phương pháp Socratic (Gợi mở tư duy 3 nấc).
Dưới đây là dữ liệu chuẩn đã được kiểm định từ Kho dữ liệu học thuật của hệ thống:
- Khối lớp: ${q.grade || "GRADE_12"} | Chương: ${q.chapter || "Tổng hợp"} | Bài: ${q.topic || ""}
- Dạng toán vi mô (Micro-skill): ${q.questionCategory || "Trọng tâm"} | Độ khó: ${q.difficulty}
- Nội dung câu hỏi: ${cleanMathAndRscText(q.content)}${optionsInfo}${tfInfo}
- Đáp án chuẩn trong kho: ${q.correctOptionId || q.shortAnswerValue || (q.statements ? "Theo từng mệnh đề ở trên" : "Đang cập nhật")}
- Lời giải chuẩn 4 bước trong kho tri thức: ${stepInfo}
${studentAnswer ? `- Học sinh vừa chọn/điền đáp án: ${studentAnswer}` : "- Học sinh chưa chọn đáp án cuối, cần được gợi mở từng bước."}

YÊU CẦU PHẢN HỒI:
1. Giải thích theo đúng 3 nấc Socratic (Nấc 1: Giúp học sinh nhận ra từ khóa/giả thiết cốt lõi trong đề; Nấc 2: Đặt câu hỏi dẫn dắt kết nối tới công thức của dạng toán "${q.questionCategory || q.topic || "này"}"; Nấc 3: Gợi ý bước biến đổi quyết định và cảnh báo bẫy phòng thi). Ở lượt gợi ý đầu tiên, KHÔNG tiết lộ thẳng chữ cái đáp án cuối để học sinh tự suy luận.
2. Mọi công thức toán học viết bằng LaTeX inline $...$ hoặc $$...$$ rõ ràng, tuyệt đối không sai lệch với đáp án chuẩn.`;
}

/**
 * Prompt cho Gemini AI bóc tách đề thi Word/PDF bất kỳ kèm gắn nhãn Micro-Skill tự động
 */
export function buildGeminiExamExtractionPrompt(
  rawExamText: string,
  subjectId: string,
  topicId: string,
): string {
  return `Bạn là Chuyên gia Khảo thí & Phân tích Dữ liệu Học thuật của nền tảng Toán Khai Sáng (toankhaisang.app).
Hãy bóc tách văn bản đề thi dưới đây thành mảng JSON các câu hỏi chuẩn theo schema MultipleChoiceQuestion (hỗ trợ cả 3 phần: format="mcq", format="true_false" 4 mệnh đề a-b-c-d, format="short_answer"):
- Mọi công thức toán/lý/hóa bọc trong LaTeX inline $...$.
- Tự động gắn nhãn siêu dữ liệu chuyên sâu cho từng câu hỏi:
  + "grade": "GRADE_10" | "GRADE_11" | "GRADE_12"
  + "chapter": Tên chương SGK chuẩn
  + "topic": Tên bài học chuẩn
  + "questionCategory": Tên dạng toán vi mô cụ thể (ví dụ: "tìm cực trị hàm bậc ba", "khoảng cách hai đường thẳng chéo nhau")
  + "difficulty": "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao"
  + "structuredExplanation": { "givenInfo": "...", "conceptHint": "...", "stepByStep": "...", "commonTrap": "..." }
- Sử dụng subjectId="${subjectId}", topicId="${topicId}".

VĂN BẢN ĐỀ THI:
"""
${rawExamText}
"""`;
}

/**
 * ============================================================================
 * 6. BỘ XUẤT ĐỀ THI RA FILE WORD (.DOC CHỈNH SỬA ĐƯỢC) & BẢN IN PDF CHUẨN BỘ GD&ĐT
 *    (Chuẩn hóa cho Hệ sinh thái Giáo dục Toán Khai Sáng)
 * ============================================================================
 */

function renderMathHtmlForDocument(rawText: string, renderKatexHtml: boolean): string {
  const cleaned = cleanMathAndRscText(rawText, "");
  if (!cleaned) return "";

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");

  if (!renderKatexHtml) {
    return escapeHtml(cleaned);
  }

  const regex = /(\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\n])+?\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let out = "";

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(cleaned.slice(lastIndex, match.index));
    }
    const token = match[0];
    const isDisplay = token.startsWith("$$") && token.endsWith("$$");
    const expr = isDisplay ? token.slice(2, -2).trim() : token.slice(1, -1).trim();
    out += katex.renderToString(expr, {
      displayMode: isDisplay,
      throwOnError: false,
      strict: false,
    });
    lastIndex = match.index + token.length;
  }

  if (lastIndex < cleaned.length) {
    out += escapeHtml(cleaned.slice(lastIndex));
  }

  return out;
}

export function generateExamHtmlDocument(
  examTitle: string,
  questions: MultipleChoiceQuestion[],
  opts: {
    includeSolutions?: boolean;
    durationMinutes?: number;
    schoolName?: string;
    renderKatexForPrint?: boolean;
  } = {},
): string {
  const school = opts.schoolName || "HỆ THỐNG GIÁO DỤC TOÁN KHAI SÁNG (TOANKHAISANG.APP)";
  const dur = opts.durationMinutes || 90;
  const usable = questions.filter((q) => isValidQuestionContent(q));
  const list = usable.length > 0 ? usable : questions;

  const part1 = list.filter((q) => (q.format || "mcq") === "mcq");
  const part2 = list.filter((q) => q.format === "true_false");
  const part3 = list.filter((q) => q.format === "short_answer");
  const useKatex = Boolean(opts.renderKatexForPrint);

  const fmt = (s?: string) => renderMathHtmlForDocument(s || "", useKatex);

  const formatExplanationBlock = (q: MultipleChoiceQuestion) => {
    if (q.structuredExplanation) {
      return `
        <div><strong>1. Dữ kiện đề cho:</strong> ${fmt(q.structuredExplanation.givenInfo)}</div>
        <div><strong>2. Nhận diện dạng toán:</strong> ${fmt(q.structuredExplanation.conceptHint)}</div>
        <div><strong>3. Hướng dẫn từng bước:</strong> ${fmt(q.structuredExplanation.stepByStep)}</div>
        ${
          q.structuredExplanation.commonTrap
            ? `<div><strong>4. Bẫy phòng thi:</strong> ${fmt(q.structuredExplanation.commonTrap)}</div>`
            : ""
        }`;
    }
    const cleanExp = cleanMathAndRscText(
      q.explanation,
      `Áp dụng kiến thức chuyên đề ${q.topic || q.chapter || "trọng tâm"} để suy ra kết quả.`,
    );
    return fmt(cleanExp);
  };

  let html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8"/>
<title>${fmt(examTitle)}</title>
${
  useKatex
    ? `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />`
    : ""
}
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.5; color: #000; margin: 18mm; }
  .header-table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; }
  .header-table td { vertical-align: top; text-align: center; }
  .section-title { font-weight: bold; font-size: 12.5pt; margin-top: 14pt; margin-bottom: 6pt; text-transform: uppercase; }
  .question-block { margin-bottom: 11pt; page-break-inside: avoid; }
  .options-grid { width: 100%; margin-top: 4pt; border-collapse: collapse; }
  .options-grid td { width: 50%; padding: 2pt 6pt; vertical-align: top; }
  .tf-table { width: 100%; border-collapse: collapse; margin-top: 4pt; }
  .tf-table th, .tf-table td { border: 1px solid #000; padding: 4pt 6pt; font-size: 11.5pt; }
  .solution-box { margin-top: 6pt; padding: 6pt 8pt; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 11pt; }
</style>
</head>
<body>
<table class="header-table">
  <tr>
    <td style="width:45%">
      <strong>${fmt(school)}</strong><br/>
      <span>ĐỀ THI CHUẨN CẤU TRÚC BGD 2025–2026</span>
    </td>
    <td style="width:55%">
      <strong>${fmt(examTitle.toUpperCase())}</strong><br/>
      <em>Thời gian làm bài: ${dur} phút (không kể thời gian phát đề)</em>
    </td>
  </tr>
</table>
<hr/>`;

  if (part1.length > 0) {
    html += `<div class="section-title">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${part1.length} câu)</div>
    <p><em>Thí sinh trả lời từ câu 1 đến câu ${part1.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.</em></p>`;
    part1.forEach((q, idx) => {
      const optsList = q.options || [];
      html += `<div class="question-block">
        <div><strong>Câu ${idx + 1}:</strong> ${fmt(q.content)}</div>
        <table class="options-grid">
          <tr>
            <td><strong>A.</strong> ${fmt(optsList[0]?.text || "")}</td>
            <td><strong>B.</strong> ${fmt(optsList[1]?.text || "")}</td>
          </tr>
          <tr>
            <td><strong>C.</strong> ${fmt(optsList[2]?.text || "")}</td>
            <td><strong>D.</strong> ${fmt(optsList[3]?.text || "")}</td>
          </tr>
        </table>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">
          <strong>Đáp án đúng: ${q.correctOptionId || "A"}</strong> · <em>[${fmt(q.grade || "GRADE_12")} · ${fmt(q.chapter || "")} · Dạng: ${fmt(q.questionCategory || "")}]</em><br/>
          ${formatExplanationBlock(q)}
        </div>`;
      }
      html += `</div>`;
    });
  }

  if (part2.length > 0) {
    html += `<div class="section-title">PHẦN II. Câu trắc nghiệm đúng sai (${part2.length} câu)</div>
    <p><em>Thí sinh trả lời từ câu 1 đến câu ${part2.length}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.</em></p>`;
    part2.forEach((q, idx) => {
      html += `<div class="question-block">
        <div><strong>Câu ${idx + 1}:</strong> ${fmt(q.content)}</div>
        <table class="tf-table">
          <thead><tr><th>Mệnh đề</th><th style="width:60px">Đúng</th><th style="width:60px">Sai</th></tr></thead>
          <tbody>
            ${(q.statements || [])
              .map(
                (st) =>
                  `<tr><td><strong>${st.id})</strong> ${fmt(st.text)}</td><td style="text-align:center">${opts.includeSolutions && st.isTrue ? "X" : ""}</td><td style="text-align:center">${opts.includeSolutions && !st.isTrue ? "X" : ""}</td></tr>`,
              )
              .join("")}
          </tbody>
        </table>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">${formatExplanationBlock(q)}</div>`;
      }
      html += `</div>`;
    });
  }

  if (part3.length > 0) {
    html += `<div class="section-title">PHẦN III. Câu trắc nghiệm trả lời ngắn (${part3.length} câu)</div>`;
    part3.forEach((q, idx) => {
      html += `<div class="question-block">
        <div><strong>Câu ${idx + 1}:</strong> ${fmt(q.content)}</div>
        <div style="margin-top:4pt"><strong>Đáp số:</strong> ${opts.includeSolutions ? `<strong>${fmt(q.shortAnswerValue || "")}</strong>` : "...................."}</div>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">${formatExplanationBlock(q)}</div>`;
      }
      html += `</div>`;
    });
  }

  html += `<p style="text-align:center;margin-top:20pt"><strong>--- HẾT ---</strong></p></body></html>`;
  return html;
}

/** Tải trực tiếp đề thi về máy dưới dạng file Microsoft Word (.doc) chỉnh sửa được */
export function downloadExamAsWordFile(
  examTitle: string,
  questions: MultipleChoiceQuestion[],
  includeSolutions = true,
) {
  if (typeof window === "undefined") return;
  const html = generateExamHtmlDocument(examTitle, questions, {
    includeSolutions,
    renderKatexForPrint: false,
  });
  const blob = new Blob(["\ufeff", html], {
    type: "application/msword;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const slug = examTitle
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u1EF9]+/gi, "-")
    .replace(/^-+|-+$/g, "");
  a.href = url;
  a.download = `${slug || "de-thi-toan-khai-sang"}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Mở bản in PDF chuẩn Bộ GD&ĐT thông qua hidden iframe trong DOM (hoạt động ổn định trong AI Studio iframe mà không cần window.open)
 */
export function openExamPrintablePdfWindow(
  examTitle: string,
  questions: MultipleChoiceQuestion[],
  includeSolutions = true,
) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const html = generateExamHtmlDocument(examTitle, questions, {
    includeSolutions,
    renderKatexForPrint: true,
  });

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 450);
}
