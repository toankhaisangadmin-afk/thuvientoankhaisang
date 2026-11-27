/**
 * Bộ Công Cụ Quản Lý Local Data, Chấm Điểm Chuẩn Azota, Xuất Sổ Điểm Excel/Word/PDF
 * và Đồng Bộ Trực Tiếp Với Thư Viện Đề Thi Chuẩn (`toankhaisang.app`)
 */

import type {
  AzotaAssignmentConfig,
  AzotaClassroom,
  AzotaClassroomStudent,
  AzotaDifficultyLevel,
  AzotaExamDocument,
  AzotaLocalDatabasePayload,
  AzotaNormalizedQuestion,
  AzotaStudentSubmission,
  AzotaTrueFalseScoreScale,
} from "./azota-types";
import rawSeedData from "./azota-seed-data.json";

export const AZOTA_LOCAL_STORAGE_KEY = "toankhaisang_azota_lms_local_db_v1";

export const DEFAULT_TRUE_FALSE_SCORE_SCALE: AzotaTrueFalseScoreScale = {
  correct1Point: 0.1,
  correct2Point: 0.25,
  correct3Point: 0.5,
  correct4Point: 1.0,
};

/**
 * Đọc toàn bộ cơ sở dữ liệu Azota LMS từ LocalStorage (hoặc khởi tạo từ `azota-seed-data.json`)
 */
export function loadAzotaLocalDatabase(): AzotaLocalDatabasePayload {
  const seed = rawSeedData as unknown as AzotaLocalDatabasePayload;
  if (typeof window === "undefined") return seed;
  try {
    const saved = window.localStorage.getItem(AZOTA_LOCAL_STORAGE_KEY);
    if (!saved) {
      window.localStorage.setItem(AZOTA_LOCAL_STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(saved) as AzotaLocalDatabasePayload;
    if (!parsed || !Array.isArray(parsed.examLibrary) || !Array.isArray(parsed.classrooms)) {
      return seed;
    }
    return parsed;
  } catch {
    return seed;
  }
}

/**
 * Lưu trạng thái cơ sở dữ liệu Azota LMS xuống LocalStorage
 */
export function saveAzotaLocalDatabase(db: AzotaLocalDatabasePayload): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AZOTA_LOCAL_STORAGE_KEY, JSON.stringify(db));
  } catch (err) {
    console.warn("[AzotaLocalDB] Không thể lưu vào LocalStorage:", err);
  }
}

/**
 * Khôi phục Local Data về bản gốc từ `azota-seed-data.json`
 */
export function resetAzotaLocalDatabaseToSeed(): AzotaLocalDatabasePayload {
  const seed = rawSeedData as unknown as AzotaLocalDatabasePayload;
  saveAzotaLocalDatabase(seed);
  return seed;
}

/**
 * Xuất toàn bộ Local Database ra file `.json` để sao lưu hoặc chuyển máy
 */
