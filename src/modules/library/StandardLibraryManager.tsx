import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderUp,
  Layers,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  CANONICAL_DIFFICULTY_LABELS,
  CANONICAL_FORMAT_LABELS,
  CANONICAL_PURPOSE_LABELS,
  CANONICAL_SUBJECTS,
  TKS_LIBRARY_SCHEMA_VERSION,
  type CanonicalExamRecord,
  type CanonicalQuestionRecord,
  type ExamPurposeCode,
  type LegacyImportFormat,
  type LegacyImportPreviewResult,
  type LibraryQuestionFormat,
  type LibraryStatsSummary,
} from "../../core/library-schema";
import {
  normalizeLegacyLibraryPayload,
  toMultipleChoiceQuestion,
} from "../../core/library-normalizer";
import {
  deleteCanonicalExamEdge,
  deleteCanonicalQuestionEdge,
  fetchLibraryExamDetailEdge,
  fetchLibraryStatsEdge,
  getLibraryExportDownloadUrl,
  previewOrCommitLibraryImportEdge,
  queryLibraryExamsEdge,
  queryLibraryQuestionsEdge,
  saveCanonicalQuestionEdge,
  updateCanonicalExamEdge,
} from "../../adapters/cloudflareEdgeClient";
import { MathRenderer } from "../vinatest/MathRenderer";
import { downloadExamAsWordFile } from "../vinatest/vinatest-importer";
import type { DifficultyLevel, MultipleChoiceQuestion } from "../vinatest/vinatest-types";

export interface StandardLibraryManagerProps {
  uid: string | null;
  displayName: string;
  onPracticeQuestions?: (title: string, questions: MultipleChoiceQuestion[]) => void;
  onLoadQuestionIntoStudio?: (question: MultipleChoiceQuestion) => void;
  onRequireSignIn?: () => void;
}

const SAMPLE_LEGACY_TEXT = `Câu 1: [Chương: Ứng dụng đạo hàm] [Thông hiểu] Cho hàm số $y = x^3 - 3x + 2$. Số điểm cực trị của hàm số là
A. 0
B. 1
C. 2
D. 3

Câu 2: Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$.
a) Tâm của mặt cầu là $I(1; -2; 0)$. (Đúng)
b) Bán kính mặt cầu bằng $9$. (Sai)
c) Điểm $A(1; 1; 0)$ nằm trên mặt cầu $(S)$. (Đúng)
d) Khoảng cách từ gốc tọa độ $O$ đến tâm $I$ bằng $\\sqrt{5}$. (Đúng)

Câu 3: Có bao nhiêu giá trị nguyên của tham số $m \\in [-5; 5]$ để hàm số $y = x^3 - 3mx^2 + 3(m^2 - 1)x$ đạt cực đại tại $x = 1$?
Đáp số: 2
Lời giải: Ta có $y'(1) = 0 \\Leftrightarrow 3 - 6m + 3m^2 - 3 = 0 \\Leftrightarrow m = 0$ hoặc $m = 2$. Kiểm tra $y''(1) = 6 - 6m < 0 \\Rightarrow m = 2$.

BẢNG ĐÁP ÁN:
1. C`;

const SAMPLE_CSV_TEXT = `grade,subject,chapter,topic,difficulty,format,content,A,B,C,D,answer,explanation
12,math,Nguyên hàm - Tích phân,Tích phân từng phần,thong_hieu,mcq,"Tính tích phân $I = \\int_0^1 x e^x dx$.","$1$","$e$","$e-1$","$2$",A,"Đặt $u=x, dv=e^x dx$ suy ra $I = [x e^x]_0^1 - \\int_0^1 e^x dx = 1$."
11,math,Xác suất,Biến cố độc lập,nhan_biet,short_answer,"Gieo một đồng xu cân đối 3 lần liên tiếp. Xác suất để cả 3 lần đều ra mặt sấp là bao nhiêu (làm tròn 3 chữ số)?",,,,,0.125,"Không gian mẫu có $2^3 = 8$ phần tử, xác suất bằng $1/8 = 0.125$."`;

