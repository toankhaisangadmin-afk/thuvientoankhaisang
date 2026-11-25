import React, { useMemo, useState } from "react";
import {
  Award,
  BookCheck,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileDown,
  FileText,
  Layers,
  LogIn,
  Plus,
  Printer,
  Search,
  Send,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { MathToolbar } from "../../components/MathToolbar";
import { MathRenderer } from "../vinatest/MathRenderer";
import {
  downloadExamAsWordFile,
  isValidQuestionContent,
  openExamPrintablePdfWindow,
} from "../vinatest/vinatest-importer";
import type {
  AssignmentGradingMode,
  CanonicalQuestionDoc,
  ClassroomDoc,
  DifficultyLevel,
  ExamQuestionFormat,
  MultipleChoiceQuestion,
  QuestionOption,
  TargetStudentGroup,
  TrueFalseStatement,
} from "../vinatest/vinatest-types";
import {
  approveCanonicalQuestion,
  generateShortId,
  saveQuestionToCanonicalBank,
  createClassAssignment,
} from "../../services/firestoreEcosystem";

export interface TeacherStudioPanelProps {
  uid: string | null;
  displayName: string;
  canonicalQuestions: CanonicalQuestionDoc[];
  seedQuestions: MultipleChoiceQuestion[];
  teacherClassrooms: ClassroomDoc[];
  onRequireSignIn: () => void;
  onNavigateToClassrooms?: () => void;
}

const FORMAT_LABELS: Record<ExamQuestionFormat, string> = {
  mcq: "Phần I · Trắc nghiệm 4 lựa chọn",
  true_false: "Phần II · Đúng/Sai 4 ý",
  short_answer: "Phần III · Trả lời ngắn",
};

const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  nhan_biet: "Nhận biết",
  thong_hieu: "Thông hiểu",
  van_dung: "Vận dụng",
  van_dung_cao: "Vận dụng cao",
};

const SUBJECT_LABELS: Record<string, string> = {
  math: "Toán học",
  physics: "Vật Lý",
  chemistry: "Hóa học",
  biology: "Sinh học",
  english: "Tiếng Anh",
};

function createEmptyDraft(uid: string, displayName: string): CanonicalQuestionDoc {
  return {
    id: generateShortId("q"),
    authorId: uid,
    authorName: displayName,
    subjectId: "math",
    topicId: "giai-tich-12",
    trackIds: ["track-thpt-qg"],
    format: "mcq",
    questionType: "calculation",
    difficulty: "thong_hieu",
    grade: "GRADE_12",
    chapter: "Ứng dụng đạo hàm",
    topic: "Cực trị & Đơn điệu hàm số",
    questionCategory: "Tìm cực trị hàm đa thức",
    crossTopics: [],
    parentQuestionId: "",
    content: "Cho hàm số $y = x^3 - 3x + 2$. Điểm cực tiểu của hàm số là",
    options: [
      { id: "A", text: "$x = 1$" },
      { id: "B", text: "$x = -1$" },
      { id: "C", text: "$x = 2$" },
      { id: "D", text: "$x = 0$" },
    ],
    correctOptionId: "A",
    statements: [
      { id: "a", text: "Đạo hàm $y' = 3x^2 - 3$.", isTrue: true, explanation: "Tính đúng đạo hàm bậc nhất." },
      { id: "b", text: "Hàm số đạt cực đại tại $x = 1$.", isTrue: false, explanation: "Tại $x=1$, $y''=6>0$ nên là cực tiểu." },
      { id: "c", text: "Giá trị cực đại bằng $4$.", isTrue: true, explanation: "$y(-1) = -1 + 3 + 2 = 4$." },
      { id: "d", text: "Đồ thị hàm số cắt trục tung tại điểm $(0; 2)$.", isTrue: true, explanation: "Thay $x=0$ ta được $y=2$." },
    ],
    shortAnswerValue: "1",
    explanation: "Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$. Vì $y''(1) = 6 > 0$ nên $x=1$ là điểm cực tiểu.",
    structuredExplanation: {
      givenInfo: "Hàm bậc ba $y = x^3 - 3x + 2$.",
      conceptHint: "Tính $y'$, lập bảng xét dấu hoặc dùng dấu $y''$ để phân biệt cực đại và cực tiểu.",
      stepByStep: "Bước 1: $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = 1$ hoặc $x = -1$.\nBước 2: $y''(1) = 6 > 0 \\Rightarrow x = 1$ là điểm cực tiểu.",
      commonTrap: "Nhầm lẫn giữa hoành độ điểm cực tiểu ($x_{CT}$) và giá trị cực tiểu ($y_{CT}$).",
    },
    approvalStatus: "draft",
    approvedBy: "",
  };
}