export function exportAzotaLocalDatabaseJson(db: AzotaLocalDatabasePayload): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `toankhaisang-azota-local-db-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Chuẩn hóa chuỗi đáp án trả lời ngắn kiểu Azota (chấp nhận cả dấu phẩy `8,49` lẫn dấu chấm `8.49`)
 */
export function normalizeShortAnswerString(val: string | undefined | null): string {
  if (!val) return "";
  return String(val)
    .trim()
    .replace(/\s+/g, "")
    .replace(/,/g, ".")
    .toLowerCase();
}

/**
 * Chấm điểm bài thi học sinh theo đúng thang điểm 3 Phần của Azota & Bộ GD&ĐT (Thang 10 điểm):
 * - Phần I (Trắc nghiệm 4 phương án): Mặc định 0.25 điểm / câu
 * - Phần II (Đúng/Sai 4 ý a, b, c, d): Lũy tiến theo `trueFalseScoreScale` (1 ý = 0.1đ, 2 ý = 0.25đ, 3 ý = 0.5đ, 4 ý = 1.0đ)
 * - Phần III (Trả lời ngắn): Mặc định 0.50 điểm / câu
 */
export function gradeAzotaStudentSubmission(params: {
  exam: AzotaExamDocument;
  assignment?: AzotaAssignmentConfig;
  mcqAnswers: Record<string, "A" | "B" | "C" | "D">;
  trueFalseAnswers: Record<string, Partial<Record<"a" | "b" | "c" | "d", boolean>>>;
  shortAnswers: Record<string, string>;
}): {
  score10: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctMcqCount: number;
  totalMcqCount: number;
  questionBreakdown: Array<{
    questionId: string;
    rawIndex: number;
    format: string;
    earnedPoint: number;
    maxPoint: number;
    isFullyCorrect: boolean;
  }>;
} {
  const { exam, assignment, mcqAnswers, trueFalseAnswers, shortAnswers } = params;
  const tfScale = assignment?.trueFalseScoreScale || DEFAULT_TRUE_FALSE_SCORE_SCALE;

  const p1Questions = exam.questions.filter((q) => q.format === "mcq");
  const p2Questions = exam.questions.filter((q) => q.format === "true_false");
  const p3Questions = exam.questions.filter((q) => q.format === "short_answer");

  const hasMultiPart = p2Questions.length > 0 || p3Questions.length > 0;
  const p1PerQuestion = hasMultiPart
    ? (assignment?.part1TotalPoints ?? 3.0) / Math.max(1, p1Questions.length)
    : 10.0 / Math.max(1, p1Questions.length);
  const p3PerQuestion = (assignment?.part3TotalPoints ?? 3.0) / Math.max(1, p3Questions.length || 6);

  let part1Score = 0;
  let part2Score = 0;
  let part3Score = 0;
  let correctMcqCount = 0;
  const questionBreakdown: Array<{
    questionId: string;
    rawIndex: number;
    format: string;
    earnedPoint: number;
    maxPoint: number;
    isFullyCorrect: boolean;
  }> = [];

  for (const q of exam.questions) {
    if (q.format === "mcq") {
      const picked = mcqAnswers[q.id];
      const isRight = Boolean(picked && picked === q.correctOptionId);
      const earned = isRight ? p1PerQuestion : 0;
      if (isRight) correctMcqCount++;
      part1Score += earned;
      questionBreakdown.push({
        questionId: q.id,
        rawIndex: q.rawIndex,
        format: "mcq",
        earnedPoint: Number(earned.toFixed(3)),
        maxPoint: Number(p1PerQuestion.toFixed(3)),
        isFullyCorrect: isRight,
      });
    } else if (q.format === "true_false") {
      const stuMap = trueFalseAnswers[q.id] || {};
      const stmts = q.statements || [];
      let matchedCount = 0;
      for (const st of stmts) {
        if (typeof stuMap[st.id] === "boolean" && stuMap[st.id] === st.isTrue) {
          matchedCount++;
        }
      }
      let earned = 0;
      if (matchedCount === 1) earned = tfScale.correct1Point;
      else if (matchedCount === 2) earned = tfScale.correct2Point;
      else if (matchedCount === 3) earned = tfScale.correct3Point;
      else if (matchedCount >= 4) earned = tfScale.correct4Point;

      part2Score += earned;
      questionBreakdown.push({
        questionId: q.id,
        rawIndex: q.rawIndex,
        format: "true_false",
        earnedPoint: earned,
        maxPoint: tfScale.correct4Point,
        isFullyCorrect: matchedCount === 4,
      });
    } else if (q.format === "short_answer") {
      const stuVal = normalizeShortAnswerString(shortAnswers[q.id]);
      const targetVal = normalizeShortAnswerString(q.shortAnswerValue);
      const isRight = Boolean(stuVal && targetVal && stuVal === targetVal);
      const earned = isRight ? p3PerQuestion : 0;
      part3Score += earned;
      questionBreakdown.push({
        questionId: q.id,
        rawIndex: q.rawIndex,
        format: "short_answer",
        earnedPoint: Number(earned.toFixed(3)),
        maxPoint: Number(p3PerQuestion.toFixed(3)),
        isFullyCorrect: isRight,
      });
    }
  }

  const rawTotal = part1Score + part2Score + part3Score;
  const score10 = Math.min(10, Number(rawTotal.toFixed(2)));

  return {
    score10,
    part1Score: Number(part1Score.toFixed(2)),
    part2Score: Number(part2Score.toFixed(2)),
    part3Score: Number(part3Score.toFixed(2)),
    correctMcqCount,
    totalMcqCount: p1Questions.length,
    questionBreakdown,
  };
}

/**
 * Bộ Parser Tạo Đề Riêng Của Giáo Viên Từ Văn Bản / Word / LaTeX
 * (Tương ứng với `/vi/admin/testbank/create-exam-by-text` & `DocxQuestionImport/ConvertDocxQuestionsToAzotaQuestions`)
 *
 * Hỗ trợ cú pháp chuẩn giáo viên Việt Nam:
 *   Câu 1: Cho hàm số $y = x^3 - 3x + 2$. Số điểm cực trị của hàm số là:
 *   *A. 2
 *   B. 1
 *   C. 0
 *   D. 3
 *   Lời giải: Ta có $y' = 3x^2 - 3 = 0 \Leftrightarrow x = \pm 1$.
 */
export function parseTeacherRawTextToAzotaExam(params: {
  title: string;
  gradeLevel: 10 | 11 | 12;
  purposeName: string;
  durationMinutes: number;
  authorName: string;
  rawText: string;
}): AzotaExamDocument {
  const { title, gradeLevel, purposeName, durationMinutes, authorName, rawText } = params;
  const blocks = rawText
    .split(/(?=\n?\s*Câu\s+\d+\s*[.:])/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const docIdNum = Date.now() % 1000000;
  const hashId = Math.random().toString(36).substring(2, 8);
  const questions: AzotaNormalizedQuestion[] = [];

  blocks.forEach((block, idx) => {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const firstLine = lines[0].replace(/^Câu\s+\d+\s*[.:]\s*/i, "").trim();
    const optionLines: Array<{ id: "A" | "B" | "C" | "D"; text: string; isCorrect: boolean }> = [];
    const tfLines: Array<{ id: "a" | "b" | "c" | "d"; key: "A" | "B" | "C" | "D"; text: string; isTrue: boolean }> = [];
    let shortAns = "";
    let explanation = "";
    const stemExtra: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      const optMatch = line.match(/^(\*)?([A-D])[.)]\s*(.+)$/);
      const tfMatch = line.match(/^(\*)?([a-d])\)\s*(.+)$/);
      const ansMatch = line.match(/^(?:Đáp\s*(?:án|số)|ĐS)\s*[:=]\s*(.+)$/i);
      const expMatch = line.match(/^(?:Lời\s*giải|Hướng\s*dẫn)\s*[:=]\s*(.+)$/i);

      if (optMatch) {
        optionLines.push({
          id: optMatch[2].toUpperCase() as "A" | "B" | "C" | "D",
          text: optMatch[3].trim(),
          isCorrect: Boolean(optMatch[1]),
        });
      } else if (tfMatch) {
        const sId = tfMatch[2].toLowerCase() as "a" | "b" | "c" | "d";
        const keyMap: Record<"a" | "b" | "c" | "d", "A" | "B" | "C" | "D"> = {
          a: "A",
          b: "B",
          c: "C",
          d: "D",
        };
        const rawStmt = tfMatch[3].trim();
        const endsTrue = /\[(Đ|Đúng|True)\]$/i.test(rawStmt);
        tfLines.push({
          id: sId,
          key: keyMap[sId],
          text: rawStmt.replace(/\s*\[(Đ|S|Đúng|Sai|True|False)\]$/i, ""),
          isTrue: Boolean(tfMatch[1]) || endsTrue,
        });
      } else if (ansMatch) {
        shortAns = ansMatch[1].trim();
      } else if (expMatch) {
        explanation = expMatch[1].trim();
      } else if (explanation) {
        explanation += "\n" + line;
      } else {
        stemExtra.push(line);
      }
    }

    const fullStem = [firstLine, ...stemExtra].join("\n").trim();
    const rawIndex = idx + 1;

    if (tfLines.length >= 2) {
      questions.push({
        id: `azt-q-custom-${docIdNum}-${rawIndex}`,
        azotaQuestionId: docIdNum * 100 + rawIndex,
        azotaDocumentId: docIdNum,
        rawIndex,
        partGroupId: 2,
        partGroupTitle: "PHẦN II. Câu trắc nghiệm Đúng/Sai (4 mệnh đề a, b, c, d)",
        rawAnswerType: 5,
        format: "true_false",
        difficulty: "van_dung",
        grade: `GRADE_${gradeLevel}` as "GRADE_10" | "GRADE_11" | "GRADE_12",
        subjectId: `toan-${gradeLevel}`,
        chapter: `Đề riêng Giáo viên — Khối ${gradeLevel}`,
        topic: purposeName,
        questionCategory: "Câu hỏi Đúng/Sai 4 mệnh đề",
        content: fullStem,
        imageUrls: [],
        statements: tfLines,
        explanation: explanation || "Xem phân tích từng mệnh đề a, b, c, d.",
      });
    } else if (optionLines.length >= 2) {
      const correctFromStar = optionLines.find((o) => o.isCorrect)?.id;
      const correctFromLine = ["A", "B", "C", "D"].includes(shortAns.toUpperCase())
        ? (shortAns.toUpperCase() as "A" | "B" | "C" | "D")
        : undefined;
      questions.push({
        id: `azt-q-custom-${docIdNum}-${rawIndex}`,
        azotaQuestionId: docIdNum * 100 + rawIndex,
        azotaDocumentId: docIdNum,
        rawIndex,
        partGroupId: 1,
        partGroupTitle: "PHẦN I. Câu trắc nghiệm 4 phương án lựa chọn",
        rawAnswerType: 1,
        format: "mcq",
        difficulty: "thong_hieu",
        grade: `GRADE_${gradeLevel}` as "GRADE_10" | "GRADE_11" | "GRADE_12",
        subjectId: `toan-${gradeLevel}`,
        chapter: `Đề riêng Giáo viên — Khối ${gradeLevel}`,
        topic: purposeName,
        questionCategory: "Trắc nghiệm 4 phương án",
        content: fullStem,
        imageUrls: [],
        options: optionLines.map((o) => ({ id: o.id, text: o.text })),
        correctOptionId: correctFromStar || correctFromLine || "A",
        explanation: explanation || "Đối chiếu công thức và biến đổi để chọn đáp án đúng.",
      });
    } else {
      questions.push({
        id: `azt-q-custom-${docIdNum}-${rawIndex}`,
        azotaQuestionId: docIdNum * 100 + rawIndex,
        azotaDocumentId: docIdNum,
        rawIndex,
        partGroupId: 3,
        partGroupTitle: "PHẦN III. Câu trắc nghiệm trả lời ngắn",
        rawAnswerType: 4,
        format: "short_answer",
        difficulty: "van_dung_cao",
        grade: `GRADE_${gradeLevel}` as "GRADE_10" | "GRADE_11" | "GRADE_12",
        subjectId: `toan-${gradeLevel}`,
        chapter: `Đề riêng Giáo viên — Khối ${gradeLevel}`,
        topic: purposeName,
        questionCategory: "Trả lời ngắn điền đáp số",
        content: fullStem,
        imageUrls: [],
        shortAnswerValue: shortAns || "0",
        explanation: explanation || `Đáp số chuẩn: ${shortAns || "0"}`,
      });
    }
  });

  const part1Mcq = questions.filter((q) => q.format === "mcq").length;
  const part2TrueFalse = questions.filter((q) => q.format === "true_false").length;
  const part3ShortAnswer = questions.filter((q) => q.format === "short_answer").length;

  return {
    id: `azt-doc-custom-${docIdNum}`,
    azotaId: docIdNum,
    hashId,
    title: title || `Đề riêng Giáo viên (#${hashId})`,
    type: "exam",
    gradeLevel,
    subjectId: 40,
    subjectName: "Toán",
    purposeId: 1,
    purposeName,
    authorName,
    authorTenantId: 168967647,
    totalShares: 1,
    durationMinutes,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceOrigin: "teacher_private",
    questionCount: questions.length,
    partCounts: {
      part1Mcq,
      part2TrueFalse,
      part3ShortAnswer,
    },
    questions,
  };
}