export const StandardLibraryManager: React.FC<StandardLibraryManagerProps> = ({
  uid,
  displayName,
  onPracticeQuestions,
  onLoadQuestionIntoStudio,
  onRequireSignIn,
}) => {
  const [subTab, setSubTab] = useState<"browse_exams" | "browse_questions" | "import_legacy" | "batches">("browse_exams");
  const [stats, setStats] = useState<LibraryStatsSummary | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);

  // Browse filters
  const [searchQuery, setSearchQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState<number | "all">("all");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [formatFilter, setFormatFilter] = useState<LibraryQuestionFormat | "all">("all");
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyLevel | "all">("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);

  // Loaded data
  const [exams, setExams] = useState<CanonicalExamRecord[]>([]);
  const [examsTotal, setExamsTotal] = useState(0);
  const [questions, setQuestions] = useState<CanonicalQuestionRecord[]>([]);
  const [questionsTotal, setQuestionsTotal] = useState(0);
  const [loadingList, setLoadingList] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Inline editing & delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingQuestion, setEditingQuestion] = useState<CanonicalQuestionRecord | null>(null);
  const [editingExam, setEditingExam] = useState<CanonicalExamRecord | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Legacy importer state
  const [importFormat, setImportFormat] = useState<LegacyImportFormat>("auto");
  const [rawInputText, setRawInputText] = useState(SAMPLE_LEGACY_TEXT);
  const [importTitle, setImportTitle] = useState("Đề ôn tập Chuẩn hóa TKS (3 phần)");
  const [importGrade, setImportGrade] = useState<number>(12);
  const [importSubject, setImportSubject] = useState<string>("math");
  const [importPurpose, setImportPurpose] = useState<ExamPurposeCode>("THPT_QG");
  const [importYear, setImportYear] = useState<number>(2026);
  const [importScope, setImportScope] = useState<"federated_global" | "private_draft">("federated_global");
  const [archiveToR2, setArchiveToR2] = useState(true);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [previewResult, setPreviewResult] = useState<
    (LegacyImportPreviewResult & { alreadyInDatabase?: number; netNewQuestions?: number }) | null
  >(null);
  const [importBusy, setImportBusy] = useState<"preview" | "commit" | null>(null);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const s = await fetchLibraryStatsEdge();
      if (s) setStats(s);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const loadExams = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await queryLibraryExamsEdge({
        q: searchQuery,
        grade: gradeFilter,
        subjectId: subjectFilter,
        mine: mineOnly,
        page,
        limit: 10,
      });
      setExams(res.exams);
      setExamsTotal(res.total);
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi tải kho đề." });
    } finally {
      setLoadingList(false);
    }
  }, [searchQuery, gradeFilter, subjectFilter, mineOnly, page]);

  const loadQuestions = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await queryLibraryQuestionsEdge({
        q: searchQuery,
        grade: gradeFilter,
        subjectId: subjectFilter,
        format: formatFilter,
        difficulty: difficultyFilter,
        mine: mineOnly,
        page,
        limit: 12,
      });
      setQuestions(res.questions);
      setQuestionsTotal(res.total);
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi tải ngân hàng câu hỏi." });
    } finally {
      setLoadingList(false);
    }
  }, [searchQuery, gradeFilter, subjectFilter, formatFilter, difficultyFilter, mineOnly, page]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (subTab === "browse_exams") void loadExams();
    else if (subTab === "browse_questions") void loadQuestions();
  }, [subTab, loadExams, loadQuestions]);

  const subjectLabelMap = useMemo(
    () => new Map(CANONICAL_SUBJECTS.map((s) => [s.id, s.label])),
    [],
  );

  const handleOpenExamPractice = async (exam: CanonicalExamRecord) => {
    if (!onPracticeQuestions) return;
    try {
      const detail = await fetchLibraryExamDetailEdge(exam.id);
      const practiceList = detail.questions.map(toMultipleChoiceQuestion);
      if (practiceList.length === 0) {
        setNotice({ type: "err", text: `Đề "${exam.title}" hiện chưa có câu hỏi chi tiết đi kèm.` });
        return;
      }
      onPracticeQuestions(exam.title, practiceList);
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể mở đề thi." });
    }
  };

  const handleExportExamWord = async (exam: CanonicalExamRecord) => {
    try {
      const detail = await fetchLibraryExamDetailEdge(exam.id);
      const qs = detail.questions.map(toMultipleChoiceQuestion);
      if (qs.length === 0) {
        setNotice({ type: "err", text: "Đề chưa có câu hỏi để xuất file Word." });
        return;
      }
      downloadExamAsWordFile(exam.title, qs, true);
      setNotice({ type: "ok", text: `Đã xuất đề "${exam.title}" (${qs.length} câu) ra file Word.` });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi xuất file Word." });
    }
  };

  const handleDeleteExam = async (id: string) => {
    try {
      await deleteCanonicalExamEdge(id);
      setConfirmDeleteId(null);
      setNotice({ type: "ok", text: "Đã chuyển đề thi vào lưu trữ (soft-delete)." });
      void loadExams();
      void loadStats();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể xóa đề thi." });
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      await deleteCanonicalQuestionEdge(id);
      setConfirmDeleteId(null);
      setNotice({ type: "ok", text: "Đã xóa mềm câu hỏi khỏi kho hiển thị." });
      void loadQuestions();
      void loadStats();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể xóa câu hỏi." });
    }
  };

  const handleForkQuestion = async (q: CanonicalQuestionRecord) => {
    if (!uid) {
      onRequireSignIn?.();
      return;
    }
    try {
      await saveCanonicalQuestionEdge({
        ...q,
        id: undefined,
        parentQuestionId: q.id,
        authorName: displayName,
        approvalStatus: "draft",
      });
      setNotice({ type: "ok", text: `Đã nhân bản câu hỏi (${q.taxonomy.topicTitle}) về Kho Nháp của bạn.` });
      void loadQuestions();
      void loadStats();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể nhân bản câu hỏi." });
    }
  };

  const handleSaveEditedQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;
    setSavingEdit(true);
    try {
      await saveCanonicalQuestionEdge(editingQuestion);
      setNotice({ type: "ok", text: `Đã cập nhật câu hỏi (phiên bản v${editingQuestion.version + 1}).` });
      setEditingQuestion(null);
      void loadQuestions();
      void loadStats();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể lưu cập nhật." });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveEditedExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExam) return;
    setSavingEdit(true);
    try {
      await updateCanonicalExamEdge(editingExam.id, {
        title: editingExam.title,
        description: editingExam.description,
        grade: editingExam.grade,
        subjectId: editingExam.subjectId,
        purposeCode: editingExam.purposeCode,
        durationMinutes: editingExam.durationMinutes,
        visibilityScope: editingExam.visibilityScope,
      });
      setNotice({ type: "ok", text: `Đã cập nhật thông tin đề thi "${editingExam.title}".` });
      setEditingExam(null);
      void loadExams();
      void loadStats();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể cập nhật đề thi." });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleReadFileUpload = async (file: File) => {
    const text = await file.text();
    setRawInputText(text);
    const baseName = file.name.replace(/\.(json|txt|csv|tsv|md)$/i, "");
    if (baseName) setImportTitle(baseName);
    setImportFormat("auto");
    setPreviewResult(null);
  };

  const handlePreviewImport = async () => {
    if (!rawInputText.trim()) {
      setNotice({ type: "err", text: "Vui lòng dán nội dung hoặc chọn tệp đề cũ cần nạp." });
      return;
    }
    setImportBusy("preview");
    setNotice(null);
    const defaults = {
      grade: importGrade,
      subjectId: importSubject,
      purposeCode: importPurpose,
      year: importYear,
      examTitle: importTitle,
      sourceName: importTitle,
      visibilityScope: importScope,
      authorName: displayName,
    };

    try {
      // Try server preview first (checks D1 content_hash collisions); fall back cleanly to local normalizer if unauthenticated
      if (uid) {
        const res = await previewOrCommitLibraryImportEdge({
          format: importFormat,
          rawPayload: rawInputText,
          defaults,
          mode: "preview",
        });
        if (res.package && res.diagnostics) {
          setPreviewResult({
            detectedFormat: res.detectedFormat,
            package: res.package,
            diagnostics: res.diagnostics,
            alreadyInDatabase: res.diagnostics.alreadyInDatabase,
            netNewQuestions: res.diagnostics.netNewQuestions,
          });
          return;
        }
      }
      const localPreview = normalizeLegacyLibraryPayload(rawInputText, defaults, importFormat);
      setPreviewResult(localPreview);
    } catch {
      const localPreview = normalizeLegacyLibraryPayload(rawInputText, defaults, importFormat);
      setPreviewResult(localPreview);
    } finally {
      setImportBusy(null);
    }
  };

  const handleCommitImport = async () => {
    if (!uid) {
      onRequireSignIn?.();
      return;
    }
    setImportBusy("commit");
    setNotice(null);
    try {
      const res = await previewOrCommitLibraryImportEdge({
        format: importFormat,
        rawPayload: rawInputText,
        defaults: {
          grade: importGrade,
          subjectId: importSubject,
          purposeCode: importPurpose,
          year: importYear,
          examTitle: importTitle,
          sourceName: importTitle,
          visibilityScope: importScope,
          authorName: displayName,
        },
        mode: "commit",
        archiveToR2,
      });
      setNotice({
        type: "ok",
        text: `Đã chuẩn hóa & nạp thành công ${res.examsAdded ?? 0} đề và ${res.questionsAdded ?? 0} câu hỏi mới (bỏ qua ${res.questionsSkipped ?? 0} câu trùng lặp).`,
      });
      setPreviewResult(null);
      void loadStats();
      void loadExams();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi ghi dữ liệu vào thư viện." });
    } finally {
      setImportBusy(null);
    }
  };

  const totalItemsForTab = subTab === "browse_exams" ? examsTotal : questionsTotal;
  const pageLimit = subTab === "browse_exams" ? 10 : 12;
  const totalPages = Math.max(1, Math.ceil(totalItemsForTab / pageLimit));

  return (
    <div className="space-y-5">
      {/* Header & Metrics Row */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              Chuẩn dữ liệu học liệu {TKS_LIBRARY_SCHEMA_VERSION}
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 text-balance">
              Kho Thư Viện Chuẩn Hóa &amp; Trình Nạp Đề Cũ Đa Định Dạng
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              Thống nhất phân loại Khối · Môn · Chương · Dạng toán, tự động chống trùng lặp nội dung, hỗ trợ nhiều giáo viên cùng soạn/nhân bản và nạp nhanh đề Word, CSV, Eureka LMS, gói JSON đề cũ Toán Khai Sáng.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadStats();
                if (subTab === "browse_exams") void loadExams();
                if (subTab === "browse_questions") void loadQuestions();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStats || loadingList ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
            <a
              href={getLibraryExportDownloadUrl({ subjectId: subjectFilter, grade: gradeFilter })}
              download="toankhaisang-library-v2.json"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-600 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Xuất JSON chuẩn v2</span>
            </a>
          </div>
        </div>

        {/* 4-column quantitative summary */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">Đề thi chuẩn hóa</div>
            <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {(stats?.totalExams ?? examsTotal).toLocaleString("vi-VN")}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Hỗ trợ liên kết N-N câu hỏi
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">Ngân hàng câu hỏi</div>
            <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-400">
              {(stats?.totalQuestions ?? questionsTotal).toLocaleString("vi-VN")}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Tự động khử trùng lặp nội dung
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">Môn học phủ sóng</div>
            <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {stats?.bySubject.length ?? 1} môn
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {stats?.bySubject.slice(0, 3).map((s) => `${s.label} (${s.count})`).join(" · ") || "Toán · Lý · Hóa"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">Đợt nạp dữ liệu cũ</div>
            <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {stats?.totalBatches ?? 0} đợt
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {(stats?.totalLinks ?? 0).toLocaleString("vi-VN")} liên kết đề–câu hỏi
            </div>
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          {[
            { id: "browse_exams" as const, label: "Kho Đề Thi Chuẩn", icon: BookOpen },
            { id: "browse_questions" as const, label: "Ngân Hàng Câu Hỏi", icon: Layers },
            { id: "import_legacy" as const, label: "Nạp Đề Cũ Đa Định Dạng", icon: FolderUp },
            { id: "batches" as const, label: "Lịch Sử Đợt Nạp", icon: Database },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setPage(1);
                }}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-3 ${
            notice.type === "ok"
              ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200"
              : "border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* TAB 1 & 2: BROWSE EXAMS & QUESTIONS */}
      {(subTab === "browse_exams" || subTab === "browse_questions") && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          {/* Faceted Filter Bar */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm tiêu đề đề, chương, dạng toán, tác giả..."
                className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 text-xs font-medium text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
              />
            </div>

            <select
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value === "all" ? "all" : Number(e.target.value));
                setPage(1);
              }}
              aria-label="Lọc theo khối lớp"
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              <option value="all">Tất cả khối lớp</option>
              {[12, 11, 10, 9, 8, 7, 6, 5].map((g) => (
                <option key={g} value={g}>
                  Lớp {g}
                </option>
              ))}
            </select>

            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo môn học"
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              <option value="all">Tất cả môn</option>
              {CANONICAL_SUBJECTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            {subTab === "browse_questions" ? (
              <select
                value={formatFilter}
                onChange={(e) => {
                  setFormatFilter(e.target.value as LibraryQuestionFormat | "all");
                  setPage(1);
                }}
                aria-label="Lọc theo định dạng câu hỏi"
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <option value="all">Mọi định dạng</option>
                {(Object.keys(CANONICAL_FORMAT_LABELS) as LibraryQuestionFormat[]).map((f) => (
                  <option key={f} value={f}>
                    {CANONICAL_FORMAT_LABELS[f]}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMineOnly((v) => !v);
                  setPage(1);
                }}
                className={`min-h-[40px] rounded-xl border px-3 text-xs font-bold cursor-pointer ${
                  mineOnly
                    ? "border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300"
                    : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                }`}
              >
                {mineOnly ? "Đang lọc: Của tôi" : "Toàn hệ thống / Của tôi"}
              </button>
            )}

            {subTab === "browse_questions" && (
              <select
                value={difficultyFilter}
                onChange={(e) => {
                  setDifficultyFilter(e.target.value as DifficultyLevel | "all");
                  setPage(1);
                }}
                aria-label="Lọc theo mức độ nhận thức"
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <option value="all">Mọi mức độ</option>
                {(Object.keys(CANONICAL_DIFFICULTY_LABELS) as DifficultyLevel[]).map((d) => (
                  <option key={d} value={d}>
                    {CANONICAL_DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </select>
            )}
          </div>

          {loadingList ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : subTab === "browse_exams" ? (
            exams.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có đề thi phù hợp bộ lọc. Thầy/Cô có thể chuyển sang tab{" "}
                <button
                  type="button"
                  onClick={() => setSubTab("import_legacy")}
                  className="font-bold text-blue-700 dark:text-blue-400 underline cursor-pointer"
                >
                  Nạp Đề Cũ Đa Định Dạng
                </button>{" "}
                để thêm đề mới ngay.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {exams.map((ex) => (
                  <article
                    key={ex.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Lớp {ex.grade} · {subjectLabelMap.get(ex.subjectId) || ex.subjectId} ·{" "}
                        {ex.purposeLabel} · v{ex.version}
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                        {ex.title}
                      </h3>
                      <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        {ex.partSummary.total} câu ({ex.partSummary.mcq} TN · {ex.partSummary.trueFalse} Đ/S ·{" "}
                        {ex.partSummary.shortAnswer} TLN) · {ex.durationMinutes} phút · {ex.authorName}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onPracticeQuestions && (
                          <button
                            type="button"
                            onClick={() => void handleOpenExamPractice(ex)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Luyện ngay</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportExamWord(ex)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Xuất Word</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!uid) {
                              onRequireSignIn?.();
                              return;
                            }
                            setEditingExam(ex);
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Sửa đề</span>
                        </button>
                      </div>

                      {confirmDeleteId === ex.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteExam(ex.id)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                          >
                            Xác nhận xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ex.id)}
                          aria-label={`Xóa đề ${ex.title}`}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : questions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Không tìm thấy câu hỏi nào khớp bộ lọc.
            </div>
          ) : (
            <div className="space-y-3">
              {questions.map((q) => (
                <article
                  key={q.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>
                      Lớp {q.taxonomy.grade} · {subjectLabelMap.get(q.taxonomy.subjectId) || q.taxonomy.subjectId} ·{" "}
                      {CANONICAL_FORMAT_LABELS[q.format]} · {CANONICAL_DIFFICULTY_LABELS[q.difficulty]} · v{q.version}
                    </span>
                    <span className="font-mono">
                      {q.approvalStatus === "approved" ? "Đã duyệt" : "Bản nháp"}
                    </span>
                  </div>

                  <div className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                    <MathRenderer text={q.content} />
                  </div>

                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Chương: <strong className="text-slate-800 dark:text-slate-200">{q.taxonomy.chapterTitle}</strong> ·{" "}
                    Chủ đề: {q.taxonomy.topicTitle} · Tác giả: {q.authorName}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    {onLoadQuestionIntoStudio && (
                      <button
                        type="button"
                        onClick={() => onLoadQuestionIntoStudio(toMultipleChoiceQuestion(q))}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Đưa vào Xưởng Soạn</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingQuestion(q)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Sửa nhanh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleForkQuestion(q)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Nhân bản (Remix)</span>
                    </button>

                    {confirmDeleteId === q.id ? (
                      <div className="ml-auto flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDeleteQuestion(q.id)}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                        >
                          Xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(q.id)}
                        className="ml-auto inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalItemsForTab > pageLimit && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Trang {page} / {totalPages} · Tổng {totalItemsForTab.toLocaleString("vi-VN")} mục
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Trước</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer"
                >
                  <span>Sau</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UNIVERSAL LEGACY IMPORTER */}
      {subTab === "import_legacy" && (
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Nạp Đề Cũ Đa Định Dạng (Word · Eureka · TKS JSON · CSV · 2.067 Catalog)
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRawInputText(SAMPLE_LEGACY_TEXT);
                    setImportFormat("raw_text_exam");
                    setPreviewResult(null);
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-[11px] font-bold hover:border-blue-500 cursor-pointer"
                >
                  Mẫu Đề Word 3 Phần
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawInputText(SAMPLE_CSV_TEXT);
                    setImportFormat("csv_tsv");
                    setPreviewResult(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-[11px] font-bold hover:border-blue-500 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3 w-3" />
                  <span>Mẫu Excel CSV</span>
                </button>
              </div>
            </div>

            {/* Drag & Drop File Dropzone */}
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleReadFileUpload(f);
              }}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition ${
                isDraggingFile
                  ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40"
                  : "border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-400"
              }`}
            >
              <Upload className="h-5 w-5 text-blue-600 dark:text-blue-400 mb-1" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Kéo thả tệp đề cũ (.json, .txt, .csv, .tsv) hoặc bấm để chọn từ máy
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Tự động nhận diện JSON đề cũ (Eureka / TKS v1), Catalog 2.067, bảng đáp án cuối đề Word/PDF
              </span>
              <input
                type="file"
                accept=".json,.txt,.csv,.tsv,.md"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleReadFileUpload(f);
                }}
                className="sr-only"
              />
            </label>

            <textarea
              rows={11}
              value={rawInputText}
              onChange={(e) => {
                setRawInputText(e.target.value);
                setPreviewResult(null);
              }}
              placeholder="Dán nội dung đề cũ (Câu 1: ... A. ... B. ... BẢNG ĐÁP ÁN: 1C 2A...) hoặc JSON đề cũ / CSV..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-900 dark:text-slate-100 leading-relaxed focus-visible:outline-2 focus-visible:outline-blue-600"
            />
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Siêu dữ liệu mặc định &amp; Kiểm tra trùng lặp
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                  Tên bộ đề / Nguồn tài liệu
                </label>
                <input
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Định dạng nguồn
                  </label>
                  <select
                    value={importFormat}
                    onChange={(e) => setImportFormat(e.target.value as LegacyImportFormat)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 font-semibold"
                  >
                    <option value="auto">Tự động nhận diện</option>
                    <option value="raw_text_exam">Văn bản Word / PDF</option>
                    <option value="azota_json">Eureka / Azota JSON cũ</option>
                    <option value="vinatest_json">Toán Khai Sáng v1 JSON</option>
                    <option value="catalog_2067_json">Catalog 2.067 JSON</option>
                    <option value="csv_tsv">Bảng CSV / TSV</option>
                    <option value="tks_v2_json">Chuẩn TKS v2 JSON</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Khối lớp
                  </label>
                  <select
                    value={importGrade}
                    onChange={(e) => setImportGrade(Number(e.target.value))}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 font-semibold"
                  >
                    {[12, 11, 10, 9, 8, 7, 6, 5].map((g) => (
                      <option key={g} value={g}>
                        Lớp {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Môn học
                  </label>
                  <select
                    value={importSubject}
                    onChange={(e) => setImportSubject(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 font-semibold"
                  >
                    {CANONICAL_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Kỳ thi / Mục đích
                  </label>
                  <select
                    value={importPurpose}
                    onChange={(e) => setImportPurpose(e.target.value as ExamPurposeCode)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 font-semibold"
                  >
                    {(Object.keys(CANONICAL_PURPOSE_LABELS) as ExamPurposeCode[]).map((p) => (
                      <option key={p} value={p}>
                        {CANONICAL_PURPOSE_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Năm đề thi
                  </label>
                  <input
                    type="number"
                    min={2010}
                    max={2030}
                    value={importYear}
                    onChange={(e) => setImportYear(Number(e.target.value) || 2026)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-300">
                    Phạm vi chia sẻ
                  </label>
                  <select
                    value={importScope}
                    onChange={(e) => setImportScope(e.target.value as "federated_global" | "private_draft")}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 font-semibold"
                  >
                    <option value="federated_global">Dùng chung toàn hệ thống</option>
                    <option value="private_draft">Riêng tư giáo viên</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={archiveToR2}
                  onChange={(e) => setArchiveToR2(e.target.checked)}
                />
                <span>Lưu bản sao gốc trên máy chủ để tra cứu &amp; đối soát</span>
              </label>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={importBusy !== null}
                  onClick={() => void handlePreviewImport()}
                  className="flex-1 min-h-[40px] rounded-xl border border-blue-600 bg-blue-50 dark:bg-blue-950/50 px-3.5 py-2 font-extrabold text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                >
                  {importBusy === "preview" ? "Đang bóc tách..." : "1. Xem trước & Kiểm tra"}
                </button>
                <button
                  type="button"
                  disabled={importBusy !== null || !previewResult}
                  onClick={() => void handleCommitImport()}
                  className="flex-1 min-h-[40px] rounded-xl bg-emerald-600 px-3.5 py-2 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                >
                  {importBusy === "commit" ? "Đang nạp..." : "2. Lưu vào Thư viện"}
                </button>
              </div>
            </div>

            {previewResult && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between font-extrabold text-emerald-900 dark:text-emerald-200">
                  <span>Kết quả chuẩn hóa ({previewResult.detectedFormat})</span>
                  <Check className="h-4 w-4" />
                </div>
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 space-y-0.5">
                  <div>• Đề thi nhận diện: {previewResult.diagnostics.examsParsed}</div>
                  <div>• Câu hỏi hợp lệ: {previewResult.package.questions.length}</div>
                  {typeof previewResult.alreadyInDatabase === "number" && (
                    <div>
                      • Đã có sẵn trong Thư viện: {previewResult.alreadyInDatabase} · Câu mới:{" "}
                      {previewResult.netNewQuestions}
                    </div>
                  )}
                  {previewResult.diagnostics.dedupedInternal > 0 && (
                    <div>• Tự khử trùng lặp nội bộ: {previewResult.diagnostics.dedupedInternal}</div>
                  )}
                </div>
                {previewResult.diagnostics.warnings.length > 0 && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    Lưu ý: {previewResult.diagnostics.warnings.join(" ")}
                  </div>
                )}
                {onPracticeQuestions && previewResult.package.questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onPracticeQuestions(
                        previewResult.package.exams[0]?.title || importTitle,
                        previewResult.package.questions.map(toMultipleChoiceQuestion),
                      )
                    }
                    className="w-full min-h-[36px] rounded-lg border border-blue-600 bg-white dark:bg-slate-900 text-xs font-extrabold text-blue-700 dark:text-blue-300 hover:bg-blue-50 cursor-pointer"
                  >
                    Thử làm ngay {previewResult.package.questions.length} câu vừa bóc tách
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: IMPORT BATCHES AUDIT */}
      {subTab === "batches" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            Nhật ký các đợt nạp &amp; chuẩn hóa dữ liệu gần nhất
          </h3>
          {!stats || stats.recentBatches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Chưa có đợt nạp dữ liệu qua giao diện web nào được ghi nhận.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-bold">Nguồn dữ liệu</th>
                    <th className="py-2 pr-3 font-bold">Định dạng</th>
                    <th className="py-2 pr-3 font-bold">Người nạp</th>
                    <th className="py-2 pr-3 font-bold">Kết quả</th>
                    <th className="py-2 font-bold">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {stats.recentBatches.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-slate-100">
                        {b.sourceName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400">
                        {b.sourceFormat}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                        {b.importedByName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        +{b.examsAdded} đề · +{b.questionsAdded} câu (bỏ qua {b.questionsSkipped} trùng)
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(b.createdAt).toLocaleString("vi-VN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* INLINE QUICK-EDIT MODAL FOR STANDARDIZED QUESTION */}
      {editingQuestion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingQuestion(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedQuestion}
            className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Chỉnh sửa câu hỏi chuẩn hóa (v{editingQuestion.version} → v{editingQuestion.version + 1})
              </h3>
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="rounded-lg px-2 py-1 font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold mb-1">Khối lớp</label>
                <select
                  value={editingQuestion.taxonomy.grade}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      taxonomy: { ...editingQuestion.taxonomy, grade: Number(e.target.value) },
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {[12, 11, 10, 9, 8, 7, 6, 5].map((g) => (
                    <option key={g} value={g}>
                      Lớp {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Môn học</label>
                <select
                  value={editingQuestion.taxonomy.subjectId}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      taxonomy: { ...editingQuestion.taxonomy, subjectId: e.target.value },
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {CANONICAL_SUBJECTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Mức độ</label>
                <select
                  value={editingQuestion.difficulty}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      difficulty: e.target.value as DifficultyLevel,
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {(Object.keys(CANONICAL_DIFFICULTY_LABELS) as DifficultyLevel[]).map((d) => (
                    <option key={d} value={d}>
                      {CANONICAL_DIFFICULTY_LABELS[d]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold mb-1">Chương SGK</label>
                <input
                  value={editingQuestion.taxonomy.chapterTitle}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      taxonomy: { ...editingQuestion.taxonomy, chapterTitle: e.target.value },
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Chủ đề / Dạng toán</label>
                <input
                  value={editingQuestion.taxonomy.topicTitle}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      taxonomy: { ...editingQuestion.taxonomy, topicTitle: e.target.value },
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">Nội dung câu hỏi (LaTeX $...$)</label>
              <textarea
                rows={4}
                required
                value={editingQuestion.content}
                onChange={(e) => setEditingQuestion({ ...editingQuestion, content: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-2.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Lời giải chi tiết</label>
              <textarea
                rows={3}
                value={editingQuestion.explanation}
                onChange={(e) =>
                  setEditingQuestion({ ...editingQuestion, explanation: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-2.5 font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 px-4 font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[40px] rounded-xl bg-blue-700 px-5 font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? "Đang lưu..." : "Lưu phiên bản mới"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INLINE QUICK-EDIT MODAL FOR STANDARDIZED EXAM */}
      {editingExam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingExam(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedExam}
            className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Chỉnh sửa đề thi chuẩn hóa (v{editingExam.version} → v{editingExam.version + 1})
              </h3>
              <button
                type="button"
                onClick={() => setEditingExam(null)}
                className="rounded-lg px-2 py-1 font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div>
              <label className="block font-bold mb-1">Tiêu đề đề thi *</label>
              <input
                required
                value={editingExam.title}
                onChange={(e) => setEditingExam({ ...editingExam, title: e.target.value })}
                className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 font-semibold"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold mb-1">Khối lớp</label>
                <select
                  value={editingExam.grade}
                  onChange={(e) => setEditingExam({ ...editingExam, grade: Number(e.target.value) })}
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {[12, 11, 10, 9, 8, 7, 6, 5].map((g) => (
                    <option key={g} value={g}>
                      Lớp {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Môn học</label>
                <select
                  value={editingExam.subjectId}
                  onChange={(e) => setEditingExam({ ...editingExam, subjectId: e.target.value })}
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {CANONICAL_SUBJECTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Thời lượng (phút)</label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={editingExam.durationMinutes}
                  onChange={(e) =>
                    setEditingExam({
                      ...editingExam,
                      durationMinutes: Math.max(5, Number(e.target.value) || 45),
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold mb-1">Kỳ thi / Mục đích</label>
                <select
                  value={editingExam.purposeCode}
                  onChange={(e) =>
                    setEditingExam({
                      ...editingExam,
                      purposeCode: e.target.value as ExamPurposeCode,
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  {(Object.keys(CANONICAL_PURPOSE_LABELS) as ExamPurposeCode[]).map((p) => (
                    <option key={p} value={p}>
                      {CANONICAL_PURPOSE_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Phạm vi chia sẻ</label>
                <select
                  value={editingExam.visibilityScope}
                  onChange={(e) =>
                    setEditingExam({
                      ...editingExam,
                      visibilityScope: e.target.value as CanonicalExamRecord["visibilityScope"],
                    })
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5"
                >
                  <option value="federated_global">Dùng chung toàn hệ thống</option>
                  <option value="private_draft">Riêng tư giáo viên</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">Mô tả / Ghi chú đề thi</label>
              <textarea
                rows={3}
                value={editingExam.description || ""}
                onChange={(e) => setEditingExam({ ...editingExam, description: e.target.value })}
                placeholder="Ghi chú phạm vi kiến thức, ma trận hoặc hướng dẫn làm bài..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-2.5"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingExam(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 px-4 font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[40px] rounded-xl bg-blue-700 px-5 font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? "Đang lưu..." : "Lưu thay đổi đề thi"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