function toCanonicalDraft(
  q: MultipleChoiceQuestion | CanonicalQuestionDoc,
  uid: string,
  displayName: string,
  asNewCopy = false,
): CanonicalQuestionDoc {
  const existing = q as CanonicalQuestionDoc;
  const defaultOptions: QuestionOption[] = q.options && q.options.length === 4
    ? q.options
    : [
        { id: "A", text: "" },
        { id: "B", text: "" },
        { id: "C", text: "" },
        { id: "D", text: "" },
      ];
  const defaultStatements: TrueFalseStatement[] = q.statements && q.statements.length === 4
    ? q.statements
    : [
        { id: "a", text: "", isTrue: true, explanation: "" },
        { id: "b", text: "", isTrue: false, explanation: "" },
        { id: "c", text: "", isTrue: true, explanation: "" },
        { id: "d", text: "", isTrue: false, explanation: "" },
      ];

  return {
    id: asNewCopy ? generateShortId("q") : q.id,
    authorId: asNewCopy ? uid : existing.authorId || uid,
    authorName: asNewCopy ? displayName : existing.authorName || displayName,
    subjectId: q.subjectId || "math",
    topicId: q.topicId || "general",
    trackIds: q.trackIds || ["track-thpt-qg"],
    format: q.format || "mcq",
    questionType: q.questionType || "calculation",
    difficulty: q.difficulty || "thong_hieu",
    grade: q.grade || "GRADE_12",
    chapter: q.chapter || "",
    topic: q.topic || "",
    questionCategory: q.questionCategory || "",
    crossTopics: existing.crossTopics || [],
    parentQuestionId: asNewCopy ? q.id : existing.parentQuestionId || "",
    content: q.content || "",
    options: defaultOptions,
    correctOptionId: q.correctOptionId || "A",
    statements: defaultStatements,
    shortAnswerValue: q.shortAnswerValue || "",
    explanation: q.explanation || "",
    structuredExplanation: q.structuredExplanation || {
      givenInfo: "",
      conceptHint: "",
      stepByStep: q.explanation || "",
      commonTrap: "",
    },
    approvalStatus: asNewCopy ? "draft" : existing.approvalStatus || "draft",
    approvedBy: asNewCopy ? "" : existing.approvedBy || "",
  };
}