/**
 * Tạo Phiếu Bài Tập Toán Theo Ma Trận 3 Phần (`Tạo phiếu bài tập Toán` trên Azota Dashboard)
 * Rút tự động câu hỏi từ toàn bộ Thư viện Đề thi Chuẩn theo Khối lớp, Từ khóa chuyên đề & Độ khó
 */
export function buildAzotaMathWorksheetFromMatrix(params: {
  allExams: AzotaExamDocument[];
  title: string;
  gradeLevel: 10 | 11 | 12 | "ALL";
  topicKeyword?: string;
  difficultyFilter?: AzotaDifficultyLevel | "ALL";
  part1Count: number;
  part2Count: number;
  part3Count: number;
  durationMinutes: number;
  authorName: string;
}): AzotaExamDocument {
  const {
    allExams,
    title,
    gradeLevel,
    topicKeyword = "",
    difficultyFilter = "ALL",
    part1Count,
    part2Count,
    part3Count,
    durationMinutes,
    authorName,
  } = params;

  const kw = topicKeyword.trim().toLowerCase();
  const pool: AzotaNormalizedQuestion[] = [];
  const seenIds = new Set<string>();

  for (const ex of allExams) {
    if (gradeLevel !== "ALL" && ex.gradeLevel !== gradeLevel) continue;
    for (const q of ex.questions) {
      if (seenIds.has(q.id)) continue;
      if (difficultyFilter !== "ALL" && q.difficulty !== difficultyFilter) continue;
      if (kw) {
        const hay = `${q.content} ${q.chapter} ${q.topic} ${q.questionCategory}`.toLowerCase();
        if (!hay.includes(kw)) continue;
      }
      seenIds.add(q.id);
      pool.push(q);
    }
  }

  const p1Pool = pool.filter((q) => q.format === "mcq").slice(0, part1Count);
  const p2Pool = pool.filter((q) => q.format === "true_false").slice(0, part2Count);
  const p3Pool = pool.filter((q) => q.format === "short_answer").slice(0, part3Count);

  const combined = [...p1Pool, ...p2Pool, ...p3Pool].map((q, idx) => ({
    ...q,
    rawIndex: idx + 1,
  }));

  const docIdNum = Date.now() % 1000000;
  const hashId = Math.random().toString(36).substring(2, 8);
  const targetGrade: 10 | 11 | 12 = gradeLevel === "ALL" ? 12 : gradeLevel;

  return {
    id: `azt-worksheet-${docIdNum}`,
    azotaId: docIdNum,
    hashId,
    title: title || `Phiếu Bài Tập Toán Khối ${targetGrade} (#${hashId})`,
    type: "exam",
    gradeLevel: targetGrade,
    subjectId: 40,
    subjectName: "Toán",
    purposeId: 1,
    purposeName: "Phiếu bài tập Toán theo ma trận",
    authorName,
    authorTenantId: 168967647,
    totalShares: 0,
    durationMinutes,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceOrigin: "matrix_worksheet",
    questionCount: combined.length,
    partCounts: {
      part1Mcq: p1Pool.length,
      part2TrueFalse: p2Pool.length,
      part3ShortAnswer: p3Pool.length,
    },
    questions: combined,
  };
}

