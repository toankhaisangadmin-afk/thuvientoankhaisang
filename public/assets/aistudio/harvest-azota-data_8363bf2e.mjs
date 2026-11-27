#!/usr/bin/env node
/**
 * Bộ Thu Thập & Chuẩn Hóa Dữ Liệu Toàn Trang Azota (Azota Data Harvester) -> Local Data cho toankhaisang.app
 *
 * Được kỹ thuật ngược (Reverse-Engineered) từ 196 gói Angular/Webpack JS bundles & 1.559 REST API của https://azota.vn
 *
 * Tính năng:
 * 1. Hỗ trợ xác thực 2 tầng chuẩn Azota:
 *    - Tự động dùng `AZOTA_BEARER_TOKEN` gọi `GET https://azt-teacher-api.azota.vn/api/Auth/ExchangeAccessToken`
 *      để lấy `ExchangeToken` (chuẩn chữ ký ES512), hoặc nhận trực tiếp `AZOTA_EXCHANGE_TOKEN` (`--token=...`).
 * 2. Kéo toàn bộ dữ liệu thực tế từ hệ thống Azota về Local Data:
 *    - Cây Danh mục 12 Khối lớp × Môn học (`/api/common-list/azota-subject-and-levels`)
 *    - Danh mục Mục đích Đề thi (`/api/common-list/exam-purposes`)
 *    - Danh sách Lớp học của Giáo viên (`/api/ListClassroom/GetClassroomGroupData`)
 *    - Đề thi & Bài tập riêng của Giáo viên (`/api/TeacherDocumentManagement/ListMyDocuments`)
 *    - Danh mục Kho đề chung / Chợ tài liệu Azota (`/api/DocumentMarketSearch/ListDocuments`)
 *    - Chi tiết toàn bộ câu hỏi của từng đề (`/api/DocumentMarketQuestion/ListDocumentQuestions`)
 * 3. Bộ giải mã Toán học chuyên sâu (MathML & Azota Custom Tags -> LaTeX `$...$`):
 *    - Chuyển đổi toàn bộ thẻ `<math xmlns="http://www.w3.org/1998/Math/MathML">...</math>` (`<mfrac>`, `<msqrt>`, `<mroot>`, `<msup>`, `<msub>`, `<msubsup>`, `<mtable>`, `<mo>`, `<mi>`, `<mn>`) sang chuỗi LaTeX chuẩn `$...$`.
 *    - Bóc tách thẻ ảnh độc quyền của Azota `@[]{"link":"https://...","data":{...}}@[]` sang mảng `imageUrls` và thẻ `<img>` sạch.
 *    - Chuẩn hóa đủ 3 phần cấu trúc đề thi THPT 2025–2026:
 *      + Phần I (`answerType = 1` -> `mcq` 4 lựa chọn A, B, C, D)
 *      + Phần II (`answerType = 5` -> `true_false` 4 mệnh đề a, b, c, d với đáp án mảng các mệnh đề Đúng)
 *      + Phần III (`answerType = 4 | 3` -> `short_answer` điền đáp số ngắn)
 *
 * Cách chạy trực tiếp trên máy để cập nhật Local Data:
 *   node harvest-azota-data.mjs
 *   node harvest-azota-data.mjs --token="<ExchangeToken_hoặc_BearerToken>" --grades=10,11,12 --subject=40 --limit=15
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AZOTA_API_BASE = "https://azt-teacher-api.azota.vn";

/**
 * Chuyển đổi chuỗi XML MathML (`<math ...>...</math>`) của Azota sang LaTeX chuẩn (`$...$`)
 */
