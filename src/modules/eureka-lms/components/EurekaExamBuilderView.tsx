import React, { useState } from "react";
import { CheckCircle2, CloudUpload, FileText, Layers, Loader2, Sparkles } from "lucide-react";
import {
  buildEurekaWorksheetFromMatrix,
  commitEurekaExamToCanonicalLibrary,
  fetchSyncedEurekaExamDetail,
  parseTeacherRawTextToEurekaExam,
} from "../eureka-repository";
import type { EurekaDifficultyLevel, EurekaExamDocument } from "../eureka-types";

interface EurekaExamBuilderViewProps {
  authorName: string;
  syncedExamSummaries: EurekaExamDocument[];
  customExams: EurekaExamDocument[];
  onSaveCustomExam: (exam: EurekaExamDocument) => void;
  onSelectExamForPreview: (exam: EurekaExamDocument) => void;
  onLibraryCommitted: () => void;
  onNotify: (msg: string) => void;
}

const SAMPLE_RAW_TEMPLATE = `Câu 1: Cho hàm số y = x^3 - 3x + 2. Giá trị cực đại của hàm số đã cho bằng:
A. -2
*B. 4
C. 1
D. 0
Lời giải: Ta có y' = 3x^2 - 3 = 0 ⇔ x = ±1. Tại x = -1 hàm số đạt cực đại y_CĐ = 4.

Câu 2: Xét tính đúng sai của các mệnh đề sau về hàm số f(x) = \\frac{x^2 - x + 1}{x - 1}:
*a) Tập xác định của hàm số là D = \\mathbb{R} \\setminus \\{1\\}.
b) Đường tiệm cận đứng của đồ thị hàm số là y = 1.
*c) Hàm số đồng biến trên khoảng (2; +\\infty).
d) Giá trị nhỏ nhất của hàm số trên (1; +\\infty) bằng 2.

Câu 3: Một vật chuyển động theo quy luật s(t) = -\\frac{1}{3}t^3 + 6t^2 (m). Vận tốc lớn nhất của vật đạt được trong khoảng 10 giây đầu tiên bằng bao nhiêu m/s?
Đáp án: 36
Lời giải: v(t) = s'(t) = -t^2 + 12t đạt cực đại tại t = 6 với v(6) = 36 m/s.`;

