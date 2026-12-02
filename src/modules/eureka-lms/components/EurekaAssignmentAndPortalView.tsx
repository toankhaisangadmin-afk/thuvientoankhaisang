import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Play,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { MathRenderer, QuestionImage } from "../../vinatest/MathRenderer";
import {
  DEFAULT_EUREKA_TRUE_FALSE_SCALE,
  exportEurekaGradebookToCsv,
  gradeEurekaSubmission,
} from "../eureka-repository";
import type {
  EurekaAssignmentConfig,
  EurekaClassroom,
  EurekaExamDocument,
  EurekaStudentSubmission,
} from "../eureka-types";

interface EurekaAssignmentConfigViewProps {
  exams: EurekaExamDocument[];
  selectedExam: EurekaExamDocument | null;
  classrooms: EurekaClassroom[];
  assignments: EurekaAssignmentConfig[];
  onPublishAssignment: (cfg: EurekaAssignmentConfig) => void;
  onStartAssignmentExam: (assignment: EurekaAssignmentConfig) => void;
  onNotify: (msg: string) => void;
}

export const EurekaAssignmentConfigView: React.FC<EurekaAssignmentConfigViewProps> = ({
  exams,
  selectedExam,
  classrooms,
  assignments,
  onPublishAssignment,
  onStartAssignmentExam,
  onNotify,
}) => {
  const targetExam = selectedExam || exams[0] || null;
  const [durationMinutes, setDurationMinutes] = useState(targetExam?.durationMinutes || 90);
  const [selectedClassroomIds, setSelectedClassroomIds] = useState<string[]>(
    classrooms[0] ? [classrooms[0].id] : [],
  );
  const [mixQuestion, setMixQuestion] = useState(true);
  const [autoMonitorAntiCheat, setAutoMonitorAntiCheat] = useState(true);
  const [isTakeTestOnce, setIsTakeTestOnce] = useState(false);
  const [part1Points, setPart1Points] = useState(3.0);
  const [part2Points, setPart2Points] = useState(4.0);
  const [part3Points, setPart3Points] = useState(3.0);

  useEffect(() => {
    if (targetExam) {
      setDurationMinutes(targetExam.durationMinutes || 90);
    }
  }, [targetExam?.id]);

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetExam) {
      onNotify("Hãy chọn một đề thi từ Kho Đề trước khi giao bài.");
      return;
    }
    const shareCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    const cfg: EurekaAssignmentConfig = {
      id: `eur-assign-${Date.now()}`,
      shareCode,
      shareUrl: `${window.location.origin}/?embed=eureka_exam&code=${shareCode}`,
      assignmentKind: "exam",
      examId: targetExam.id,
      examTitle: targetExam.title,
      durationMinutes,
      startTime: new Date().toISOString(),
      endTime: null,
      whoAllow: selectedClassroomIds.length > 0 ? "assigned_classrooms" : "all_with_link",
      classroomIds: selectedClassroomIds,
      assignedStudentIds: [],
      isTakeTestOnce,
      mixQuestion,
      fixGroupOrder: true,
      autoMonitorAntiCheat,
      whenShowResult: "immediately",
      whenShowAnswer: "immediately",
      viewAnswerResultMinMark: 0,
      allowPracticeMistake: true,
      trueFalseScoreScale: DEFAULT_EUREKA_TRUE_FALSE_SCALE,
      part1TotalPoints: part1Points,
      part2TotalPoints: part2Points,
      part3TotalPoints: part3Points,
      createdAt: new Date().toISOString(),
    };
    onPublishAssignment(cfg);
    onNotify(`Đã phát hành đề "${cfg.examTitle}" (Mã thi: ${cfg.shareCode}).`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handlePublish}
        className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Cấu hình Phát đề &amp; Giao bài Trực tuyến
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {targetExam
              ? `Đề đang chọn: ${targetExam.title} (${targetExam.questionCount} câu)`
              : "Chưa chọn đề thi nào — hãy chọn một đề từ Kho Đề Chuẩn hóa."}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Điểm Phần I
            </label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={10}
              value={part1Points}
              onChange={(e) => setPart1Points(Number(e.target.value) || 0)}
              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Điểm Phần II
            </label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={10}
              value={part2Points}
              onChange={(e) => setPart2Points(Number(e.target.value) || 0)}
              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Điểm Phần III
            </label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={10}
              value={part3Points}
              onChange={(e) => setPart3Points(Number(e.target.value) || 0)}
              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Giao cho lớp học
          </div>
          {classrooms.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chưa có lớp học nào. Đề sẽ phát hành theo chế độ Mở qua Mã thi.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {classrooms.map((cls) => {
                const checked = selectedClassroomIds.includes(cls.id);
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() =>
                      setSelectedClassroomIds((prev) =>
                        checked ? prev.filter((id) => id !== cls.id) : [...prev, cls.id],
                      )
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      checked
                        ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                        : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {cls.name} ({cls.students.length} HS)
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={mixQuestion}
              onChange={(e) => setMixQuestion(e.target.checked)}
            />
            <span>Đảo câu hỏi theo phần</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={autoMonitorAntiCheat}
              onChange={(e) => setAutoMonitorAntiCheat(e.target.checked)}
            />
            <span>Giám sát chuyển Tab</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={isTakeTestOnce}
              onChange={(e) => setIsTakeTestOnce(e.target.checked)}
            />
            <span>Chỉ làm 1 lượt</span>
          </label>
        </div>

        <button
          type="submit"
          disabled={!targetExam}
          className="w-full min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ClipboardCheck className="h-4 w-4" />
          <span>Lưu Cấu Hình &amp; Phát Đề Thi</span>
        </button>
      </form>

      {/* Active Assignments List */}
      <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Đợt thi đã phát hành ({assignments.length})
        </h3>
        {assignments.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
            Chưa có đợt giao bài nào. Cấu hình đề thi ở khung bên trái để phát đề.
          </p>
        ) : (
          <div className="space-y-2.5">
            {assignments.map((asg) => (
              <div
                key={asg.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
              >
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {asg.examTitle}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span>Mã thi: <strong className="font-mono text-slate-800 dark:text-slate-200">{asg.shareCode}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{asg.durationMinutes} phút</span>
                  <span aria-hidden="true">·</span>
                  <span>{asg.autoMonitorAntiCheat ? "Có giám sát" : "Tự do"}</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onStartAssignmentExam(asg)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="h-3 w-3" />
                    <span>Vào phòng thi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(asg.shareCode);
                      onNotify(`Đã sao chép mã phòng thi ${asg.shareCode}.`);
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Chép mã</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface EurekaStudentExamPortalProps {
  exam: EurekaExamDocument | null;
  assignment?: EurekaAssignmentConfig;
  classrooms: EurekaClassroom[];
  defaultStudentName: string;
  onSubmitExam: (submission: EurekaStudentSubmission) => void;
  onBackToLibrary: () => void;
}

export const EurekaStudentExamPortalView: React.FC<EurekaStudentExamPortalProps> = ({
  exam,
  assignment,
  classrooms,
  defaultStudentName,
  onSubmitExam,
  onBackToLibrary,
}) => {
  const [studentName, setStudentName] = useState(defaultStudentName || "Học sinh Toán Khai Sáng");
  const [selectedClassId, setSelectedClassId] = useState(classrooms[0]?.id || "");
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [trueFalseAnswers, setTrueFalseAnswers] = useState<
    Record<string, Partial<Record<"a" | "b" | "c" | "d", boolean>>>
  >({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState((assignment?.durationMinutes || exam?.durationMinutes || 90) * 60);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [startedAt] = useState(() => new Date().toISOString());
  const [gradedResult, setGradedResult] = useState<ReturnType<typeof gradeEurekaSubmission> | null>(null);

  useEffect(() => {
    setMcqAnswers({});
    setTrueFalseAnswers({});
    setShortAnswers({});
    setGradedResult(null);
    setTabSwitchCount(0);
    setSecondsLeft((assignment?.durationMinutes || exam?.durationMinutes || 90) * 60);
  }, [exam?.id, assignment?.id]);

  useEffect(() => {
    if (!exam || gradedResult) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [exam, gradedResult]);

  useEffect(() => {
    if (!exam || gradedResult) return;
    const handleVisibility = () => {
      if (document.hidden) {
        setTabSwitchCount((c) => c + 1);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [exam, gradedResult]);

  if (!exam || exam.questions.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
        <Award className="h-10 w-10 mx-auto text-slate-400" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Chưa chọn đề thi cho Phòng thi Trực tuyến
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Vui lòng chọn một đề thi từ Kho Đề Chuẩn hóa và nhấn &quot;Thi thử trực tuyến&quot;.
        </p>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold cursor-pointer"
        >
          Mở Kho Đề Chuẩn
        </button>
      </div>
    );
  }

  const handleSubmit = () => {
    const res = gradeEurekaSubmission({
      exam,
      assignment,
      mcqAnswers,
      trueFalseAnswers,
      shortAnswers,
    });
    setGradedResult(res);
    const totalDur = (assignment?.durationMinutes || exam.durationMinutes || 90) * 60;
    const chosenCls = classrooms.find((c) => c.id === selectedClassId);
    const matchedStudent = chosenCls?.students.find(
      (s) => s.fullName.toLowerCase() === studentName.trim().toLowerCase(),
    );
    const submission: EurekaStudentSubmission = {
      id: `sub-${Date.now()}`,
      assignmentId: assignment?.id || `direct-${exam.id}`,
      examId: exam.id,
      classroomId: chosenCls?.id || "open",
      studentId: matchedStudent?.id || `stu-${Date.now()}`,
      studentName: studentName.trim() || "Thí sinh",
      studentCode: matchedStudent?.studentCode || "TKS01",
      startedAt,
      submittedAt: new Date().toISOString(),
      durationSeconds: Math.max(1, totalDur - secondsLeft),
      tabSwitchCount,
      score10: res.score10,
      part1Score: res.part1Score,
      part2Score: res.part2Score,
      part3Score: res.part3Score,
      correctMcqCount: res.correctMcqCount,
      totalMcqCount: res.totalMcqCount,
      mcqAnswers,
      trueFalseAnswers,
      shortAnswers,
    };
    onSubmitExam(submission);
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  return (
    <div className="space-y-5">
      {/* Top sticky CBT bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
            {exam.title}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              disabled={Boolean(gradedResult)}
              aria-label="Họ tên thí sinh"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100"
            />
            {classrooms.length > 0 && (
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                disabled={Boolean(gradedResult)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs"
              >
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    Lớp {c.name}
                  </option>
                ))}
              </select>
            )}
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
              Chuyển Tab: {tabSwitchCount}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-slate-100">
            <Clock className="h-4 w-4 text-blue-600" />
            <span>
              {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
            </span>
          </div>
          {!gradedResult ? (
            <button
              type="button"
              onClick={handleSubmit}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              Nộp bài &amp; Chấm điểm
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setGradedResult(null);
                setMcqAnswers({});
                setTrueFalseAnswers({});
                setShortAnswers({});
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Làm lại</span>
            </button>
          )}
        </div>
      </div>

      {gradedResult && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              <span>Đã chấm tự động &amp; Lưu vào Bảng điểm</span>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
              {gradedResult.score10.toFixed(2)} / 10 điểm
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              Phần I: {gradedResult.part1Score}đ ({gradedResult.correctMcqCount}/{gradedResult.totalMcqCount} câu) ·
              Phần II: {gradedResult.part2Score}đ · Phần III: {gradedResult.part3Score}đ
            </p>
          </div>
          {tabSwitchCount > 0 && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              <span>Ghi nhận {tabSwitchCount} lần rời màn hình thi</span>
            </div>
          )}
        </div>
      )}

      {/* Questions List */}
      <div className="space-y-4">
        {exam.questions.map((q, idx) => (
          <div
            key={q.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-blue-700 dark:text-blue-400">
                Câu {idx + 1} · {q.partGroupTitle}
              </span>
            </div>
            <div className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
              <MathRenderer text={q.content} />
            </div>
            {q.imageUrls?.map((url, i) => (
              <QuestionImage key={`${q.id}-p-${i}`} src={url} alt={`Hình câu ${idx + 1}`} />
            ))}

            {q.format === "mcq" && q.options && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {q.options.map((opt) => {
                  const chosen = mcqAnswers[q.id] === opt.id;
                  const isCorrect = Boolean(gradedResult && q.correctOptionId === opt.id);
                  const isWrongChosen = Boolean(gradedResult && chosen && q.correctOptionId !== opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(gradedResult)}
                      onClick={() => setMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                      className={`text-left rounded-xl border px-3.5 py-2.5 text-sm transition-colors cursor-pointer ${
                        isCorrect
                          ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40"
                          : isWrongChosen
                            ? "border-rose-500 bg-rose-50 dark:bg-rose-950/40"
                            : chosen
                              ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40"
                              : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <span className="font-bold mr-2">{opt.id}.</span>
                      <MathRenderer text={opt.text} />
                    </button>
                  );
                })}
              </div>
            )}

            {q.format === "true_false" && q.statements && (
              <div className="space-y-2">
                {q.statements.map((st) => {
                  const stuVal = trueFalseAnswers[q.id]?.[st.id];
                  return (
                    <div
                      key={st.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <span className="font-semibold mr-1.5">{st.id})</span>
                        <MathRenderer text={st.text} />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {([true, false] as const).map((flag) => (
                          <button
                            key={String(flag)}
                            type="button"
                            disabled={Boolean(gradedResult)}
                            onClick={() =>
                              setTrueFalseAnswers((prev) => ({
                                ...prev,
                                [q.id]: { ...(prev[q.id] || {}), [st.id]: flag },
                              }))
                            }
                            className={`min-h-[32px] px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                              stuVal === flag
                                ? flag
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-rose-600 bg-rose-600 text-white"
                                : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {flag ? "Đúng" : "Sai"}
                          </button>
                        ))}
                        {gradedResult && (
                          <span className="text-xs font-semibold ml-2 text-slate-500">
                            Đáp án: {st.isTrue ? "Đ" : "S"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {q.format === "short_answer" && (
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  disabled={Boolean(gradedResult)}
                  value={shortAnswers[q.id] || ""}
                  onChange={(e) => setShortAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Nhập đáp số..."
                  className="min-h-[40px] w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
                {gradedResult && (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Đáp án chuẩn: <span className="font-mono">{q.shortAnswerValue || "—"}</span>
                  </span>
                )}
              </div>
            )}

            {gradedResult && q.explanation && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <span className="font-semibold text-slate-900 dark:text-slate-100">Lời giải: </span>
                <MathRenderer text={q.explanation} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

interface EurekaGradebookViewProps {
  classrooms: EurekaClassroom[];
  assignments: EurekaAssignmentConfig[];
  submissions: EurekaStudentSubmission[];
  onUpdateRemark: (submissionId: string, remark: string) => void;
}

export const EurekaGradebookView: React.FC<EurekaGradebookViewProps> = ({
  classrooms,
  assignments,
  submissions,
  onUpdateRemark,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string>("ALL");

  const filteredSubmissions =
    selectedClassId === "ALL"
      ? submissions
      : submissions.filter((s) => s.classroomId === selectedClassId);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Bảng điểm &amp; Phân tích 3 phần ({filteredSubmissions.length} bài nộp)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tự động đồng bộ điểm sang Sổ Liên Lạc Phụ huynh theo mã học sinh
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">Tất cả lớp học</option>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                Lớp {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={filteredSubmissions.length === 0}
            onClick={() => {
              const cls = classrooms.find((c) => c.id === selectedClassId) || {
                id: "all",
                azotaClassroomId: 0,
                hashId: "ALL",
                name: "TongHop",
                schoolYear: "2025-2026",
                gradeLevel: 12 as const,
                groupName: "Toán",
                allowFreeChooseName: true,
                showMarkTableToStudent: true,
                allowSelfRegister: false,
                students: [],
                createdAt: new Date().toISOString(),
              };
              exportEurekaGradebookToCsv({
                classroom: cls,
                assignment: assignments[0],
                submissions: filteredSubmissions,
              });
            }}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất CSV</span>
          </button>
        </div>
      </div>

      {filteredSubmissions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Chưa có bài nộp nào. Kết quả thi từ Phòng thi Trực tuyến sẽ hiển thị tại đây.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-2">Mã HS</th>
                <th className="py-2.5 px-2">Học sinh</th>
                <th className="py-2.5 px-2 text-right">Tổng (10)</th>
                <th className="py-2.5 px-2 text-right">Phần I</th>
                <th className="py-2.5 px-2 text-right">Phần II</th>
                <th className="py-2.5 px-2 text-right">Phần III</th>
                <th className="py-2.5 px-2 text-right">Chuyển Tab</th>
                <th className="py-2.5 px-2">Nhận xét GV</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredSubmissions.map((sub) => (
                <tr key={sub.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    {sub.studentCode}
                  </td>
                  <td className="py-2.5 px-2 font-medium text-slate-900 dark:text-slate-100">
                    {sub.studentName}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                    {sub.score10.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs">
                    {sub.part1Score.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs">
                    {sub.part2Score.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs">
                    {sub.part3Score.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs">
                    {sub.tabSwitchCount}
                  </td>
                  <td className="py-2.5 px-2">
                    <input
                      type="text"
                      value={sub.teacherRemark || ""}
                      onChange={(e) => onUpdateRemark(sub.id, e.target.value)}
                      placeholder="Nhập nhận xét..."
                      className="w-full min-w-[180px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1 text-xs"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
