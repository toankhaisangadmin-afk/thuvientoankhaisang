import React, { useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  FolderOpen,
  Layers,
  Plus,
  Presentation,
  Save,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import type { LessonPlan5512, SharedResourceRecord } from "../../domain/ports";
import {
  deleteTeacherLessonPlanUseCase,
  generateCv5512LessonPlanUseCase,
  listTeacherLessonPlansUseCase,
  publishSharedResourceUseCase,
  saveTeacherLessonPlanUseCase,
} from "../../application/use-cases/examAndClassroomUseCases";
import {
  createGoogleDocReport,
  createGoogleSlidesLesson,
  ensureDriveFolder,
  moveDriveFileToFolder,
} from "../../services/googleWorkspace";
import { connectGoogleWorkspacePopup, getWorkspaceAccessToken } from "../../lib/firebase";
import { MathRenderer } from "../vinatest/MathRenderer";
import { ResourceShareQrModal } from "../../components/ResourceShareQrModal";
import type { CanonicalQuestionDoc } from "../vinatest/vinatest-types";
import { generateShortId, saveQuestionToCanonicalBank } from "../../services/firestoreEcosystem";

export interface LessonPlan5512PanelProps {
  uid: string;
  displayName: string;
  initialRemixedLesson?: LessonPlan5512 | null;
  onConvertSeedsToExamBasket: (
    examTitle: string,
    savedQuestionIds: string[],
  ) => void;
}

const SUBJECT_OPTIONS = [
  "Toán học",
  "Ngữ văn",
  "Tiếng Anh",
  "Vật lý",
  "Hóa học",
  "Sinh học",
  "Khoa học tự nhiên",
  "Lịch sử & Địa lý",
  "Tin học",
];

const GRADE_OPTIONS = [
  "Lớp 1",
  "Lớp 2",
  "Lớp 3",
  "Lớp 4",
  "Lớp 5 (Đề chung Sở)",
  "Lớp 6",
  "Lớp 7",
  "Lớp 8",
  "Lớp 9 (Đề chung Sở)",
  "Lớp 10",
  "Lớp 11",
  "Lớp 12 (Tốt nghiệp THPT)",
];

const TEXTBOOK_OPTIONS = [
  "Kết nối tri thức với cuộc sống",
  "Chân trời sáng tạo",
  "Cánh diều",
];

export const LessonPlan5512Panel: React.FC<LessonPlan5512PanelProps> = ({
  uid,
  displayName,
  initialRemixedLesson,
  onConvertSeedsToExamBasket,
}) => {
  const [subjectName, setSubjectName] = useState("Toán học");
  const [gradeLevel, setGradeLevel] = useState("Lớp 12 (Tốt nghiệp THPT)");
  const [textbookSeries, setTextbookSeries] = useState("Kết nối tri thức với cuộc sống");
  const [lessonTitle, setLessonTitle] = useState("Tính đơn điệu và cực trị của hàm số");
  const [durationPeriods, setDurationPeriods] = useState<number>(2);
  const [teacherNote, setTeacherNote] = useState("");

  const [currentPlan, setCurrentPlan] = useState<LessonPlan5512 | null>(
    initialRemixedLesson || null,
  );
  const [savedPlans, setSavedPlans] = useState<LessonPlan5512[]>([]);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [convertingQuiz, setConvertingQuiz] = useState(false);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);

  const [status, setStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [shareModalResource, setShareModalResource] = useState<SharedResourceRecord | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (initialRemixedLesson) {
      setCurrentPlan(initialRemixedLesson);
      setSubjectName(initialRemixedLesson.subjectName);
      setGradeLevel(initialRemixedLesson.gradeLevel);
      setTextbookSeries(initialRemixedLesson.textbookSeries);
      setLessonTitle(initialRemixedLesson.lessonTitle);
      setDurationPeriods(initialRemixedLesson.durationPeriods || 2);
    }
  }, [initialRemixedLesson]);

  useEffect(() => {
    let active = true;
    void listTeacherLessonPlansUseCase().then((list) => {
      if (active) setSavedPlans(list);
    });
    return () => {
      active = false;
    };
  }, [uid]);

  const ensureWorkspaceToken = async (): Promise<string | null> => {
    const existing = getWorkspaceAccessToken();
    if (existing) return existing;
    const res = await connectGoogleWorkspacePopup();
    return res.accessToken || null;
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonTitle.trim()) return;
    setGenerating(true);
    setStatus(null);
    try {
      const plan = await generateCv5512LessonPlanUseCase({
        subjectName,
        gradeLevel,
        textbookSeries,
        lessonTitle: lessonTitle.trim(),
        durationPeriods,
        teacherNote: teacherNote.trim() || undefined,
      });
      plan.authorUid = uid;
      plan.authorName = displayName;
      setCurrentPlan(plan);
      setStatus({
        type: "ok",
        text: plan.cached
          ? "Đã tải Giáo án CV 5512 tức thì từ Edge Curriculum Cache (0đ token AI)!"
          : "AI đã soạn xong Giáo án chuẩn Phụ lục IV (Công văn 5512) kèm 3 câu trắc nghiệm kiểm tra nhanh!",
      });
    } catch (err) {
      setStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể soạn giáo án bằng AI.",
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!currentPlan) return;
    setSaving(true);
    setStatus(null);
    try {
      const saved = await saveTeacherLessonPlanUseCase({
        ...currentPlan,
        authorUid: uid,
        authorName: displayName,
      });
      setCurrentPlan(saved);
      setSavedPlans((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setStatus({
        type: "ok",
        text: `Đã lưu giáo án "${saved.lessonTitle}" lên Cloudflare D1 để dùng lại và đồng bộ các thiết bị.`,
      });
    } catch (err) {
      setStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể lưu giáo án.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async (id: string) => {
    try {
      await deleteTeacherLessonPlanUseCase(id);
      setSavedPlans((prev) => prev.filter((p) => p.id !== id));
      if (currentPlan?.id === id) setCurrentPlan(null);
    } catch (err) {
      setStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể xóa giáo án.",
      });
    }
  };

  const requestExportGoogleDocs = () => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: "Xác nhận xuất Giáo án CV 5512 sang Google Docs",
      detail: `Hệ thống sẽ tạo tệp Google Docs chuẩn Phụ lục IV cho bài "${currentPlan.lessonTitle}" và tự động lưu vào thư mục "Toán Khai Sáng / Giáo Án 5512" trên Google Drive.`,
      onConfirm: async () => {
        const token = await ensureWorkspaceToken();
        if (!token) throw new Error("Chưa kết nối Google Workspace.");
        const root = await ensureDriveFolder("Toán Khai Sáng", undefined, token);
        const folder = await ensureDriveFolder("Giáo Án 5512", root.folderId, token);

        const acts = currentPlan.activities;
        const formatStage = (idx: number, s: typeof acts.khoiDong) =>
          `Thời lượng dự kiến: ${s.durationMin} phút\nMục tiêu: ${s.goal}\nNội dung: ${s.content}\nSản phẩm dự kiến: ${s.expectedProduct}\nTổ chức thực hiện: ${s.organization}`;

        const doc = await createGoogleDocReport(
          {
            title: `KHBD CV 5512 · ${currentPlan.subjectName} ${currentPlan.gradeLevel} · ${currentPlan.lessonTitle}`,
            sections: [
              {
                heading: "I. THÔNG TIN CHUNG (PHỤ LỤC IV · CV 5512/BGDĐT)",
                body: `Môn: ${currentPlan.subjectName} | Khối: ${currentPlan.gradeLevel}\nBộ sách: ${currentPlan.textbookSeries} | Thời lượng: ${currentPlan.durationPeriods} tiết\nGiáo viên thực hiện: ${displayName}`,
              },
              {
                heading: "II. MỤC TIÊU BÀI HỌC",
                body: `1. Kiến thức: ${currentPlan.objectives.knowledge}\n2. Năng lực: ${currentPlan.objectives.competencies}\n3. Phẩm chất: ${currentPlan.objectives.qualities}`,
              },
              {
                heading: "III. THIẾT BỊ DẠY HỌC & HỌC LIỆU",
                body: currentPlan.equipment,
              },
              {
                heading: `IV. HOẠT ĐỘNG 1: ${acts.khoiDong.title}`,
                body: formatStage(1, acts.khoiDong),
              },
              {
                heading: `HOẠT ĐỘNG 2: ${acts.hinhThanhKienThuc.title}`,
                body: formatStage(2, acts.hinhThanhKienThuc),
              },
              {
                heading: `HOẠT ĐỘNG 3: ${acts.luyenTap.title}`,
                body: formatStage(3, acts.luyenTap),
              },
              {
                heading: `HOẠT ĐỘNG 4: ${acts.vanDung.title}`,
                body: formatStage(4, acts.vanDung),
              },
              {
                heading: "V. HƯỚNG DẪN TỰ HỌC & DẶN DÒ",
                body: currentPlan.homework,
              },
            ],
          },
          token,
        );
        await moveDriveFileToFolder(doc.documentId, folder.folderId, token);

        const updated: LessonPlan5512 = {
          ...currentPlan,
          googleDocUrl: doc.documentUrl,
          authorUid: uid,
          authorName: displayName,
        };
        setCurrentPlan(updated);
        await saveTeacherLessonPlanUseCase(updated).catch(() => {});
        setStatus({
          type: "ok",
          text: `Đã xuất Giáo án "${currentPlan.lessonTitle}" vào Google Drive / Toán Khai Sáng / Giáo Án 5512!`,
        });
      },
    });
  };

  const requestExportGoogleSlides = () => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: "Xác nhận tạo Bộ Slide Giảng Dạy trên Google Slides",
      detail: `Tạo ngay bộ trình chiếu 6 slide từ Giáo án "${currentPlan.lessonTitle}" (Mục tiêu + 4 Hoạt động trên lớp + Câu hỏi củng cố nhanh).`,
      onConfirm: async () => {
        const token = await ensureWorkspaceToken();
        if (!token) throw new Error("Chưa kết nối Google Workspace.");
        const acts = currentPlan.activities;
        const pres = await createGoogleSlidesLesson(
          {
            title: `Bài giảng ${currentPlan.subjectName} · ${currentPlan.lessonTitle}`,
            slides: [
              {
                heading: "Mục tiêu bài học",
                bullets: [
                  `Kiến thức: ${currentPlan.objectives.knowledge}`,
                  `Năng lực: ${currentPlan.objectives.competencies}`,
                  `Thiết bị: ${currentPlan.equipment}`,
                ],
              },
              {
                heading: `1. ${acts.khoiDong.title} (${acts.khoiDong.durationMin}p)`,
                bullets: [acts.khoiDong.goal, acts.khoiDong.content, acts.khoiDong.expectedProduct],
              },
              {
                heading: `2. ${acts.hinhThanhKienThuc.title} (${acts.hinhThanhKienThuc.durationMin}p)`,
                bullets: [
                  acts.hinhThanhKienThuc.goal,
                  acts.hinhThanhKienThuc.content,
                  acts.hinhThanhKienThuc.expectedProduct,
                ],
              },
              {
                heading: `3. ${acts.luyenTap.title} (${acts.luyenTap.durationMin}p)`,
                bullets: [acts.luyenTap.goal, acts.luyenTap.content],
              },
              {
                heading: `4. ${acts.vanDung.title} & Dặn dò`,
                bullets: [acts.vanDung.content, `Về nhà: ${currentPlan.homework}`],
              },
            ],
          },
          token,
        );
        const updated: LessonPlan5512 = {
          ...currentPlan,
          googleSlidesUrl: pres.presentationUrl,
          authorUid: uid,
          authorName: displayName,
        };
        setCurrentPlan(updated);
        await saveTeacherLessonPlanUseCase(updated).catch(() => {});
        setStatus({
          type: "ok",
          text: `Đã tạo bài giảng Google Slides cho "${currentPlan.lessonTitle}"!`,
        });
      },
    });
  };

  const handleConvertToQuickExam = async () => {
    if (!currentPlan || !currentPlan.quickQuizSeeds.length) return;
    setConvertingQuiz(true);
    setStatus(null);
    try {
      const savedIds: string[] = [];
      for (const seed of currentPlan.quickQuizSeeds) {
        const docPayload: CanonicalQuestionDoc = {
          id: generateShortId("q5512"),
          authorId: uid,
          authorName: displayName,
          subjectId: currentPlan.subjectName.toLowerCase().includes("lý")
            ? "physics"
            : currentPlan.subjectName.toLowerCase().includes("hóa")
              ? "chemistry"
              : currentPlan.subjectName.toLowerCase().includes("anh")
                ? "english"
                : "math",
          topicId: "cv5512-quiz",
          trackIds: ["track-thpt-qg"],
          format: "mcq",
          questionType: "calculation",
          difficulty: "thong_hieu",
          grade: "GRADE_12",
          chapter: currentPlan.lessonTitle,
          topic: currentPlan.lessonTitle,
          questionCategory: `Kiểm tra nhanh · ${currentPlan.lessonTitle}`,
          crossTopics: [],
          parentQuestionId: "",
          content: seed.content,
          options:
            seed.options.length === 4
              ? seed.options
              : [
                  { id: "A", text: seed.options[0]?.text || "A" },
                  { id: "B", text: seed.options[1]?.text || "B" },
                  { id: "C", text: seed.options[2]?.text || "C" },
                  { id: "D", text: seed.options[3]?.text || "D" },
                ],
          correctOptionId: seed.correctOptionId || "A",
          explanation: seed.explanation,
          structuredExplanation: {
            givenInfo: currentPlan.lessonTitle,
            conceptHint: currentPlan.objectives.knowledge,
            stepByStep: seed.explanation,
            commonTrap: "Kiểm tra lại điều kiện xác định của bài toán.",
          },
          approvalStatus: "approved",
          approvedBy: displayName,
        };
        const id = await saveQuestionToCanonicalBank(docPayload);
        savedIds.push(id);
      }
      onConvertSeedsToExamBasket(
        `Kiểm tra 15 phút: ${currentPlan.lessonTitle}`,
        savedIds,
      );
    } catch (err) {
      setStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể chuyển câu hỏi sang giỏ đề.",
      });
    } finally {
      setConvertingQuiz(false);
    }
  };

  const handleShareLessonToColleagues = async () => {
    if (!currentPlan) return;
    setStatus(null);
    try {
      const resource = await publishSharedResourceUseCase({
        resourceType: "lesson_plan",
        title: `Giáo án CV 5512: ${currentPlan.lessonTitle}`,
        subjectName: currentPlan.subjectName,
        gradeLevel: currentPlan.gradeLevel,
        summary: `${currentPlan.textbookSeries} · ${currentPlan.durationPeriods} tiết · ${currentPlan.objectives.knowledge}`,
        payload: currentPlan as unknown as Record<string, unknown>,
        googleDriveUrl: currentPlan.googleDocUrl || currentPlan.googleSlidesUrl,
        allowRemix: true,
      });
      setShareModalResource(resource);
    } catch (err) {
      setStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo liên kết chia sẻ.",
      });
    }
  };

  return (
    <div className="space-y-5">
      {status && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-bold ${
            status.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          {status.text}
        </div>
      )}

      {/* Generator Form */}
      <form
        onSubmit={handleGenerate}
        className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              CÔNG VĂN 5512/BGDĐT (PHỤ LỤC IV) · TỐI GIẢN GIẤY TỜ HÀNH CHÍNH
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              AI Soạn Giáo Án 4 Hoạt Động Trong 30 Giây (Có Edge Curriculum Cache)
            </h2>
          </div>
          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            Free-Tier AI · Không tốn phí
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-12 text-xs">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Môn học
            </label>
            <select
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold"
            >
              {SUBJECT_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Khối lớp (Hỗ trợ Khối 5–9–12 TT89)
            </label>
            <select
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold"
            >
              {GRADE_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Bộ sách giáo khoa GDPT 2018
            </label>
            <select
              value={textbookSeries}
              onChange={(e) => setTextbookSeries(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold"
            >
              {TEXTBOOK_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Số tiết
            </label>
            <input
              type="number"
              min={1}
              max={6}
              value={durationPeriods}
              onChange={(e) => setDurationPeriods(Number(e.target.value) || 2)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono font-bold"
            />
          </div>

          <div className="sm:col-span-7">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Tên bài học / Chủ đề giảng dạy
            </label>
            <input
              required
              value={lessonTitle}
              onChange={(e) => setLessonTitle(e.target.value)}
              placeholder="VD: Nguyên hàm và Tích phân · Hoặc Bài toán tối ưu thực tế..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Trọng tâm lớp thầy/cô muốn nhấn mạnh (tùy chọn)
            </label>
            <input
              value={teacherNote}
              onChange={(e) => setTeacherNote(e.target.value)}
              placeholder="VD: Lớp mất gốc cần nhiều ví dụ dễ, hoặc lồng ghép STEM..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-500">
            Tự động tái sử dụng bản chuẩn từ KV/D1 Cache nếu cùng bài SGK, tiết kiệm tối đa lượt gọi AI.
          </span>
          <button
            type="submit"
            disabled={generating}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
          >
            <Wand2 className={`h-4 w-4 ${generating ? "animate-spin" : ""}`} />
            <span>
              {generating ? "AI đang soạn giáo án CV 5512..." : "Soạn Giáo Án CV 5512 (30 giây)"}
            </span>
          </button>
        </div>
      </form>

      {/* Active Lesson Plan Workspace */}
      {currentPlan && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
            <div>
              <div className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300">
                {currentPlan.subjectName} · {currentPlan.gradeLevel} · {currentPlan.textbookSeries} ·{" "}
                <span className="font-mono">{currentPlan.durationPeriods} tiết</span>
                {currentPlan.cached ? " · ⚡ Edge Cached" : ""}
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {currentPlan.lessonTitle}
              </h3>
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveToLibrary}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5 text-blue-700" />
                <span>{saving ? "Đang lưu..." : "Lưu Kho Giáo án"}</span>
              </button>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={requestExportGoogleDocs}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Xuất Google Docs</span>
              </button>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={requestExportGoogleSlides}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                <Presentation className="h-3.5 w-3.5" />
                <span>Tạo Google Slides</span>
              </button>
              <button
                type="button"
                disabled={convertingQuiz || currentPlan.quickQuizSeeds.length === 0}
                onClick={handleConvertToQuickExam}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-2 font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>
                  {convertingQuiz
                    ? "Đang tạo đề..."
                    : `Chuyển thành Đề 15p (${currentPlan.quickQuizSeeds.length} câu)`}
                </span>
              </button>
              <button
                type="button"
                onClick={handleShareLessonToColleagues}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Chia sẻ Đồng nghiệp (QR)</span>
              </button>
            </div>
          </div>

          {(currentPlan.googleDocUrl || currentPlan.googleSlidesUrl) && (
            <div className="flex flex-wrap gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-bold text-emerald-900">
              {currentPlan.googleDocUrl && (
                <a
                  href={currentPlan.googleDocUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Mở Giáo án Google Docs</span>
                </a>
              )}
              {currentPlan.googleSlidesUrl && (
                <a
                  href={currentPlan.googleSlidesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Mở Slide Giảng dạy Google Slides</span>
                </a>
              )}
            </div>
          )}

          {/* Objectives & Equipment */}
          <div className="grid gap-3 md:grid-cols-2 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 p-4 space-y-2">
              <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-blue-700" />
                <span>I. Mục tiêu (Chuẩn GDPT 2018)</span>
              </div>
              <div className="space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <div>
                  <strong>• Kiến thức: </strong>
                  <MathRenderer text={currentPlan.objectives.knowledge} />
                </div>
                <div>
                  <strong>• Năng lực: </strong>
                  <MathRenderer text={currentPlan.objectives.competencies} />
                </div>
                <div>
                  <strong>• Phẩm chất: </strong>
                  <MathRenderer text={currentPlan.objectives.qualities} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 p-4 space-y-2">
              <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-emerald-700" />
                <span>II. Thiết bị, Học liệu &amp; Tự học</span>
              </div>
              <div className="space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <div>
                  <strong>• Thiết bị &amp; học liệu: </strong>
                  <MathRenderer text={currentPlan.equipment} />
                </div>
                <div>
                  <strong>• Dặn dò về nhà: </strong>
                  <MathRenderer text={currentPlan.homework} />
                </div>
              </div>
            </div>
          </div>

          {/* 4 Stages CV 5512 */}
          <div className="grid gap-3 md:grid-cols-2 text-xs">
            {(
              [
                ["Hoạt động 1 · Khởi động", currentPlan.activities.khoiDong],
                ["Hoạt động 2 · Hình thành kiến thức", currentPlan.activities.hinhThanhKienThuc],
                ["Hoạt động 3 · Luyện tập", currentPlan.activities.luyenTap],
                ["Hoạt động 4 · Vận dụng & Mở rộng", currentPlan.activities.vanDung],
              ] as const
            ).map(([stageTitle, stage]) => (
              <div
                key={stageTitle}
                className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="font-extrabold text-blue-800 dark:text-blue-300">
                    {stageTitle}: {stage.title}
                  </span>
                  <span className="font-mono font-bold text-slate-500 tabular-nums">
                    {stage.durationMin} phút
                  </span>
                </div>
                <div>
                  <strong className="text-slate-800 dark:text-slate-200">Mục tiêu: </strong>
                  <MathRenderer text={stage.goal} />
                </div>
                <div>
                  <strong className="text-slate-800 dark:text-slate-200">Nội dung: </strong>
                  <MathRenderer text={stage.content} />
                </div>
                <div>
                  <strong className="text-slate-800 dark:text-slate-200">Sản phẩm dự kiến: </strong>
                  <MathRenderer text={stage.expectedProduct} />
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2.5 text-slate-700 dark:text-slate-300">
                  <strong>Tổ chức thực hiện: </strong>
                  <MathRenderer text={stage.organization} />
                </div>
              </div>
            ))}
          </div>

          {/* Quick Quiz Seeds Ready for 15-min Test */}
          {currentPlan.quickQuizSeeds.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" />
                  <span>
                    Bộ {currentPlan.quickQuizSeeds.length} câu hỏi Kiểm tra nhanh đi kèm giáo án
                  </span>
                </div>
                <button
                  type="button"
                  disabled={convertingQuiz}
                  onClick={handleConvertToQuickExam}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-3 py-1.5 font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Đưa cả {currentPlan.quickQuizSeeds.length} câu vào Giỏ Đề 15 phút →</span>
                </button>
              </div>
              <div className="grid gap-2 md:grid-cols-3">
                {currentPlan.quickQuizSeeds.map((q, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-1.5"
                  >
                    <div className="font-extrabold text-blue-700">
                      Câu {idx + 1} (Đáp án: {q.correctOptionId})
                    </div>
                    <div className="text-slate-800 dark:text-slate-200 line-clamp-3">
                      <MathRenderer text={q.content} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Saved Lesson Plans Shelf */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <FileText className="h-4 w-4 text-blue-700" />
            <span>Kho Giáo Án CV 5512 Đã Lưu ({savedPlans.length})</span>
          </h3>
        </div>

        {savedPlans.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-5 text-center text-xs text-slate-500">
            Chưa có giáo án nào được lưu. Thầy/Cô hãy nhập tên bài học ở trên để AI soạn giáo án CV 5512 chỉ trong 30 giây.
          </div>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2">
            {savedPlans.map((lp) => (
              <div
                key={lp.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setCurrentPlan(lp)}
                  className="flex-1 text-left cursor-pointer min-w-0"
                >
                  <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {lp.lessonTitle}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {lp.subjectName} · {lp.gradeLevel} · {lp.durationPeriods} tiết
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPlan(lp);
                      void publishSharedResourceUseCase({
                        resourceType: "lesson_plan",
                        title: `Giáo án CV 5512: ${lp.lessonTitle}`,
                        subjectName: lp.subjectName,
                        gradeLevel: lp.gradeLevel,
                        summary: `${lp.textbookSeries} · ${lp.durationPeriods} tiết`,
                        payload: lp as unknown as Record<string, unknown>,
                        googleDriveUrl: lp.googleDocUrl || lp.googleSlidesUrl,
                        allowRemix: true,
                      }).then(setShareModalResource);
                    }}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    Chia sẻ
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(lp.id)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                    aria-label="Xóa giáo án"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ResourceShareQrModal
        open={Boolean(shareModalResource)}
        resource={shareModalResource}
        onClose={() => setShareModalResource(null)}
      />

      {/* Explicit Confirmation Modal for Workspace Mutations */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {pendingConfirm.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {pendingConfirm.detail}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-xs">
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={() => setPendingConfirm(null)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 font-bold text-slate-700 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={async () => {
                  const job = pendingConfirm;
                  setWorkspaceBusy(true);
                  try {
                    await job.onConfirm();
                    setPendingConfirm(null);
                  } catch (err) {
                    setPendingConfirm(null);
                    setStatus({
                      type: "err",
                      text: err instanceof Error ? err.message : "Thao tác Google Workspace thất bại.",
                    });
                  } finally {
                    setWorkspaceBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{workspaceBusy ? "Đang tạo tệp..." : "Xác nhận thực hiện"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