/**
 * Nhập nhanh danh sách học sinh vào Lớp học từ chuỗi Excel/CSV copy-paste
 * (Tương ứng `/api/StudentManagementForTeacher/SaveStudentWithExcel`)
 * Định dạng mỗi dòng: `Họ và tên | Giới tính (Nam/Nữ) | Ngày sinh | SĐT Học sinh | SĐT Phụ huynh`
 */
export function parseStudentsFromExcelPaste(
  rawLines: string,
  classroomName = "12A",
  existingCount = 0
): AzotaClassroomStudent[] {
  const lines = rawLines
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const prefix = `HS${classroomName.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`;
  return lines.map((line, idx) => {
    const parts = line.split(/\t|\||,|;/).map((p) => p.trim());
    const fullName = parts[0] || `Học sinh ${existingCount + idx + 1}`;
    const genderRaw = (parts[1] || "Nam").toLowerCase();
    const gender: "Nam" | "Nữ" = genderRaw.includes("nữ") || genderRaw.includes("nu") ? "Nữ" : "Nam";
    const dateOfBirth = parts[2] || "01/01/2009";
    const phone = parts[3] || "";
    const parentPhone = parts[4] || "";
    const seq = String(existingCount + idx + 1).padStart(2, "0");

    return {
      id: `stu-${Date.now()}-${idx}`,
      studentCode: `${prefix}${seq}`,
      fullName,
      gender,
      dateOfBirth,
      phone,
      parentPhone,
      isVerifiedAccount: false,
      completedAssignments: 0,
      averageScore10: 0,
      lastActiveAt: new Date().toISOString(),
    };
  });
}