export const TeacherStudioPanel: React.FC<TeacherStudioPanelProps> = ({
  uid,
  displayName,
  canonicalQuestions,
  seedQuestions,
  teacherClassrooms,
  onRequireSignIn,
  onNavigateToClassrooms,
}) => {
  const validSeeds = useMemo(
    () => seedQuestions.filter((q) => isValidQuestionContent(q)),
    [seedQuestions],
  );

  const [searchKw, setSearchKw] = useState("");
  const [filterSubject, setFilterSubject] = useState<string>("all");
  const [filterSource, setFilterSource] = useState<"all" | "approved" | "draft" | "seed">("all");

  const [draft, setDraft] = useState<CanonicalQuestionDoc>(() =>
    createEmptyDraft(uid || "guest", displayName || "Giáo viên"),
  );
  const [remixMode, setRemixMode] = useState<
    "parameter_variant" | "cross_topic_synthesis" | "format_transform"
  >("parameter_variant");
  const [targetFormat, setTargetFormat] = useState<ExamQuestionFormat>("mcq");
  const [targetDifficulty, setTargetDifficulty] = useState<DifficultyLevel>("van_dung");
  const [secondTopic, setSecondTopic] = useState<string>("Xác suất & Tổ hợp / Tích phân");
  const [teacherNote, setTeacherNote] = useState<string>("");
  const [crossTopicInput, setCrossTopicInput] = useState<string>("");

  const [isRemixing, setIsRemixing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: "ok" | "err"; text: string } | null>(
    null,
  );

  // Curated Exam Basket for Export / Classroom Assignment
  const [selectedIdsForExam, setSelectedIdsForExam] = useState<string[]>([]);
  const [examTitle, setExamTitle] = useState<string>("Đề kiểm tra chuyên đề · Toán Khai Sáng");
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>("");
  const [assignTargetGroup, setAssignTargetGroup] = useState<"all" | TargetStudentGroup>("all");
  const [assignDuration, setAssignDuration] = useState<number>(45);
  const [assignDueDate, setAssignDueDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [assignGradingMode, setAssignGradingMode] =
    useState<AssignmentGradingMode>("hybrid_ai_teacher");
  const [isAssigning, setIsAssigning] = useState(false);
  const [showExamPreview, setShowExamPreview] = useState(false);

  const combinedWarehouse = useMemo(() => {
    const bankMap = new Map<string, CanonicalQuestionDoc>();
    for (const q of canonicalQuestions) {
      bankMap.set(q.id, q);
    }
    const items: Array<{ question: MultipleChoiceQuestion | CanonicalQuestionDoc; origin: "approved" | "draft" | "seed" }> = [];
    for (const q of bankMap.values()) {
      items.push({
        question: q,
        origin: q.approvalStatus === "approved" ? "approved" : "draft",
      });
    }
    for (const sq of validSeeds) {
      if (!bankMap.has(sq.id)) {
        items.push({ question: sq, origin: "seed" });
      }
    }
    return items.filter(({ question, origin }) => {
      if (filterSource !== "all" && origin !== filterSource) return false;
      if (filterSubject !== "all" && question.subjectId !== filterSubject) return false;
      if (searchKw.trim()) {
        const kw = searchKw.trim().toLowerCase();
        const hay = `${question.content} ${question.chapter || ""} ${question.topic || ""} ${question.questionCategory || ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [canonicalQuestions, validSeeds, filterSource, filterSubject, searchKw]);

  const curatedQuestionsList = useMemo(() => {
    const map = new Map<string, MultipleChoiceQuestion>();
    for (const q of validSeeds) map.set(q.id, q);
    for (const q of canonicalQuestions) map.set(q.id, q);
    return selectedIdsForExam
      .map((id) => map.get(id))
      .filter((x): x is MultipleChoiceQuestion => Boolean(x));
  }, [selectedIdsForExam, validSeeds, canonicalQuestions]);

  if (!uid) {
    return (
      <div className="mx-auto max-w-4xl p-4 pt-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-blue-50 text-blue-700">
            <Wand2 className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Xưởng Biên Soạn Đề &amp; Kho Đáp Án Chuẩn Giáo Viên
          </h2>
          <p className="mx-auto max-w-xl text-sm text-slate-600 leading-relaxed">
            Đăng nhập bằng Google để mở khóa quyền biến đổi tham số, phối trộn liên chủ đề bằng AI,
            phê duyệt câu hỏi vào Kho Đáp án Chuẩn và giao bài trực tiếp cho lớp học của bạn.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Đăng nhập Google để vào Xưởng Đề</span>
          </button>
        </div>
      </div>
    );
  }

  const handleLoadIntoEditor = (
    q: MultipleChoiceQuestion | CanonicalQuestionDoc,
    asRemixCopy = false,
  ) => {
    const loaded = toCanonicalDraft(q, uid, displayName, asRemixCopy);
    setDraft(loaded);
    setTargetFormat(loaded.format || "mcq");
    setTargetDifficulty(loaded.difficulty || "thong_hieu");
    setCrossTopicInput((loaded.crossTopics || []).join(", "));
    setStatusMessage(null);
  };

  const handleAiRemix = async () => {
    setIsRemixing(true);
    setStatusMessage(null);
    try {
      const resp = await fetch("/api/ai-remix-question", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceQuestion: {
            subjectId: draft.subjectId,
            grade: draft.grade,
            chapter: draft.chapter,
            topic: draft.topic,
            questionCategory: draft.questionCategory,
            difficulty: draft.difficulty,
            format: draft.format,
            content: draft.content,
            options: draft.options,
            correctOptionId: draft.correctOptionId,
            statements: draft.statements,
            shortAnswerValue: draft.shortAnswerValue,
            explanation:
              draft.structuredExplanation?.stepByStep || draft.explanation,
          },
          remixMode,
          targetFormat,
          targetDifficulty,
          secondTopic: remixMode === "cross_topic_synthesis" ? secondTopic : undefined,
          teacherNote: teacherNote.trim() || undefined,
        }),
      });
      const payload = (await resp.json()) as {
        remixedQuestion?: {
          content: string;
          questionCategory?: string;
          crossTopics?: string[];
          options?: QuestionOption[];
          correctOptionId?: "A" | "B" | "C" | "D";
          statements?: TrueFalseStatement[];
          shortAnswerValue?: string;
          structuredExplanation?: {
            givenInfo: string;
            conceptHint: string;
            stepByStep: string;
            commonTrap: string;
          };
        };
        error?: string;
      };
      if (!resp.ok || !payload.remixedQuestion) {
        throw new Error(payload.error || "Không thể tái tạo câu hỏi bằng AI.");
      }

      const r = payload.remixedQuestion;
      const newCross = r.crossTopics || [];
      setDraft((prev) => ({
        ...prev,
        id: generateShortId("q"),
        authorId: uid,
        authorName: displayName,
        parentQuestionId: prev.id,
        format: targetFormat,
        difficulty: targetDifficulty,
        content: r.content || prev.content,
        questionCategory: r.questionCategory || prev.questionCategory,
        crossTopics: newCross,
        options:
          targetFormat === "mcq" && Array.isArray(r.options) && r.options.length === 4
            ? r.options
            : prev.options,
        correctOptionId:
          targetFormat === "mcq" && r.correctOptionId
            ? r.correctOptionId
            : prev.correctOptionId,
        statements:
          targetFormat === "true_false" &&
          Array.isArray(r.statements) &&
          r.statements.length === 4
            ? r.statements
            : prev.statements,
        shortAnswerValue:
          targetFormat === "short_answer" && r.shortAnswerValue !== undefined
            ? r.shortAnswerValue
            : prev.shortAnswerValue,
        structuredExplanation: r.structuredExplanation || prev.structuredExplanation,
        explanation:
          r.structuredExplanation?.stepByStep || prev.explanation,
        approvalStatus: "draft",
        approvedBy: "",
      }));
      setCrossTopicInput(newCross.join(", "));
      setStatusMessage({
        type: "ok",
        text: "AI đã tái tạo câu hỏi mới kèm lời giải 4 bước. Thầy/Cô kiểm tra lại rồi bấm Lưu hoặc Phê duyệt chuẩn!",
      });
    } catch (err) {
      setStatusMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi gọi AI tái tạo câu hỏi.",
      });
    } finally {
      setIsRemixing(false);
    }
  };

  const handleSaveBank = async (status: "draft" | "approved") => {
    if (!draft.content.trim()) {
      setStatusMessage({ type: "err", text: "Nội dung câu hỏi không được để trống." });
      return;
    }
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const parsedCross = crossTopicInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const savedId = await saveQuestionToCanonicalBank({
        ...draft,
        authorId: uid,
        authorName: displayName,
        crossTopics: parsedCross,
        explanation:
          draft.structuredExplanation?.stepByStep || draft.explanation || "",
        approvalStatus: status,
        approvedBy: status === "approved" ? displayName : "",
      });

      setDraft((prev) => ({
        ...prev,
        id: savedId,
        crossTopics: parsedCross,
        approvalStatus: status,
        approvedBy: status === "approved" ? displayName : "",
      }));
      if (!selectedIdsForExam.includes(savedId)) {
        setSelectedIdsForExam((prev) => [savedId, ...prev]);
      }
      setStatusMessage({
        type: "ok",
        text:
          status === "approved"
            ? "Đã phê duyệt câu hỏi vào Kho Đáp án Chuẩn (toàn bộ AI chấm bài sẽ tham chiếu câu này)."
            : "Đã lưu bản nháp câu hỏi vào thư viện cá nhân trên Cloud.",
      });
    } catch (err) {
      setStatusMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể lưu câu hỏi.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveExisting = async (questionId: string) => {
    try {
      await approveCanonicalQuestion(questionId, displayName);
      setStatusMessage({
        type: "ok",
        text: "Đã phê duyệt câu hỏi vào Kho Đáp án Chuẩn.",
      });
    } catch (err) {
      setStatusMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể phê duyệt câu hỏi.",
      });
    }
  };

  const toggleExamBasket = (id: string) => {
    setSelectedIdsForExam((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleAssignToClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClsId = selectedClassroomId || teacherClassrooms[0]?.id;
    if (!targetClsId) {
      setStatusMessage({
        type: "err",
        text: "Bạn chưa có lớp học nào. Hãy tạo lớp ở tab Lớp Học & Chấm Bài trước.",
      });
      return;
    }
    if (selectedIdsForExam.length === 0) {
      setStatusMessage({
        type: "err",
        text: "Hãy tích chọn ít nhất 1 câu hỏi trong Kho hoặc lưu câu đang soạn để thêm vào đề.",
      });
      return;
    }

    setIsAssigning(true);
    setStatusMessage(null);
    try {
      await createClassAssignment({
        classroomId: targetClsId,
        teacherId: uid,
        title: examTitle.trim() || "Bài tập chuyên đề mới",
        subjectId: draft.subjectId || "math",
        targetGroup: assignTargetGroup,
        questionIds: selectedIdsForExam,
        durationMinutes: assignDuration,
        dueDate: assignDueDate,
        gradingMode: assignGradingMode,
      });
      setStatusMessage({
        type: "ok",
        text: `Đã phát hành đề "${examTitle}" (${selectedIdsForExam.length} câu) tới lớp học!`,
      });
    } catch (err) {
      setStatusMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể giao đề cho lớp.",
      });
    } finally {
      setIsAssigning(false);
    }
  };

  const approvedCount = canonicalQuestions.filter((q) => q.approvalStatus === "approved").length;
  const draftCount = canonicalQuestions.filter((q) => q.approvalStatus !== "approved").length;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pt-5">
      {/* Header Metrics */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-800">
              <Wand2 className="h-3.5 w-3.5" />
              <span>TRỤ CỘT 1 · XƯỞNG BIÊN SOẠN &amp; KHO ĐÁP ÁN CHUẨN</span>
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Chuẩn hóa tư liệu, Tái tạo câu hỏi &amp; Giao đề cá nhân hóa
            </h1>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
              <div className="text-[11px] font-bold text-slate-500">Đã duyệt chuẩn</div>
              <div className="font-mono text-lg font-extrabold text-emerald-700">
                {approvedCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
              <div className="text-[11px] font-bold text-slate-500">Bản nháp GV</div>
              <div className="font-mono text-lg font-extrabold text-amber-600">{draftCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
              <div className="text-[11px] font-bold text-slate-500">Câu trong đề</div>
              <div className="font-mono text-lg font-extrabold text-blue-700">
                {selectedIdsForExam.length}
              </div>
            </div>
          </div>
        </div>
      </section>

      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 ${
            statusMessage.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Main 12-Col Studio Split */}
      <div className="grid gap-5 lg:grid-cols-12 items-start">
        {/* Left 5 Cols: Source Question Warehouse */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-blue-700" />
              <span>Kho Tư Liệu &amp; Đáp Án Chuẩn ({combinedWarehouse.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => setDraft(createEmptyDraft(uid, displayName))}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Soạn mới</span>
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchKw}
                onChange={(e) => setSearchKw(e.target.value)}
                placeholder="Tìm theo nội dung, chương, dạng toán..."
                className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">Tất cả môn học</option>
              <option value="math">Toán học</option>
              <option value="physics">Vật Lý</option>
              <option value="chemistry">Hóa học</option>
              <option value="biology">Sinh học</option>
              <option value="english">Tiếng Anh</option>
            </select>
            <select
              value={filterSource}
              onChange={(e) =>
                setFilterSource(e.target.value as "all" | "approved" | "draft" | "seed")
              }
              className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">Tất cả nguồn</option>
              <option value="approved">Đã duyệt chuẩn</option>
              <option value="draft">Bản nháp của tôi</option>
              <option value="seed">Kho đề chuẩn Khai Sáng</option>
            </select>
          </div>

          <div className="max-h-[680px] space-y-2.5 overflow-y-auto pr-1">
            {combinedWarehouse.slice(0, 60).map(({ question, origin }) => {
              const isSelectedForExam = selectedIdsForExam.includes(question.id);
              const isEditing = draft.id === question.id;
              return (
                <div
                  key={question.id}
                  className={`rounded-xl border p-3 text-xs space-y-2 transition ${
                    isEditing
                      ? "border-blue-600 bg-blue-50/40"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                          origin === "approved"
                            ? "bg-emerald-100 text-emerald-800"
                            : origin === "draft"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {origin === "approved"
                          ? "Chuẩn đã duyệt"
                          : origin === "draft"
                            ? "Bản nháp"
                            : "Tư liệu gốc"}
                      </span>
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                        {SUBJECT_LABELS[question.subjectId] || question.subjectId} ·{" "}
                        {question.format || "mcq"}
                      </span>
                    </div>

                    <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelectedForExam}
                        onChange={() => toggleExamBasket(question.id)}
                        className="h-3.5 w-3.5 accent-blue-700"
                      />
                      <span>Chọn vào đề</span>
                    </label>
                  </div>

                  <div className="line-clamp-3 text-slate-800 leading-relaxed">
                    <MathRenderer text={question.content} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="text-[11px] text-slate-500 truncate max-w-[180px]">
                      {question.questionCategory || question.topic || "Chuyên đề tổng hợp"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {origin === "draft" && (
                        <button
                          type="button"
                          onClick={() => handleApproveExisting(question.id)}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          Duyệt chuẩn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleLoadIntoEditor(question, origin === "seed")}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-blue-700 hover:text-white cursor-pointer"
                      >
                        {origin === "seed" ? "Tái tạo / Sửa" : "Mở biên soạn"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right 7 Cols: AI Remix Studio + Canonical Editor + Assign to Classroom */}
        <section className="lg:col-span-7 space-y-5">
          {/* AI Remix Control Box */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-700" />
                <h2 className="text-sm font-extrabold text-indigo-950">
                  Xưởng Tái Tạo &amp; Phối Trộn Liên Chủ Đề (AI)
                </h2>
              </div>
              <span className="font-mono text-[11px] font-bold text-indigo-700">
                ID: {draft.id}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Chế độ sáng tạo
                </label>
                <select
                  value={remixMode}
                  onChange={(e) =>
                    setRemixMode(
                      e.target.value as
                        | "parameter_variant"
                        | "cross_topic_synthesis"
                        | "format_transform",
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  <option value="parameter_variant">Biến đổi tham số / Ngữ cảnh mới</option>
                  <option value="cross_topic_synthesis">Phối trộn liên chủ đề</option>
                  <option value="format_transform">Chuyển đổi định dạng Phần I/II/III</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Định dạng đích
                </label>
                <select
                  value={targetFormat}
                  onChange={(e) => setTargetFormat(e.target.value as ExamQuestionFormat)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  <option value="mcq">Phần I · Trắc nghiệm 4 lựa chọn</option>
                  <option value="true_false">Phần II · Đúng/Sai 4 ý</option>
                  <option value="short_answer">Phần III · Trả lời ngắn</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Mức độ Bloom
                </label>
                <select
                  value={targetDifficulty}
                  onChange={(e) => setTargetDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  <option value="nhan_biet">Nhận biết</option>
                  <option value="thong_hieu">Thông hiểu</option>
                  <option value="van_dung">Vận dụng</option>
                  <option value="van_dung_cao">Vận dụng cao</option>
                </select>
              </div>
            </div>

            {remixMode === "cross_topic_synthesis" && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Chủ đề thứ 2 muốn tích hợp liên chuyên đề
                </label>
                <input
                  value={secondTopic}
                  onChange={(e) => setSecondTopic(e.target.value)}
                  placeholder="VD: Hình học Oxyz + Cực trị, Xác suất có điều kiện..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={teacherNote}
                onChange={(e) => setTeacherNote(e.target.value)}
                placeholder="Ghi chú riêng cho AI (VD: Gắn bài toán thực tế về tối ưu chi phí, số liệu chẵn)..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={isRemixing}
                onClick={handleAiRemix}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isRemixing ? "AI đang tái tạo..." : "Tái tạo câu hỏi mới"}</span>
              </button>
            </div>
          </div>

          {/* Editor + Live KaTeX Preview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Biên tập Nội dung &amp; Đáp án Chuẩn hóa
                </h3>
                <p className="text-[11px] text-slate-500">
                  Trạng thái:{" "}
                  <strong
                    className={
                      draft.approvalStatus === "approved" ? "text-emerald-700" : "text-amber-600"
                    }
                  >
                    {draft.approvalStatus === "approved"
                      ? `Đã phê duyệt chuẩn bởi ${draft.approvedBy || displayName}`
                      : "Bản nháp (cần duyệt chuẩn để AI chấm theo)"}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveBank("draft")}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  Lưu bản nháp
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveBank("approved")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                >
                  <BookCheck className="h-3.5 w-3.5" />
                  <span>Phê duyệt vào Kho Chuẩn</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Môn</label>
                <select
                  value={draft.subjectId}
                  onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  <option value="math">Toán học</option>
                  <option value="physics">Vật Lý</option>
                  <option value="chemistry">Hóa học</option>
                  <option value="biology">Sinh học</option>
                  <option value="english">Tiếng Anh</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Định dạng</label>
                <select
                  value={draft.format || "mcq"}
                  onChange={(e) =>
                    setDraft({ ...draft, format: e.target.value as ExamQuestionFormat })
                  }
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  {Object.entries(FORMAT_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Độ khó</label>
                <select
                  value={draft.difficulty}
                  onChange={(e) =>
                    setDraft({ ...draft, difficulty: e.target.value as DifficultyLevel })
                  }
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  {Object.entries(DIFFICULTY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Khối lớp</label>
                <select
                  value={draft.grade || "GRADE_12"}
                  onChange={(e) => setDraft({ ...draft, grade: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  <option value="GRADE_12">Lớp 12</option>
                  <option value="GRADE_11">Lớp 11</option>
                  <option value="GRADE_10">Lớp 10</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Chương</label>
                <input
                  value={draft.chapter || ""}
                  onChange={(e) => setDraft({ ...draft, chapter: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Dạng toán vi mô
                </label>
                <input
                  value={draft.questionCategory || ""}
                  onChange={(e) => setDraft({ ...draft, questionCategory: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tags liên chủ đề (phân cách dấu phẩy)
                </label>
                <input
                  value={crossTopicInput}
                  onChange={(e) => setCrossTopicInput(e.target.value)}
                  placeholder="Đạo hàm, Tối ưu thực tế"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {/* Question Stem + MathToolbar + Live KaTeX */}
            <div className="space-y-2">
              <MathToolbar
                value={draft.content}
                onInsert={(nextVal) => setDraft({ ...draft, content: nextVal })}
              />
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Đề bài (hỗ trợ LaTeX $...$)
                  </label>
                  <textarea
                    rows={4}
                    value={draft.content}
                    onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold text-slate-500 mb-1">
                    Xem trước hiển thị KaTeX
                  </div>
                  <div className="text-xs text-slate-900 leading-relaxed">
                    <MathRenderer text={draft.content} />
                  </div>
                </div>
              </div>
            </div>

            {/* Format-specific answer fields */}
            {(draft.format || "mcq") === "mcq" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    4 Phương án lựa chọn &amp; Đáp án đúng
                  </span>
                  <select
                    value={draft.correctOptionId || "A"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        correctOptionId: e.target.value as "A" | "B" | "C" | "D",
                      })
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-900"
                  >
                    <option value="A">Đáp án đúng: A</option>
                    <option value="B">Đáp án đúng: B</option>
                    <option value="C">Đáp án đúng: C</option>
                    <option value="D">Đáp án đúng: D</option>
                  </select>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(draft.options || []).map((opt, idx) => (
                    <div key={opt.id} className="flex items-center gap-2">
                      <span className="w-6 text-center font-mono text-xs font-extrabold text-slate-700">
                        {opt.id}.
                      </span>
                      <input
                        value={opt.text}
                        onChange={(e) => {
                          const next = [...(draft.options || [])];
                          next[idx] = { ...opt, text: e.target.value };
                          setDraft({ ...draft, options: next });
                        }}
                        className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {draft.format === "true_false" && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  4 Mệnh đề Đúng/Sai (Phần II)
                </div>
                {(draft.statements || []).map((st, idx) => (
                  <div
                    key={st.id}
                    className="grid gap-2 sm:grid-cols-12 items-center rounded-xl border border-slate-200 p-2.5 text-xs"
                  >
                    <span className="sm:col-span-1 font-mono font-extrabold text-slate-700">
                      {st.id})
                    </span>
                    <input
                      value={st.text}
                      onChange={(e) => {
                        const next = [...(draft.statements || [])];
                        next[idx] = { ...st, text: e.target.value };
                        setDraft({ ...draft, statements: next });
                      }}
                      className="sm:col-span-8 rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <select
                      value={st.isTrue ? "true" : "false"}
                      onChange={(e) => {
                        const next = [...(draft.statements || [])];
                        next[idx] = { ...st, isTrue: e.target.value === "true" };
                        setDraft({ ...draft, statements: next });
                      }}
                      className={`sm:col-span-3 rounded-lg border px-2 py-1.5 font-bold ${
                        st.isTrue
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-rose-300 bg-rose-50 text-rose-800"
                      }`}
                    >
                      <option value="true">ĐÚNG</option>
                      <option value="false">SAI</option>
                    </select>
                  </div>
                ))}
              </div>
            )}

            {draft.format === "short_answer" && (
              <div className="text-xs">
                <label className="block font-bold text-slate-700 mb-1">
                  Đáp số chuẩn (Phần III · Trả lời ngắn)
                </label>
                <input
                  value={draft.shortAnswerValue || ""}
                  onChange={(e) => setDraft({ ...draft, shortAnswerValue: e.target.value })}
                  placeholder="VD: 12.5 hoặc -4"
                  className="w-48 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 font-mono font-bold text-emerald-900"
                />
              </div>
            )}

            {/* 4-Step Canonical Solution */}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
              <div className="font-extrabold text-slate-900">
                Lời giải Chuẩn hóa 4 bước (Làm căn cứ cho AI chấm bài &amp; Giải thích học sinh)
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    1. Dữ kiện đề bài cho
                  </label>
                  <textarea
                    rows={2}
                    value={draft.structuredExplanation?.givenInfo || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        structuredExplanation: {
                          givenInfo: e.target.value,
                          conceptHint: draft.structuredExplanation?.conceptHint || "",
                          stepByStep: draft.structuredExplanation?.stepByStep || "",
                          commonTrap: draft.structuredExplanation?.commonTrap || "",
                        },
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 p-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    2. Nhận diện dạng toán &amp; Định hướng
                  </label>
                  <textarea
                    rows={2}
                    value={draft.structuredExplanation?.conceptHint || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        structuredExplanation: {
                          givenInfo: draft.structuredExplanation?.givenInfo || "",
                          conceptHint: e.target.value,
                          stepByStep: draft.structuredExplanation?.stepByStep || "",
                          commonTrap: draft.structuredExplanation?.commonTrap || "",
                        },
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 p-2"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600">
                  3. Các bước giải chi tiết
                </label>
                <MathToolbar
                  compact
                  value={draft.structuredExplanation?.stepByStep || ""}
                  onInsert={(nextVal) =>
                    setDraft({
                      ...draft,
                      explanation: nextVal,
                      structuredExplanation: {
                        givenInfo: draft.structuredExplanation?.givenInfo || "",
                        conceptHint: draft.structuredExplanation?.conceptHint || "",
                        stepByStep: nextVal,
                        commonTrap: draft.structuredExplanation?.commonTrap || "",
                      },
                    })
                  }
                />
                <textarea
                  rows={3}
                  value={draft.structuredExplanation?.stepByStep || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      explanation: e.target.value,
                      structuredExplanation: {
                        givenInfo: draft.structuredExplanation?.givenInfo || "",
                        conceptHint: draft.structuredExplanation?.conceptHint || "",
                        stepByStep: e.target.value,
                        commonTrap: draft.structuredExplanation?.commonTrap || "",
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 p-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  4. Bẫy phòng thi cần tránh
                </label>
                <input
                  value={draft.structuredExplanation?.commonTrap || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      structuredExplanation: {
                        givenInfo: draft.structuredExplanation?.givenInfo || "",
                        conceptHint: draft.structuredExplanation?.conceptHint || "",
                        stepByStep: draft.structuredExplanation?.stepByStep || "",
                        commonTrap: e.target.value,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>
          </div>

          {/* Curate Exam & Assign Directly to Classroom + Word/PDF Export */}
          <form
            onSubmit={handleAssignToClass}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <ClipboardCheck className="h-4 w-4 text-blue-700" />
                <span>
                  Đóng gói Đề Thi ({curatedQuestionsList.length} câu đã chọn) &amp; Giao cho Lớp
                </span>
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={curatedQuestionsList.length === 0}
                  onClick={() => setShowExamPreview(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Xem trước đề</span>
                </button>
                <button
                  type="button"
                  disabled={curatedQuestionsList.length === 0}
                  onClick={() => downloadExamAsWordFile(examTitle, curatedQuestionsList, true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <FileDown className="h-3.5 w-3.5 text-blue-700" />
                  <span>Tải Word (.doc)</span>
                </button>
                <button
                  type="button"
                  disabled={curatedQuestionsList.length === 0}
                  onClick={() => openExamPrintablePdfWindow(examTitle, curatedQuestionsList, true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-emerald-700" />
                  <span>In PDF A4</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tên đề thi / Bài tập giao lớp
                </label>
                <input
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Chọn Lớp học nhận đề
                </label>
                {teacherClassrooms.length > 0 ? (
                  <select
                    value={selectedClassroomId || teacherClassrooms[0].id}
                    onChange={(e) => setSelectedClassroomId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                  >
                    {teacherClassrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.academicYear} · {c.semester})
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    onClick={onNavigateToClassrooms}
                    className="w-full rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs font-bold text-amber-900 cursor-pointer"
                  >
                    Chưa có lớp · Bấm sang tab Lớp Học để tạo lớp →
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Phân luồng đối tượng học sinh
                </label>
                <select
                  value={assignTargetGroup}
                  onChange={(e) =>
                    setAssignTargetGroup(e.target.value as "all" | TargetStudentGroup)
                  }
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  <option value="all">Toàn bộ lớp</option>
                  <option value="Chính khóa">Nhóm Chính khóa</option>
                  <option value="Bù lỗ hổng">Nhóm Bù lỗ hổng (củng cố nền tảng)</option>
                  <option value="Bứt phá 9+">Nhóm Bứt phá 9+ (nâng cao)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Chế độ chấm điểm
                </label>
                <select
                  value={assignGradingMode}
                  onChange={(e) =>
                    setAssignGradingMode(e.target.value as AssignmentGradingMode)
                  }
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  <option value="hybrid_ai_teacher">Kết hợp (Tự động + AI + Thầy duyệt)</option>
                  <option value="teacher_official">Thầy/Cô chấm chính thức</option>
                  <option value="auto_only">Chấm tự động tức thì</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Thời lượng (phút)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={assignDuration}
                    onChange={(e) => setAssignDuration(Number(e.target.value) || 45)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Hạn nộp
                  </label>
                  <input
                    type="date"
                    value={assignDueDate}
                    onChange={(e) => setAssignDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5" />
                <span>
                  Tích chọn câu ở cột bên trái hoặc nhấn Phê duyệt câu đang soạn để thêm tự động.
                </span>
              </div>
              <button
                type="submit"
                disabled={isAssigning || teacherClassrooms.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {isAssigning ? "Đang gửi đề..." : "Giao đề cho Lớp học"}
                </span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Full 3-Part Exam Preview Modal */}
      {showExamPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước đề thi 3 phần"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{examTitle}</h3>
                <p className="text-xs text-slate-500">
                  Tổng {curatedQuestionsList.length} câu · Thời lượng {assignDuration} phút · Chuẩn
                  cấu trúc 3 phần BGD 2025–2026
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExamPreview(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng xem trước"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {(["mcq", "true_false", "short_answer"] as ExamQuestionFormat[]).map((fmt) => {
                const group = curatedQuestionsList.filter((q) => (q.format || "mcq") === fmt);
                if (group.length === 0) return null;
                return (
                  <div key={fmt} className="space-y-3">
                    <div className="border-b border-slate-200 pb-1 text-xs font-extrabold uppercase tracking-wider text-blue-700">
                      {FORMAT_LABELS[fmt]} ({group.length} câu)
                    </div>
                    {group.map((q, idx) => (
                      <div
                        key={q.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                          <span className="text-slate-900">Câu {idx + 1}</span>
                          <span>{DIFFICULTY_LABELS[q.difficulty] || q.difficulty}</span>
                        </div>
                        <div className="text-sm text-slate-900 leading-relaxed">
                          <MathRenderer text={q.content} />
                        </div>
                        {fmt === "mcq" && q.options && (
                          <div className="grid gap-1.5 sm:grid-cols-2 pt-1">
                            {q.options.map((opt) => (
                              <div
                                key={opt.id}
                                className={`rounded-lg border px-2.5 py-1.5 ${
                                  q.correctOptionId === opt.id
                                    ? "border-emerald-300 bg-emerald-50 font-bold text-emerald-900"
                                    : "border-slate-200 bg-white"
                                }`}
                              >
                                <span className="font-mono font-bold mr-1">{opt.id}.</span>
                                <MathRenderer text={opt.text} />
                              </div>
                            ))}
                          </div>
                        )}
                        {fmt === "true_false" && q.statements && (
                          <div className="space-y-1 pt-1">
                            {q.statements.map((st) => (
                              <div
                                key={st.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                              >
                                <div>
                                  <strong className="font-mono">{st.id}) </strong>
                                  <MathRenderer text={st.text} />
                                </div>
                                <span
                                  className={`shrink-0 font-bold ${
                                    st.isTrue ? "text-emerald-700" : "text-rose-700"
                                  }`}
                                >
                                  {st.isTrue ? "Đúng" : "Sai"}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {fmt === "short_answer" && (
                          <div className="font-mono font-bold text-emerald-700">
                            Đáp số: {q.shortAnswerValue || "—"}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => downloadExamAsWordFile(examTitle, curatedQuestionsList, true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Tải Word (.doc)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExamPreview(false)}
                className="rounded-xl bg-blue-700 px-4 py-1.5 text-xs font-extrabold text-white cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
