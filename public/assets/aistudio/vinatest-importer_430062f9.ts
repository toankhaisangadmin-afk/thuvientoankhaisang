/**
 * Bộ Công Cụ Quản Lý Kho Dữ Liệu Chuyên Sâu, Bóc Tách Đề Thi, Chẩn Đoán Vi Mô & RAG AI
 * Hợp nhất: com.nguyenkhuyenapp (NK-VinaTest) + dolthpt.vn (DOL THPT 2025-2026) -> toankhaisang.app
 */

import type {
  DifficultyLevel,
  MultipleChoiceQuestion,
  StructuredStepExplanation,
  VinaTestDataLibrary,
} from "./vinatest-types";

/**
 * 1. Hợp nhất thư viện JSON import vào kho dữ liệu hiện tại (Idempotent Merge)
 */
export function mergeVinaTestLibrary(
  current: VinaTestDataLibrary,
  incomingJson: Partial<VinaTestDataLibrary>,
): { merged: VinaTestDataLibrary; addedQuestions: number; addedDocs: number } {
  const existingQIds = new Set(current.questions.map((q) => q.id));
  const incomingQuestions = Array.isArray(incomingJson.questions) ? incomingJson.questions : [];
  const newQuestions = incomingQuestions.filter((q) => q && q.id && !existingQIds.has(q.id));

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
 * 2. Chuyển đổi cây AST Slate JSON (từ dữ liệu gốc dolthpt.vn) sang chuỗi Markdown + LaTeX ($...$)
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
  let pool = questions.filter((q) => q.subjectId === opts.subjectId);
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
  const stepInfo = q.structuredExplanation
    ? `
- Dữ kiện đề cho: ${q.structuredExplanation.givenInfo}
- Dạng toán & Hướng tư duy: ${q.structuredExplanation.conceptHint}
- Các bước giải chuẩn: ${q.structuredExplanation.stepByStep}
- Bẫy thường gặp: ${q.structuredExplanation.commonTrap || "Không có"}`
    : q.explanation;

  return `Bạn là Gia sư Toán Khai Sáng theo phương pháp Socratic (Gợi mở tư duy 3 nấc).
Dưới đây là dữ liệu chuẩn đã được kiểm định từ Kho dữ liệu học thuật của hệ thống:
- Khối lớp: ${q.grade || "GRADE_12"} | Chương: ${q.chapter || "Tổng hợp"} | Bài: ${q.topic || ""}
- Dạng toán vi mô (Micro-skill): ${q.questionCategory || "Trọng tâm"} | Độ khó: ${q.difficulty}
- Nội dung câu hỏi: ${q.content}
- Lời giải chuẩn 4 bước trong kho tri thức: ${stepInfo}
${studentAnswer ? `- Học sinh vừa chọn/điền đáp án: ${studentAnswer}` : ""}

YÊU CẦU PHẢN HỒI:
1. Giải thích theo đúng 3 nấc Socratic (Nấc 1: Giúp học sinh nhận ra từ khóa/giả thiết cốt lõi trong đề; Nấc 2: Đặt câu hỏi dẫn dắt kết nối tới công thức của dạng toán "${q.questionCategory || q.topic || "này"}"; Nấc 3: Chốt lại bước biến đổi quyết định và cảnh báo bẫy phòng thi).
2. Mọi công thức toán học viết bằng LaTeX inline $...$ rõ ràng, tuyệt đối không sai lệch với đáp án chuẩn.`;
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
 *    (Tái tạo & nâng cấp tính năng "Tải đề file Word" & "Tải đề file PDF" của com.nguyenkhuyenapp)
 * ============================================================================
 */

export function generateExamHtmlDocument(
  examTitle: string,
  questions: MultipleChoiceQuestion[],
  opts: { includeSolutions?: boolean; durationMinutes?: number; schoolName?: string } = {},
): string {
  const school = opts.schoolName || "HỆ THỐNG GIÁO DỤC TOÁN KHAI SÁNG (TOANKHAISANG.APP)";
  const dur = opts.durationMinutes || 90;
  const part1 = questions.filter((q) => (q.format || "mcq") === "mcq");
  const part2 = questions.filter((q) => q.format === "true_false");
  const part3 = questions.filter((q) => q.format === "short_answer");

  const esc = (s: string) =>
    (s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");

  let html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8"/>
<title>${esc(examTitle)}</title>
<style>
  body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.45; color: #000; margin: 20mm; }
  .header-table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; }
  .header-table td { vertical-align: top; text-align: center; }
  .section-title { font-weight: bold; font-size: 12.5pt; margin-top: 14pt; margin-bottom: 6pt; text-transform: uppercase; }
  .question-block { margin-bottom: 10pt; page-break-inside: avoid; }
  .options-grid { width: 100%; margin-top: 4pt; border-collapse: collapse; }
  .options-grid td { width: 50%; padding: 2pt 6pt; vertical-align: top; }
  .tf-table { width: 100%; border-collapse: collapse; margin-top: 4pt; }
  .tf-table th, .tf-table td { border: 1px solid #000; padding: 4pt 6pt; font-size: 11.5pt; }
  .solution-box { margin-top: 6pt; padding: 6pt 8pt; border-left: 3px solid #1d4ed8; background: #f8fafc; font-size: 11pt; }
</style>
</head>
<body>
<table class="header-table">
  <tr>
    <td style="width:45%">
      <strong>${esc(school)}</strong><br/>
      <span>ĐỀ CHÍNH THỨC / THAM KHẢO</span>
    </td>
    <td style="width:55%">
      <strong>${esc(examTitle.toUpperCase())}</strong><br/>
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
        <div><strong>Câu ${idx + 1}:</strong> ${esc(q.content)}</div>
        <table class="options-grid">
          <tr>
            <td><strong>A.</strong> ${esc(optsList[0]?.text || "")}</td>
            <td><strong>B.</strong> ${esc(optsList[1]?.text || "")}</td>
          </tr>
          <tr>
            <td><strong>C.</strong> ${esc(optsList[2]?.text || "")}</td>
            <td><strong>D.</strong> ${esc(optsList[3]?.text || "")}</td>
          </tr>
        </table>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">
          <strong>✓ Đáp án đúng: ${q.correctOptionId || "A"}</strong> · <em>[${esc(q.grade || "GRADE_12")} · ${esc(q.chapter || "")} · Dạng: ${esc(q.questionCategory || "")}]</em><br/>
          ${esc(q.explanation)}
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
        <div><strong>Câu ${idx + 1}:</strong> ${esc(q.content)}</div>
        <table class="tf-table">
          <thead><tr><th>Mệnh đề</th><th style="width:60px">Đúng</th><th style="width:60px">Sai</th></tr></thead>
          <tbody>
            ${(q.statements || [])
              .map(
                (st) =>
                  `<tr><td><strong>${st.id})</strong> ${esc(st.text)}</td><td style="text-align:center">${opts.includeSolutions && st.isTrue ? "X" : ""}</td><td style="text-align:center">${opts.includeSolutions && !st.isTrue ? "X" : ""}</td></tr>`,
              )
              .join("")}
          </tbody>
        </table>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">${esc(q.explanation)}</div>`;
      }
      html += `</div>`;
    });
  }

  if (part3.length > 0) {
    html += `<div class="section-title">PHẦN III. Câu trắc nghiệm trả lời ngắn (${part3.length} câu)</div>`;
    part3.forEach((q, idx) => {
      html += `<div class="question-block">
        <div><strong>Câu ${idx + 1}:</strong> ${esc(q.content)}</div>
        <div style="margin-top:4pt"><strong>Đáp số:</strong> ${opts.includeSolutions ? `<strong>${esc(q.shortAnswerValue || "")}</strong>` : "...................."}</div>`;
      if (opts.includeSolutions) {
        html += `<div class="solution-box">${esc(q.explanation)}</div>`;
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
  const html = generateExamHtmlDocument(examTitle, questions, { includeSolutions });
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

/** Mở cửa sổ bản in PDF chuẩn Bộ GD&ĐT (कèm lời giải hoặc đề trắng phát cho học sinh) */
export function openExamPrintablePdfWindow(
  examTitle: string,
  questions: MultipleChoiceQuestion[],
  includeSolutions = true,
) {
  if (typeof window === "undefined") return;
  const html = generateExamHtmlDocument(examTitle, questions, { includeSolutions });
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 300);
}