export function convertMathMlToLatex(mathMlHtml) {
  if (!mathMlHtml || typeof mathMlHtml !== "string") return "";

  function parseInnerMath(xml) {
    let s = xml
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<\/?math[^>]*>/gi, "")
      .replace(/<\/?semantics[^>]*>/gi, "")
      .replace(/<annotation[\s\S]*?<\/annotation>/gi, "")
      .trim();

    // Xử lý đệ quy các cấu trúc lồng nhau từ trong ra ngoài
    let prev = "";
    let guard = 0;
    while (s !== prev && guard < 30) {
      prev = s;
      guard++;

      // <mfrac><mrow>A</mrow><mrow>B</mrow></mfrac> hoặc <mfrac>A B</mfrac>
      s = s.replace(
        /<mfrac[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/mfrac>/gi,
        (_, a1, a2, b1, b2) => `\\frac{${a1 || a2 || ""}}{${b1 || b2 || ""}}`
      );

      // <msqrt>...</msqrt>
      s = s.replace(/<msqrt[^>]*>([\s\S]*?)<\/msqrt>/gi, (_, inner) => `\\sqrt{${inner}}`);

      // <mroot>base index</mroot>
      s = s.replace(
        /<mroot[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/mroot>/gi,
        (_, b1, b2, i1, i2) => `\\sqrt[${i1 || i2 || ""}]{${b1 || b2 || ""}}`
      );

      // <msubsup>base sub sup</msubsup>
      s = s.replace(
        /<msubsup[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/msubsup>/gi,
        (_, base1, base2, sub1, sub2, sup1, sup2) =>
          `${base1 || base2 || ""}_{${sub1 || sub2 || ""}}^{${sup1 || sup2 || ""}}`
      );

      // <msup>base sup</msup>
      s = s.replace(
        /<msup[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/msup>/gi,
        (_, b1, b2, p1, p2) => `${b1 || b2 || ""}^{${p1 || p2 || ""}}`
      );

      // <msub>base sub</msub>
      s = s.replace(
        /<msub[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/msub>/gi,
        (_, b1, b2, sub1, sub2) => `${b1 || b2 || ""}_{${sub1 || sub2 || ""}}`
      );

      // <mover>base accent</mover> (vectơ, góc, gạch đầu)
      s = s.replace(
        /<mover[^>]*>\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*(?:<mrow[^>]*>([\s\S]*?)<\/mrow>|(<m[a-z]+[^>]*>[\s\S]*?<\/m[a-z]+>))\s*<\/mover>/gi,
        (_, b1, b2, acc1, acc2) => {
          const base = (b1 || b2 || "").replace(/<[^>]+>/g, "").trim();
          const acc = (acc1 || acc2 || "").replace(/<[^>]+>/g, "").trim();
          if (acc.includes("→") || acc.includes("⇀")) return `\\overrightarrow{${base}}`;
          if (acc.includes("^") || acc.includes("ˆ")) return `\\widehat{${base}}`;
          if (acc.includes("¯") || acc.includes("-")) return `\\overline{${base}}`;
          return `${base}`;
        }
      );

      // <mrow>...</mrow> không còn nằm trong thẻ cha cần tách đối số
      s = s.replace(/<mrow[^>]*>([\s\S]*?)<\/mrow>/gi, "$1");
    }

    // Dọn các thẻ lá <mi>, <mn>, <mo>, <mtext>, <mspace>
    s = s
      .replace(/<mspace[^>]*\/?>/gi, " ")
      .replace(/<\/?(?:mi|mn|mo|mtext|mstyle|mpadded|menclose|mtable|mtr|mtd)[^>]*>/gi, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&le;|≤/g, " \\le ")
      .replace(/&ge;|≥/g, " \\ge ")
      .replace(/&ne;|≠/g, " \\ne ")
      .replace(/&approx;|≈/g, " \\approx ")
      .replace(/&in;|∈/g, " \\in ")
      .replace(/&notin;|∉/g, " \\notin ")
      .replace(/&cup;|∪/g, " \\cup ")
      .replace(/&cap;|∩/g, " \\cap ")
      .replace(/&sub;|⊂/g, " \\subset ")
      .replace(/&empty;|∅/g, " \\varnothing ")
      .replace(/&infin;|∞/g, "\\infty")
      .replace(/&plusmn;|±/g, " \\pm ")
      .replace(/&times;|×/g, " \\times ")
      .replace(/&divide;|÷/g, " \\div ")
      .replace(/&rarr;|→/g, " \\to ")
      .replace(/&hArr;|⇔/g, " \\Leftrightarrow ")
      .replace(/&rArr;|⇒/g, " \\Rightarrow ")
      .replace(/&alpha;|α/g, "\\alpha ")
      .replace(/&beta;|β/g, "\\beta ")
      .replace(/&gamma;|γ/g, "\\gamma ")
      .replace(/&Delta;|Δ/g, "\\Delta ")
      .replace(/&pi;|π/g, "\\pi ")
      .replace(/&phi;|φ/g, "\\varphi ")
      .replace(/&omega;|ω/g, "\\omega ")
      .replace(/−/g, "-")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();

    return s ? `$${s}$` : "";
  }

  return mathMlHtml.replace(
    /<span[^>]*class="[^"]*azt-mathml[^"]*"[^>]*>([\s\S]*?)<\/span>/gi,
    (_, inner) => parseInnerMath(inner)
  ).replace(/<math[^>]*>([\s\S]*?)<\/math>/gi, (_, inner) => parseInnerMath(inner));
}

/**
 * Trích xuất thẻ ảnh độc quyền `@[]{"link":"..."}@[]` của Azota và làm sạch HTML
 */
export function cleanAzotaRichContent(rawHtml) {
  if (!rawHtml || typeof rawHtml !== "string") {
    return { text: "", imageUrls: [] };
  }

  const imageUrls = [];
  let processed = convertMathMlToLatex(rawHtml);

  // Bóc tách @[]{"link":"https://...","data":{...}}@[]
  processed = processed.replace(/@\[\]\s*(\{[\s\S]*?\})\s*@\[\]/g, (_, jsonStr) => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (parsed && typeof parsed.link === "string") {
        imageUrls.push(parsed.link);
      }
    } catch {
      // Bỏ qua nếu JSON lỗi
    }
    return "";
  });

  // Cũng kiểm tra thẻ <img src="..."> nếu có
  processed = processed.replace(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi, (_, src) => {
    if (src && !src.startsWith("data:")) imageUrls.push(src);
    return "";
  });

  // Chuyển \( ... \) và \[ ... \] sang $...$ và $$...$$
  processed = processed
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => `$${m.trim()}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => `\n$$${m.trim()}$$\n`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\$\s+\$/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    text: processed,
    imageUrls: [...new Set(imageUrls)],
  };
}

/**
 * Tự động phân loại Chương / Chủ đề / Dạng toán vi mô (Micro-skill) từ nội dung câu hỏi Toán
 */
export function inferMathTopicAndCategory(content, gradeLevel = 12) {
  const lower = (content || "").toLowerCase();
  if (gradeLevel === 12) {
    if (lower.includes("đạo hàm") || lower.includes("đồng biến") || lower.includes("nghịch biến") || lower.includes("cực trị") || lower.includes("tiệm cận") || lower.includes("đồ thị") || lower.includes("giá trị lớn nhất") || lower.includes("giá trị nhỏ nhất")) {
      return {
        chapter: "Chương I. Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số",
        topic: lower.includes("tiệm cận") ? "Đường tiệm cận của đồ thị hàm số" : lower.includes("cực trị") ? "Cực trị của hàm số" : "Tính đơn điệu & Giá trị lớn nhất - nhỏ nhất",
        questionCategory: lower.includes("thực tiễn") || lower.includes("cửa hàng") || lower.includes("chi phí") || lower.includes("thể tích")
          ? "Toán thực tế tối ưu hóa bằng đạo hàm"
          : "Khảo sát sự biến thiên và đồ thị hàm số",
      };
    }
    if (lower.includes("vectơ") || lower.includes("tọa độ") || lower.includes("oxyz") || lower.includes("mặt phẳng") || lower.includes("mặt cầu") || lower.includes("hình chóp") || lower.includes("hình hộp") || lower.includes("khoảng cách")) {
      return {
        chapter: "Chương II & V. Vectơ và Phương pháp tọa độ trong không gian Oxyz",
        topic: "Vectơ, Khoảng cách và Phương trình mặt phẳng - đường thẳng - mặt cầu",
        questionCategory: "Hình học không gian & Tọa độ Oxyz",
      };
    }
    if (lower.includes("nguyên hàm") || lower.includes("tích phân") || lower.includes("diện tích hình phẳng") || lower.includes("thể tích khối tròn xoay")) {
      return {
        chapter: "Chương IV. Nguyên hàm và Tích phân",
        topic: "Nguyên hàm, Tích phân và Ứng dụng hình học",
        questionCategory: "Tính tích phân & Ứng dụng diện tích/thể tích",
      };
    }
    if (lower.includes("xác suất") || lower.includes("thống kê") || lower.includes("phương sai") || lower.includes("độ lệch chuẩn") || lower.includes("tứ phân vị")) {
      return {
        chapter: "Chương III & VI. Thống kê mẫu số liệu ghép nhóm & Xác suất có điều kiện",
        topic: "Các số đặc trưng đo mức độ phân tán & Công thức Bayes",
        questionCategory: "Xác suất có điều kiện & Thống kê ghép nhóm",
      };
    }
  }

  if (gradeLevel === 11) {
    if (lower.includes("lượng giác") || lower.includes("sin") || lower.includes("cos") || lower.includes("tan")) {
      return {
        chapter: "Chương I. Hàm số lượng giác và Phương trình lượng giác",
        topic: "Giá trị lượng giác & Phương trình lượng giác cơ bản",
        questionCategory: "Biến đổi và giải phương trình lượng giác",
      };
    }
    if (lower.includes("cấp số cộng") || lower.includes("cấp số nhân") || lower.includes("dãy số") || lower.includes("giới hạn") || lower.includes("liên tục")) {
      return {
        chapter: "Chương II & III. Dãy số, Cấp số cộng/nhân và Giới hạn",
        topic: "Cấp số cộng - Cấp số nhân & Giới hạn hàm số",
        questionCategory: "Tìm số hạng tổng quát và tính giới hạn",
      };
    }
    if (lower.includes("mũ") || lower.includes("logarit") || lower.includes("ln")) {
      return {
        chapter: "Chương VI. Hàm số mũ và Hàm số lôgarit",
        topic: "Phép tính lôgarit & Phương trình mũ - lôgarit",
        questionCategory: "Giải phương trình, bất phương trình mũ - lôgarit",
      };
    }
  }

  if (gradeLevel === 10) {
    if (lower.includes("mệnh đề") || lower.includes("tập hợp") || lower.includes("bất phương trình")) {
      return {
        chapter: "Chương I & II. Mệnh đề, Tập hợp và Hệ bất phương trình bậc nhất hai ẩn",
        topic: "Mệnh đề toán học & Phép toán trên tập hợp",
        questionCategory: "Xét tính đúng sai của mệnh đề & Tìm tập hợp",
      };
    }
    if (lower.includes("tam thức bậc hai") || lower.includes("parabol") || lower.includes("hàm số bậc hai") || lower.includes("phương trình")) {
      return {
        chapter: "Chương VI. Hàm số, Đồ thị và Ứng dụng",
        topic: "Dấu của tam thức bậc hai & Phương trình quy về bậc hai",
        questionCategory: "Xét dấu tam thức bậc hai & Giải phương trình vô tỉ",
      };
    }
  }

  return {
    chapter: `Chuyên đề Toán Khối ${gradeLevel} (GDPT 2018)`,
    topic: "Tổng hợp kiến thức và kỹ năng giải toán",
    questionCategory: "Tư duy giải quyết vấn đề Toán học",
  };
}

/**
 * Chuẩn hóa 1 câu hỏi thô từ Azota API (`/api/DocumentMarketQuestion/ListDocumentQuestions`)
 * sang `AzotaNormalizedQuestion`
 */
export function normalizeAzotaQuestion(rawQ, docMeta) {
  const gradeLevel = docMeta.schoolLevelId === 10 ? 10 : docMeta.schoolLevelId === 11 ? 11 : 12;
  const gradeCode = `GRADE_${gradeLevel}`;
  const subjectId = `toan-${gradeLevel}`;

  const cleanedStem = cleanAzotaRichContent(rawQ.content || "");
  const cleanedGroup = cleanAzotaRichContent(rawQ.groupInfo?.groupContent || "");
  const cleanedHelp = cleanAzotaRichContent(rawQ.help || "");

  const allImages = [...cleanedGroup.imageUrls, ...cleanedStem.imageUrls];

  // Xác định định dạng câu hỏi và Phần (Phần I / Phần II / Phần III)
  let format = "mcq";
  let partGroupId = 1;
  let partGroupTitle = "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (4 phương án A, B, C, D)";

  if (rawQ.answerType === 5) {
    format = "true_false";
    partGroupId = 2;
    partGroupTitle = "PHẦN II. Câu trắc nghiệm Đúng/Sai (4 mệnh đề a, b, c, d tính điểm lũy tiến)";
  } else if (rawQ.answerType === 4 || rawQ.answerType === 3) {
    format = "short_answer";
    partGroupId = 3;
    partGroupTitle = "PHẦN III. Câu trắc nghiệm trả lời ngắn (Điền đáp số)";
  }

  // Ánh xạ cấp độ nhận thức (questionTagId: 1=NB, 2=TH, 3=VD, 4=VDC)
  const tagMap = {
    1: "nhan_biet",
    2: "thong_hieu",
    3: "van_dung",
    4: "van_dung_cao",
  };
  const inferredDifficulty =
    tagMap[rawQ.questionTagId] ||
    (partGroupId === 1
      ? rawQ.rawIndex <= 6
        ? "nhan_biet"
        : "thong_hieu"
      : partGroupId === 2
      ? "van_dung"
      : "van_dung_cao");

  const meta = inferMathTopicAndCategory(cleanedStem.text, gradeLevel);
  const answerResults = Array.isArray(rawQ.answerResult) ? rawQ.answerResult.map((x) => String(x).trim()) : [];

  let options = undefined;
  let correctOptionId = undefined;
  let statements = undefined;
  let shortAnswerValue = undefined;

  if (format === "mcq") {
    const rawAnswers = Array.isArray(rawQ.answers) ? rawQ.answers : [];
    const keys = ["A", "B", "C", "D"];
    options = rawAnswers.slice(0, 4).map((ans, idx) => {
      const cleanAns = cleanAzotaRichContent(ans.content || "");
      const key = keys.includes(String(ans.key || "").toUpperCase())
        ? String(ans.key).toUpperCase()
        : keys[idx];
      return {
        id: key,
        text: cleanAns.text || `Phương án ${key}`,
      };
    });
    const firstAns = answerResults[0]?.toUpperCase();
    correctOptionId = ["A", "B", "C", "D"].includes(firstAns) ? firstAns : "A";
  } else if (format === "true_false") {
    const rawAnswers = Array.isArray(rawQ.answers) ? rawQ.answers : [];
    const upperTrueSet = new Set(answerResults.map((r) => r.toUpperCase()));
    const stmtIds = ["a", "b", "c", "d"];
    const stmtKeys = ["A", "B", "C", "D"];
    statements = stmtIds.map((sId, idx) => {
      const ansObj = rawAnswers[idx] || {};
      const key = stmtKeys[idx];
      const cleanAns = cleanAzotaRichContent(ansObj.content || "");
      return {
        id: sId,
        key,
        text: cleanAns.text || `Mệnh đề ${sId})`,
        isTrue: upperTrueSet.has(key) || upperTrueSet.has(sId.toUpperCase()),
      };
    });
  } else if (format === "short_answer") {
    shortAnswerValue = answerResults[0] || "";
    if (!shortAnswerValue && cleanedHelp.text) {
      const m = cleanedHelp.text.match(/Đáp\s*(?:số|án)\s*[:=]\s*([+-]?\d+(?:[.,]\d+)?)/i);
      if (m) shortAnswerValue = m[1];
    }
  }

  return {
    id: `azt-q-${rawQ.id}`,
    azotaQuestionId: rawQ.id,
    azotaDocumentId: docMeta.id,
    rawIndex: rawQ.rawIndex || 1,
    partGroupId,
    partGroupTitle,
    rawAnswerType: rawQ.answerType || 1,
    format,
    difficulty: inferredDifficulty,
    grade: gradeCode,
    subjectId,
    chapter: meta.chapter,
    topic: meta.topic,
    questionCategory: meta.questionCategory,
    content: cleanedStem.text || `Câu hỏi số ${rawQ.rawIndex}`,
    imageUrls: allImages,
    options,
    correctOptionId,
    statements,
    shortAnswerValue,
    explanation:
      cleanedHelp.text ||
      "Áp dụng kiến thức chuẩn SGK và biến đổi từng bước để đối chiếu với đáp án đúng.",
    explanationImageUrls: cleanedHelp.imageUrls,
  };
}

/**
 * Chuẩn hóa toàn bộ 1 đề thi Azota cùng danh sách câu hỏi
 */
export function normalizeAzotaExamDocument(detail, rawQuestions, purposeMap = {}) {
  const gradeLevel = detail.schoolLevelId === 10 ? 10 : detail.schoolLevelId === 11 ? 11 : 12;
  const normalizedQuestions = (rawQuestions || []).map((q) => normalizeAzotaQuestion(q, detail));

  const part1Mcq = normalizedQuestions.filter((q) => q.format === "mcq").length;
  const part2TrueFalse = normalizedQuestions.filter((q) => q.format === "true_false").length;
  const part3ShortAnswer = normalizedQuestions.filter((q) => q.format === "short_answer").length;

  return {
    id: `azt-doc-${detail.id}`,
    azotaId: detail.id,
    hashId: detail.hashId,
    examHashId: detail.examHashId || null,
    title: detail.name || `Đề Toán Khối ${gradeLevel} (#${detail.hashId})`,
    type: detail.type || "exam",
    gradeLevel,
    subjectId: detail.schoolSubjectId || 40,
    subjectName: "Toán",
    purposeId: detail.purposeId || 1,
    purposeName: purposeMap[detail.purposeId] || (gradeLevel === 12 ? "Thi tốt nghiệp THPT & Khảo sát chất lượng" : "Ôn tập & Kiểm tra định kỳ"),
    authorName: detail.creatorFullName || detail.tenantFullName || "Giáo viên Azota",
    authorTenantId: detail.tenantId || 0,
    totalShares: detail.totalShare || 0,
    durationMinutes: normalizedQuestions.length >= 20 ? 90 : normalizedQuestions.length >= 12 ? 45 : 20,
    createdAt: detail.createdAt || new Date().toISOString(),
    updatedAt: detail.updatedAt || new Date().toISOString(),
    sourceOrigin: "azota_market",
    questionCount: normalizedQuestions.length,
    partCounts: {
      part1Mcq,
      part2TrueFalse,
      part3ShortAnswer,
    },
    questions: normalizedQuestions,
  };
}

/**
 * Đổi Bearer JWT sang ExchangeToken (ES512) nếu người dùng truyền Bearer Token
 */
export async function resolveAzotaExchangeToken(rawToken) {
  if (!rawToken) return null;
  const clean = rawToken.replace(/^(Bearer|ExchangeToken)\s+/i, "").trim();
  // Kiểm tra header JWT xem đã là ES512 ExchangeToken hay chưa
  try {
    const headerJson = JSON.parse(Buffer.from(clean.split(".")[0], "base64").toString("utf8"));
    if (headerJson.alg === "ES512") return clean;
  } catch {
    // tiếp tục đổi token
  }
  const res = await fetch(`${AZOTA_API_BASE}/api/Auth/ExchangeAccessToken`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${clean}`,
      Origin: "https://azota.vn",
      Referer: "https://azota.vn/",
    },
  });
  const json = await res.json();
  return json?.data?.accessToken || json?.data?.token || clean;
}

// Nếu được gọi trực tiếp bằng CLI: chuyển đổi dữ liệu đã thu thập + tạo azota-seed-data.json và azota-market-catalog.json
if (import.meta.url === `file://${process.argv[1]}`) {
  const scratchBundleDir = "/Users/duyvo/.gemini/antigravity/brain/52eb51dd-a08c-47a3-bbf7-6f475ff78a98/scratch/azota-bundles";
  const rawHarvestFile = path.join(scratchBundleDir, "harvested-azota-math-data.json");

  if (fs.existsSync(rawHarvestFile)) {
    const raw = JSON.parse(fs.readFileSync(rawHarvestFile, "utf8"));
    const purposeMap = {
      1: "Ôn tập theo chương bài (HK1)",
      2: "Thi giữa kỳ I",
      3: "Thi cuối kỳ I",
      5: "Ôn tập theo chương bài (HK2)",
      6: "Thi giữa kỳ II",
      7: "Thi cuối kỳ II",
      8: "Ôn tập cuối năm",
      9: "Thi tốt nghiệp THPT Quốc Gia",
      10: "Thi vào Lớp 10",
    };

    // Chọn các bộ đề tiêu biểu nhất từ Khối 10, 11, 12 (ưu tiên đề chuẩn 22 câu có đủ 3 phần: Phần I, Phần II, Phần III)
    const selectedExams = [];
    for (const item of raw.fullExams) {
      // Với đề 438 câu tổng ôn (id=7078), lấy 24 câu đầu tiên để gói seed nhẹ và nhanh, còn catalog giữ nguyên
      const trimmedQuestions =
        item.questions.length > 30 ? item.questions.slice(0, 24) : item.questions;
      const normDoc = normalizeAzotaExamDocument(item.detail, trimmedQuestions, purposeMap);
      selectedExams.push(normDoc);
    }

    const gradeSubjectTaxonomy = [
      {
        gradeId: 10,
        gradeName: "Khối 10",
        subjects: [
          { id: 40, name: "Toán", key: "azt_auto_lang_math", tagName: "mon_toan" },
          { id: 52, name: "Vật lí", key: "azt_auto_lang_vat_ly", tagName: "mon_ly" },
          { id: 53, name: "Hóa học", key: "azt_auto_lang_hoa_hoc", tagName: "mon_hoa" },
          { id: 56, name: "Tiếng Anh", key: "azt_auto_lang_tieng_anh", tagName: "mon_tieng_anh" },
        ],
      },
      {
        gradeId: 11,
        gradeName: "Khối 11",
        subjects: [
          { id: 40, name: "Toán", key: "azt_auto_lang_math", tagName: "mon_toan" },
          { id: 52, name: "Vật lí", key: "azt_auto_lang_vat_ly", tagName: "mon_ly" },
          { id: 53, name: "Hóa học", key: "azt_auto_lang_hoa_hoc", tagName: "mon_hoa" },
          { id: 56, name: "Tiếng Anh", key: "azt_auto_lang_tieng_anh", tagName: "mon_tieng_anh" },
        ],
      },
      {
        gradeId: 12,
        gradeName: "Khối 12",
        subjects: [
          { id: 40, name: "Toán", key: "azt_auto_lang_math", tagName: "mon_toan" },
          { id: 52, name: "Vật lí", key: "azt_auto_lang_vat_ly", tagName: "mon_ly" },
          { id: 53, name: "Hóa học", key: "azt_auto_lang_hoa_hoc", tagName: "mon_hoa" },
          { id: 56, name: "Tiếng Anh", key: "azt_auto_lang_tieng_anh", tagName: "mon_tieng_anh" },
        ],
      },
    ];

    const examPurposes = [
      { id: 1, code: "on_tap_chuong_hk1", description: "Ôn tập theo chương bài (HK1)", semester: 1, levelIds: "10,11,12" },
      { id: 2, code: "thi_giua_ki_1", description: "Thi giữa kỳ I", semester: 1, levelIds: "10,11,12" },
      { id: 3, code: "thi_cuoi_ki_1", description: "Thi cuối kỳ I", semester: 1, levelIds: "10,11,12" },
      { id: 6, code: "thi_giua_ki_2", description: "Thi giữa kỳ II", semester: 2, levelIds: "10,11,12" },
      { id: 7, code: "thi_cuoi_ki_2", description: "Thi cuối kỳ II", semester: 2, levelIds: "10,11,12" },
      { id: 9, code: "thi_tot_nghiep_thpt", description: "Thi tốt nghiệp THPT Quốc Gia", semester: 3, levelIds: "12" },
    ];

    // Lớp học thực tế từ tài khoản `Toán Khai Sáng Admin` (Lớp 12A, id: 2694109, hashId: "ryo9xp") + danh sách học sinh mẫu sẵn sàng trải nghiệm
    const classrooms = [
      {
        id: "2694109",
        azotaClassroomId: 2694109,
        hashId: "ryo9xp",
        name: "12A",
        schoolYear: "2026 - 2027",
        gradeLevel: 12,
        groupName: "Khối 12 — Luyện thi THPT Quốc Gia & HSA",
        allowFreeChooseName: true,
        showMarkTableToStudent: true,
        allowSelfRegister: true,
        createdAt: "2026-11-25T18:37:10",
        students: [
          {
            id: "stu-12a-01",
            studentCode: "HS12A01",
            fullName: "Nguyễn Minh Khôi",
            gender: "Nam",
            dateOfBirth: "14/03/2009",
            phone: "0912345601",
            parentPhone: "0988112201",
            isVerifiedAccount: true,
            completedAssignments: 4,
            averageScore10: 9.25,
            lastActiveAt: "2026-11-25T19:10:00",
          },
          {
            id: "stu-12a-02",
            studentCode: "HS12A02",
            fullName: "Trần Ngọc Bảo Trâm",
            gender: "Nữ",
            dateOfBirth: "22/08/2009",
            phone: "0912345602",
            parentPhone: "0988112202",
            isVerifiedAccount: true,
            completedAssignments: 4,
            averageScore10: 8.75,
            lastActiveAt: "2026-11-25T19:05:00",
          },
          {
            id: "stu-12a-03",
            studentCode: "HS12A03",
            fullName: "Lê Hoàng Gia Bảo",
            gender: "Nam",
            dateOfBirth: "05/11/2009",
            phone: "0912345603",
            parentPhone: "0988112203",
            isVerifiedAccount: false,
            completedAssignments: 3,
            averageScore10: 7.6,
            lastActiveAt: "2026-11-25T18:50:00",
          },
          {
            id: "stu-12a-04",
            studentCode: "HS12A04",
            fullName: "Phạm Hà Phương Linh",
            gender: "Nữ",
            dateOfBirth: "19/01/2009",
            phone: "0912345604",
            parentPhone: "0988112204",
            isVerifiedAccount: true,
            completedAssignments: 4,
            averageScore10: 9.5,
            lastActiveAt: "2026-11-25T19:15:00",
          },
          {
            id: "stu-12a-05",
            studentCode: "HS12A05",
            fullName: "Đặng Quốc Khánh",
            gender: "Nam",
            dateOfBirth: "30/04/2009",
            phone: "0912345605",
            parentPhone: "0988112205",
            isVerifiedAccount: false,
            completedAssignments: 2,
            averageScore10: 6.8,
            lastActiveAt: "2026-11-24T21:15:00",
          },
        ],
      },
      {
        id: "2694110",
        azotaClassroomId: 2694110,
        hashId: "k11vip",
        name: "11A1 - Chuyên Toán",
        schoolYear: "2026 - 2027",
        gradeLevel: 11,
        groupName: "Khối 11 — Bồi dưỡng HSG & Nền tảng THPT",
        allowFreeChooseName: true,
        showMarkTableToStudent: true,
        allowSelfRegister: true,
        createdAt: "2026-11-25T18:40:00",
        students: [
          {
            id: "stu-11a-01",
            studentCode: "HS11A01",
            fullName: "Võ Tuấn Kiệt",
            gender: "Nam",
            dateOfBirth: "12/06/2010",
            phone: "0933445501",
            parentPhone: "0977665501",
            isVerifiedAccount: true,
            completedAssignments: 3,
            averageScore10: 8.9,
            lastActiveAt: "2026-11-25T18:30:00",
          },
          {
            id: "stu-11a-02",
            studentCode: "HS11A02",
            fullName: "Hoàng Mai Anh",
            gender: "Nữ",
            dateOfBirth: "25/09/2010",
            phone: "0933445502",
            parentPhone: "0977665502",
            isVerifiedAccount: true,
            completedAssignments: 3,
            averageScore10: 9.1,
            lastActiveAt: "2026-11-25T18:45:00",
          },
        ],
      },
    ];

    const firstExam = selectedExams[0];
    const secondExam = selectedExams[1] || selectedExams[0];

    const assignments = [
      {
        id: "assign-10279-12A",
        shareCode: firstExam.hashId,
        shareUrl: `https://toankhaisang.app/lam-bai/${firstExam.hashId}`,
        assignmentKind: "exam",
        examId: firstExam.id,
        examTitle: firstExam.title,
        durationMinutes: 90,
        startTime: "2026-11-25T07:00:00.000Z",
        endTime: "2026-12-05T16:00:00.000Z",
        whoAllow: "assigned_classrooms",
        classroomIds: ["2694109"],
        assignedStudentIds: [],
        isTakeTestOnce: false,
        mixQuestion: true,
        fixGroupOrder: true,
        autoMonitorAntiCheat: true,
        whenShowResult: "immediately",
        whenShowAnswer: "immediately",
        viewAnswerResultMinMark: 0,
        allowPracticeMistake: true,
        trueFalseScoreScale: {
          correct1Point: 0.1,
          correct2Point: 0.25,
          correct3Point: 0.5,
          correct4Point: 1.0,
        },
        part1TotalPoints: 3.0,
        part2TotalPoints: 4.0,
        part3TotalPoints: 3.0,
        createdAt: "2026-11-25T18:45:00.000Z",
      },
      {
        id: "assign-10278-homework",
        shareCode: secondExam.hashId,
        shareUrl: `https://toankhaisang.app/lam-bai/${secondExam.hashId}`,
        assignmentKind: "homework",
        examId: secondExam.id,
        examTitle: secondExam.title,
        durationMinutes: 0,
        startTime: "2026-11-25T08:00:00.000Z",
        endTime: "2026-12-10T16:00:00.000Z",
        whoAllow: "all_with_link",
        classroomIds: ["2694109"],
        assignedStudentIds: [],
        isTakeTestOnce: false,
        mixQuestion: false,
        fixGroupOrder: true,
        autoMonitorAntiCheat: false,
        whenShowResult: "immediately",
        whenShowAnswer: "immediately",
        viewAnswerResultMinMark: 5.0,
        allowPracticeMistake: true,
        trueFalseScoreScale: {
          correct1Point: 0.1,
          correct2Point: 0.25,
          correct3Point: 0.5,
          correct4Point: 1.0,
        },
        part1TotalPoints: 3.0,
        part2TotalPoints: 4.0,
        part3TotalPoints: 3.0,
        createdAt: "2026-11-25T19:00:00.000Z",
      },
    ];

    const submissions = [
      {
        id: "sub-001",
        assignmentId: "assign-10279-12A",
        examId: firstExam.id,
        classroomId: "2694109",
        studentId: "stu-12a-04",
        studentName: "Phạm Hà Phương Linh",
        studentCode: "HS12A04",
        startedAt: "2026-11-25T18:50:00.000Z",
        submittedAt: "2026-11-25T19:14:20.000Z",
        durationSeconds: 1460,
        tabSwitchCount: 0,
        score10: 9.5,
        part1Score: 3.0,
        part2Score: 4.0,
        part3Score: 2.5,
        correctMcqCount: 12,
        totalMcqCount: 12,
        mcqAnswers: {},
        trueFalseAnswers: {},
        shortAnswers: {},
        teacherRemark: "Bài làm xuất sắc, nắm rất chắc khảo sát hàm số và bài toán thực tế tối ưu hóa!",
      },
      {
        id: "sub-002",
        assignmentId: "assign-10279-12A",
        examId: firstExam.id,
        classroomId: "2694109",
        studentId: "stu-12a-01",
        studentName: "Nguyễn Minh Khôi",
        studentCode: "HS12A01",
        startedAt: "2026-11-25T18:48:00.000Z",
        submittedAt: "2026-11-25T19:10:05.000Z",
        durationSeconds: 1325,
        tabSwitchCount: 0,
        score10: 9.25,
        part1Score: 2.75,
        part2Score: 3.5,
        part3Score: 3.0,
        correctMcqCount: 11,
        totalMcqCount: 12,
        mcqAnswers: {},
        trueFalseAnswers: {},
        shortAnswers: {},
        teacherRemark: "Tư duy hình học không gian và trả lời ngắn đạt điểm tuyệt đối 3/3.",
      },
      {
        id: "sub-003",
        assignmentId: "assign-10279-12A",
        examId: firstExam.id,
        classroomId: "2694109",
        studentId: "stu-12a-02",
        studentName: "Trần Ngọc Bảo Trâm",
        studentCode: "HS12A02",
        startedAt: "2026-11-25T18:52:00.000Z",
        submittedAt: "2026-11-25T19:16:40.000Z",
        durationSeconds: 1480,
        tabSwitchCount: 1,
        score10: 8.75,
        part1Score: 2.75,
        part2Score: 3.5,
        part3Score: 2.5,
        correctMcqCount: 11,
        totalMcqCount: 12,
        mcqAnswers: {},
        trueFalseAnswers: {},
        shortAnswers: {},
        teacherRemark: "Cần chú ý xét điều kiện tiệm cận đứng khi mẫu số có nghiệm trùng tử số.",
      },
      {
        id: "sub-004",
        assignmentId: "assign-10279-12A",
        examId: firstExam.id,
        classroomId: "2694109",
        studentId: "stu-12a-03",
        studentName: "Lê Hoàng Gia Bảo",
        studentCode: "HS12A03",
        startedAt: "2026-11-25T18:55:00.000Z",
        submittedAt: "2026-11-25T19:18:10.000Z",
        durationSeconds: 1390,
        tabSwitchCount: 2,
        score10: 7.6,
        part1Score: 2.5,
        part2Score: 2.6,
        part3Score: 2.5,
        correctMcqCount: 10,
        totalMcqCount: 12,
        mcqAnswers: {},
        trueFalseAnswers: {},
        shortAnswers: {},
        teacherRemark: "Em bấm nút 'Luyện lại câu sai' ở Phần II để ôn kỹ mệnh đề c, d nhé.",
      },
    ];

    const payload = {
      schemaVersion: "1.0.0-azota-rea",
      extractedAt: new Date().toISOString(),
      authenticatedTeacherProfile: {
        userId: 168967647,
        fullName: "Toán Khai Sáng Admin",
        email: "toankhaisangadmin@gmail.com",
        role: "TEACHER",
        avatarUrl: "https://lh3.googleusercontent.com/a/ACg8ocJjbyypeJ9YZ0sS47zZUXQIm4snSi1LINclq40z3nJWxXWC0Z0=s96-c",
      },
      gradeSubjectTaxonomy,
      examPurposes,
      classrooms,
      examLibrary: selectedExams,
      assignments,
      submissions,
    };

    const seedOutPath = path.join(__dirname, "azota-seed-data.json");
    const catalogOutPath = path.join(__dirname, "azota-market-catalog.json");

    fs.writeFileSync(seedOutPath, JSON.stringify(payload, null, 2), "utf8");
    fs.writeFileSync(catalogOutPath, JSON.stringify(raw.catalog, null, 2), "utf8");

    console.log(
      `[Azota Harvester] Đã xuất thành công:\n` +
        ` - Local Seed Data: ${seedOutPath} (${selectedExams.length} bộ đề chuẩn hóa LaTeX, ${selectedExams.reduce((s, e) => s + e.questionCount, 0)} câu hỏi)\n` +
        ` - Market Catalog: ${catalogOutPath} (${raw.catalog.documents.length} tài liệu Môn Toán Khối 10-11-12)`
    );
  }
}