/**
 * Xuất Bảng Điểm Lớp Học ra file CSV / Excel chuẩn UTF-8 BOM
 * (Tương ứng `/api/ExamResultReport/ExportExamResultToExcel`)
 */
export function exportClassroomGradebookToCsv(params: {
  classroom: AzotaClassroom;
  assignment?: AzotaAssignmentConfig;
  submissions: AzotaStudentSubmission[];
}): void {
  if (typeof window === "undefined") return;
  const { classroom, assignment, submissions } = params;

  const headers = [
    "Mã HS",
    "Họ và tên học sinh",
    "Lớp",
    "Đề thi / Bài tập",
    "Tổng điểm (Thang 10)",
    "Điểm Phần I (TN 4 lựa chọn)",
    "Điểm Phần II (Đúng/Sai)",
    "Điểm Phần III (Trả lời ngắn)",
    "Thời gian làm (giây)",
    "Số lần chuyển Tab (Giám sát)",
    "Thời điểm nộp bài",
    "Nhận xét của Giáo viên",
  ];

  const rows = submissions.map((s) => [
    s.studentCode,
    s.studentName,
    classroom.name,
    assignment?.examTitle || s.examId,
    s.score10,
    s.part1Score,
    s.part2Score,
    s.part3Score,
    s.durationSeconds,
    s.tabSwitchCount,
    new Date(s.submittedAt).toLocaleString("vi-VN"),
    (s.teacherRemark || "").replace(/"/g, '""'),
  ]);

  const csvBody = [
    headers.join(","),
    ...rows.map((r) => r.map((cell) => `"${cell}"`).join(",")),
  ].join("\r\n");

  const blob = new Blob(["\uFEFF" + csvBody], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Bang-Diem-Lop-${classroom.name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Xuất Đề Thi Azota hoặc Phiếu Tô Trắc Nghiệm (OMR Answer Sheet) ra file Word `.doc`
 */
export function downloadAzotaExamAsWordDoc(
  exam: AzotaExamDocument,
  includeSolutions = true
): void {
  if (typeof window === "undefined") return;

  const p1 = exam.questions.filter((q) => q.format === "mcq");
  const p2 = exam.questions.filter((q) => q.format === "true_false");
  const p3 = exam.questions.filter((q) => q.format === "short_answer");

  const renderQ = (q: AzotaNormalizedQuestion, idx: number) => {
    let html = `<div style="margin-bottom:14px;page-break-inside:avoid;">`;
    html += `<p style="margin:0 0 6px 0;"><b>Câu ${idx + 1}.</b> ${q.content.replace(/\n/g, "<br/>")}</p>`;
    if (q.imageUrls?.length) {
      q.imageUrls.forEach((img) => {
        html += `<p><img src="${img}" style="max-width:420px;height:auto;" /></p>`;
      });
    }
    if (q.format === "mcq" && q.options) {
      html += `<table style="width:100%;border-collapse:collapse;margin-left:10px;"><tr>`;
      q.options.forEach((opt, oIdx) => {
        if (oIdx === 2) html += `</tr><tr>`;
        html += `<td style="width:50%;padding:3px 6px;"><b>${opt.id}.</b> ${opt.text}</td>`;
      });
      html += `</tr></table>`;
    } else if (q.format === "true_false" && q.statements) {
      q.statements.forEach((st) => {
        html += `<p style="margin:2px 0 2px 14px;"><b>${st.id})</b> ${st.text}</p>`;
      });
    } else if (q.format === "short_answer") {
      html += `<p style="margin:4px 0 4px 14px;color:#334155;"><i>Điền đáp số: ........................</i></p>`;
    }
    if (includeSolutions) {
      const ansLabel =
        q.format === "mcq"
          ? `Đáp án đúng: <b>${q.correctOptionId}</b>`
          : q.format === "true_false"
          ? `Đáp án Đúng/Sai: <b>${(q.statements || []).map((s) => `${s.id}) ${s.isTrue ? "Đ" : "S"}`).join(" | ")}</b>`
          : `Đáp số: <b>${q.shortAnswerValue || ""}</b>`;
      html += `<div style="margin-top:6px;padding:8px 10px;background:#f8fafc;border-left:3px solid #2563eb;font-size:10.5pt;">`;
      html += `<p style="margin:0 0 4px 0;color:#1d4ed8;">${ansLabel}</p>`;
      if (q.explanation) {
        html += `<p style="margin:0;"><b>Lời giải:</b> ${q.explanation.replace(/\n/g, "<br/>")}</p>`;
      }
      html += `</div>`;
    }
    html += `</div>`;
    return html;
  };

  const docHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8" />
      <title>${exam.title}</title>
      <style>
        body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.45; color: #0f172a; }
        h1, h2, h3 { margin: 8px 0; }
      </style>
    </head>
    <body>
      <table style="width:100%;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:16px;">
        <tr>
          <td style="width:50%;text-align:center;">
            <b>HỆ THỐNG TOÁN KHAI SÁNG & AZOTA LMS</b><br/>
            <span>Khối ${exam.gradeLevel} — Môn: ${exam.subjectName}</span>
          </td>
          <td style="width:50%;text-align:center;">
            <b>${exam.title.toUpperCase()}</b><br/>
            <span>Thời gian làm bài: ${exam.durationMinutes} phút (Mã đề: #${exam.hashId})</span>
          </td>
        </tr>
      </table>

      ${p1.length > 0 ? `<h3>PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${p1.length} câu)</h3>${p1.map((q, i) => renderQ(q, i)).join("")}` : ""}
      ${p2.length > 0 ? `<h3>PHẦN II. Câu trắc nghiệm Đúng/Sai (${p2.length} câu)</h3>${p2.map((q, i) => renderQ(q, i)).join("")}` : ""}
      ${p3.length > 0 ? `<h3>PHẦN III. Câu trắc nghiệm trả lời ngắn (${p3.length} câu)</h3>${p3.map((q, i) => renderQ(q, i)).join("")}` : ""}
    </body>
    </html>
  `;

  const blob = new Blob(["\uFEFF" + docHtml], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${exam.title.replace(/[^a-zA-Z0-9_-]+/g, "_")}_${exam.hashId}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