export const EurekaExamBuilderView: React.FC<EurekaExamBuilderViewProps> = ({
  authorName,
  syncedExamSummaries,
  customExams,
  onSaveCustomExam,
  onSelectExamForPreview,
  onLibraryCommitted,
  onNotify,
}) => {
  const [builderMode, setBuilderMode] = useState<"text_parser" | "matrix">("text_parser");
  const [examTitle, setExamTitle] = useState("");
  const [gradeLevel, setGradeLevel] = useState<10 | 11 | 12>(12);
  const [purposeName, setPurposeName] = useState("Khảo sát chất lượng");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [rawText, setRawText] = useState(SAMPLE_RAW_TEMPLATE);

  // Matrix state
  const [matrixTitle, setMatrixTitle] = useState("");
  const [matrixGrade, setMatrixGrade] = useState<10 | 11 | 12 | "ALL">(12);
  const [matrixKeyword, setMatrixKeyword] = useState("");
  const [matrixDifficulty, setMatrixDifficulty] = useState<EurekaDifficultyLevel | "ALL">("ALL");
  const [part1Count, setPart1Count] = useState(12);
  const [part2Count, setPart2Count] = useState(4);
  const [part3Count, setPart3Count] = useState(6);

  const [busy, setBusy] = useState(false);

  const persistAndSyncExam = async (exam: EurekaExamDocument) => {
    onSaveCustomExam(exam);
    try {
      const res = await commitEurekaExamToCanonicalLibrary({ exam, authorName });
      if (res.ok) {
        onLibraryCommitted();
        onNotify(
          `Đã lưu đề "${exam.title}" (${exam.questionCount} câu) và đồng bộ lên Kho Thư viện Chuẩn.`,
        );
      }
    } catch {
      onNotify(`Đã lưu đề "${exam.title}" (${exam.questionCount} câu) vào phiên làm việc.`);
    }
    onSelectExamForPreview(exam);
  };

  const handleParseTextExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    setBusy(true);
    try {
      const parsed = parseTeacherRawTextToEurekaExam({
        title: examTitle.trim() || `Đề kiểm tra khối ${gradeLevel}`,
        gradeLevel,
        purposeName,
        durationMinutes,
        authorName,
        rawText,
      });
      if (parsed.questions.length === 0) {
        onNotify("Không nhận diện được câu hỏi nào. Hãy bắt đầu mỗi câu bằng 'Câu 1:'.");
        return;
      }
      await persistAndSyncExam(parsed);
      setExamTitle("");
    } finally {
      setBusy(false);
    }
  };

  const handleBuildMatrixExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Load full question details from top synced exams that match grade
      const candidateSummaries = syncedExamSummaries
        .filter((ex) => matrixGrade === "ALL" || ex.gradeLevel === matrixGrade)
        .slice(0, 8);

      const loadedExams: EurekaExamDocument[] = [];
      for (const summary of candidateSummaries) {
        if (summary.questions.length > 0) {
          loadedExams.push(summary);
        } else {
          try {
            const full = await fetchSyncedEurekaExamDetail(summary.id);
            loadedExams.push(full);
          } catch {
            // ignore individual exam fetch failure
          }
        }
      }

      const pool = [...customExams, ...loadedExams];
      const generated = buildEurekaWorksheetFromMatrix({
        allExams: pool,
        title: matrixTitle.trim() || `Phiếu bài tập theo ma trận (${matrixKeyword || "Tổng hợp"})`,
        gradeLevel: matrixGrade,
        topicKeyword: matrixKeyword,
        difficultyFilter: matrixDifficulty,
        part1Count,
        part2Count,
        part3Count,
        durationMinutes,
        authorName,
      });

      if (generated.questions.length === 0) {
        onNotify("Không có câu hỏi nào khớp điều kiện ma trận trong Kho Thư viện.");
        return;
      }
      await persistAndSyncExam(generated);
      setMatrixTitle("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 w-fit">
        <button
          type="button"
          onClick={() => setBuilderMode("text_parser")}
          className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            builderMode === "text_parser"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
              : "text-slate-600 dark:text-slate-400"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Nhập đề 3 phần từ văn bản</span>
        </button>
        <button
          type="button"
          onClick={() => setBuilderMode("matrix")}
          className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            builderMode === "matrix"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
              : "text-slate-600 dark:text-slate-400"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Sinh đề từ Ma trận Kho Chuẩn</span>
        </button>
      </div>

      {builderMode === "text_parser" ? (
        <form
          onSubmit={handleParseTextExam}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tên đề thi
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="Ví dụ: Đề khảo sát Chương I Giải tích 12"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Khối lớp
              </label>
              <select
                value={gradeLevel}
                onChange={(e) => setGradeLevel(Number(e.target.value) as 10 | 11 | 12)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value={12}>Khối 12</option>
                <option value={11}>Khối 11</option>
                <option value={10}>Khối 10</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Thời gian (phút)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 90)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Nội dung đề thi (đánh dấu <span className="font-mono font-semibold">*</span> trước đáp án đúng hoặc dòng <span className="font-mono font-semibold">Đáp án:</span>)
              </label>
              <input
                type="text"
                value={purposeName}
                onChange={(e) => setPurposeName(e.target.value)}
                placeholder="Mục đích đề..."
                className="min-h-[32px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200"
              />
            </div>
            <textarea
              rows={12}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
              <span>Phân tách &amp; Đồng bộ lên Kho Chuẩn</span>
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleBuildMatrixExam}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tên phiếu bài tập / Đề ma trận
              </label>
              <input
                type="text"
                value={matrixTitle}
                onChange={(e) => setMatrixTitle(e.target.value)}
                placeholder="Ví dụ: Đề ôn tập Chuyên đề Tích phân & Oxyz"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Từ khóa chuyên đề
              </label>
              <input
                type="text"
                value={matrixKeyword}
                onChange={(e) => setMatrixKeyword(e.target.value)}
                placeholder="Ví dụ: cực trị, tích phân..."
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Khối lớp
              </label>
              <select
                value={matrixGrade}
                onChange={(e) =>
                  setMatrixGrade(e.target.value === "ALL" ? "ALL" : (Number(e.target.value) as 10 | 11 | 12))
                }
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="ALL">Tất cả</option>
                <option value={12}>Khối 12</option>
                <option value={11}>Khối 11</option>
                <option value={10}>Khối 10</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Độ khó
              </label>
              <select
                value={matrixDifficulty}
                onChange={(e) =>
                  setMatrixDifficulty(e.target.value as EurekaDifficultyLevel | "ALL")
                }
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="ALL">Tất cả mức độ</option>
                <option value="nhan_biet">Nhận biết</option>
                <option value="thong_hieu">Thông hiểu</option>
                <option value="van_dung">Vận dụng</option>
                <option value="van_dung_cao">Vận dụng cao</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Số câu Phần I (TN)
              </label>
              <input
                type="number"
                min={0}
                max={40}
                value={part1Count}
                onChange={(e) => setPart1Count(Number(e.target.value) || 0)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Số câu Phần II (Đ/S)
              </label>
              <input
                type="number"
                min={0}
                max={12}
                value={part2Count}
                onChange={(e) => setPart2Count(Number(e.target.value) || 0)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Số câu Phần III (TLN)
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={part3Count}
                onChange={(e) => setPart3Count(Number(e.target.value) || 0)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>Rút câu hỏi từ Kho &amp; Tạo đề</span>
            </button>
          </div>
        </form>
      )}

      {/* Custom Exams created in Eureka LMS */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Đề giáo viên đã tạo gần đây ({customExams.length})
        </h3>
        {customExams.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chưa có đề tự tạo trong phiên này. Khi tạo xong, đề cũng được đồng bộ vào Kho Thư viện Chuẩn hóa.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {customExams.map((ex) => (
              <div key={ex.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {ex.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <span>Khối {ex.gradeLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{ex.questionCount} câu</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> Đã lưu
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectExamForPreview(ex)}
                  className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Xem &amp; Giao bài
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
