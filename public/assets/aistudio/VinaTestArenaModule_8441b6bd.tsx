"use client";

import React, { useMemo, useState } from "react";
import {
  analyzeMicroSkillWarehouse,
  buildCustomMatrixExam,
  buildSocraticRagTutorPrompt,
  downloadExamAsWordFile,
  mergeVinaTestLibrary,
  openExamPrintablePdfWindow,
  parseRawExamTextToQuestions,
} from "./vinatest-importer";
import seedDataRaw from "./vinatest-seed-data.json";
import type {
  ClassroomItem,
  ExamAttemptRecord,
  MultipleChoiceQuestion,
  PracticeExecutionMode,
  QuestionKind,
  UserRoleMode,
  VinaTestDataLibrary,
} from "./vinatest-types";

const initialLibrary = seedDataRaw as unknown as VinaTestDataLibrary;

export interface VinaTestArenaProps {
  /** Thông tin user lấy từ Firebase Auth của toankhaisang.app (nếu đã đăng nhập) */
  currentUser?: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null;
  /** Callback tùy chọn nếu muốn gọi Gemini AI giải thích sâu trong toankhaisang.app */
  onAskAiTutor?: (question: MultipleChoiceQuestion) => Promise<string>;
}

/**
 * Điểm lũy tiến chuẩn Bộ GD&ĐT (2025-2026) cho Câu hỏi Đúng/Sai 4 mệnh đề (Phần II):
 * 1 ý đúng = 0.1đ | 2 ý đúng = 0.25đ | 3 ý đúng = 0.5đ | 4 ý đúng = 1.0đ
 */
function calcTrueFalseProgressivePoints(correctStatements: number): number {
  if (correctStatements >= 4) return 1.0;
  if (correctStatements === 3) return 0.5;
  if (correctStatements === 2) return 0.25;
  if (correctStatements === 1) return 0.1;
  return 0;
}

export default function VinaTestArenaModule({ currentUser, onAskAiTutor }: VinaTestArenaProps) {
  const [library, setLibrary] = useState<VinaTestDataLibrary>(initialLibrary);
  const [role, setRole] = useState<UserRoleMode>("student");
  const [stars, setStars] = useState<number>(initialLibrary.starRules.initialStars);
  const [activeNav, setActiveNav] = useState<
    "tracks" | "pvp" | "analytics" | "classrooms" | "history"
  >("tracks");

  // Community vs Personal Stats widget tab (học từ dolthpt.vn)
  const [statsTab, setStatsTab] = useState<"community" | "personal">("community");

  // Track & Subject selection state
  const [selectedTrackId, setSelectedTrackId] = useState<string>("track-y-khoa");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("math");
  const [selectedMode, setSelectedMode] = useState<
    "overview" | "topic" | "mock_exam" | "pvp_battle"
  >("overview");
  const [executionMode, setExecutionMode] = useState<PracticeExecutionMode>("chill_step");

  // Quiz / Exam session state (Hỗ trợ cả 3 Phần: MCQ, Đúng/Sai 4 ý, Trả lời ngắn)
  const [pvpFilterKind, setPvpFilterKind] = useState<"all" | QuestionKind>("theory");
  const [activeQuestions, setActiveQuestions] = useState<MultipleChoiceQuestion[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, Record<string, boolean>>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Record<string, boolean>>({});
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Record<string, boolean>>({});
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [aiExplanations, setAiExplanations] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<ExamAttemptRecord[]>([]);

  // In-Exam CBT Tools (Máy tính khoa học ảo + Bảng Nháp học từ dolthpt.vn)
  const [showCalculator, setShowCalculator] = useState<boolean>(false);
  const [calcExpr, setCalcExpr] = useState<string>("");
  const [calcResult, setCalcResult] = useState<string>("0");
  const [showScratchpad, setShowScratchpad] = useState<boolean>(false);
  const [scratchpadText, setScratchpadText] = useState<string>("");

  // Classroom & Anonymous Q&A state
  const [classSearch, setClassSearch] = useState<string>("");
  const [activeClassId, setActiveClassId] = useState<string>(initialLibrary.classrooms[0]?.id || "");
  const [newQuestionText, setNewQuestionText] = useState<string>("");
  const [postAnonymously, setPostAnonymously] = useState<boolean>(true);
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});

  // Teacher Import / Upload & Custom Matrix Exam Builder state
  const [rawPasteText, setRawPasteText] = useState<string>("");
  const [importNotice, setImportNotice] = useState<string>("");
  const [showStarRulesModal, setShowStarRulesModal] = useState<boolean>(false);
  const [matrixGrade, setMatrixGrade] = useState<string>("");
  const [matrixChapterKw, setMatrixChapterKw] = useState<string>("");
  const [matrixMcqCount, setMatrixMcqCount] = useState<number>(12);
  const [matrixTfCount, setMatrixTfCount] = useState<number>(4);
  const [matrixSaCount, setMatrixSaCount] = useState<number>(6);

  const referralCode =
    currentUser?.phoneNumber ||
    currentUser?.uid?.slice(0, 10).toUpperCase() ||
    "0368937458";
  const displayName = currentUser?.displayName || "Học viên Khai Sáng";
  const studyGoal = library.defaultStudyGoal || {
    targetExamName: "Kỳ thi Tốt nghiệp THPT & ĐGNL 2027",
    targetExamDate: "2027-06-11",
    targetBlock: "A00 / B00",
    targetScore: 9.0,
    currentStreakDays: 3,
    bestStreakDays: 14,
  };

  const daysUntilExam = useMemo(() => {
    const diff = new Date(studyGoal.targetExamDate).getTime() - Date.now();
    return Math.max(1, Math.ceil(diff / (86400 * 1000)));
  }, [studyGoal.targetExamDate]);

  const currentTrack = useMemo(
    () => library.tracks.find((t) => t.id === selectedTrackId) || library.tracks[0],
    [library.tracks, selectedTrackId],
  );

  const trackSubjects = useMemo(
    () => library.subjects.filter((s) => currentTrack?.subjects.includes(s.id)),
    [library.subjects, currentTrack],
  );

  const currentSubject = useMemo(
    () =>
      trackSubjects.find((s) => s.id === selectedSubjectId) ||
      trackSubjects[0] ||
      library.subjects[0],
    [trackSubjects, selectedSubjectId, library.subjects],
  );

  const microSkillStats = useMemo(
    () => analyzeMicroSkillWarehouse(library.questions, currentSubject.id),
    [library.questions, currentSubject.id],
  );

  const activeClassroom: ClassroomItem | undefined = useMemo(
    () => library.classrooms.find((c) => c.id === activeClassId) || library.classrooms[0],
    [library.classrooms, activeClassId],
  );

  const filteredClassrooms = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return library.classrooms;
    return library.classrooms.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.subjects.some((s) => s.toLowerCase().includes(q)),
    );
  }, [library.classrooms, classSearch]);

  // Evaluate Scientific Calculator expression safely
  function evaluateCalculator() {
    try {
      const sanitized = calcExpr
        .replace(/π/g, String(Math.PI))
        .replace(/sqrt\(/g, "Math.sqrt(")
        .replace(/sin\(/g, "Math.sin(")
        .replace(/cos\(/g, "Math.cos(")
        .replace(/log\(/g, "Math.log10(")
        .replace(/ln\(/g, "Math.log(")
        .replace(/\^/g, "**");
      if (!/^[0-9+\-*/().\sMathsqrtincologPI*]+$/.test(sanitized)) {
        setCalcResult("Lỗi cú pháp");
        return;
      }
      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${sanitized})`)();
      setCalcResult(Number.isFinite(val) ? String(Number(val.toFixed(6))) : "Lỗi");
    } catch {
      setCalcResult("Lỗi");
    }
  }

  // Start a Practice / Mock Exam / PvP 5-question session
  function startSession(
    mode: "topic" | "mock_exam" | "pvp_battle",
    execMode: PracticeExecutionMode = "chill_step",
    filterKind: "all" | QuestionKind = "all",
  ) {
    let pool = library.questions.filter((q) => q.subjectId === currentSubject.id);
    if (pool.length === 0) pool = library.questions;
    if (mode === "pvp_battle" && filterKind !== "all") {
      const byKind = pool.filter((q) => q.questionType === filterKind);
      if (byKind.length > 0) pool = byKind;
    }
    const count = mode === "pvp_battle" ? 5 : pool.length;
    setActiveQuestions(pool.slice(0, count));
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setExecutionMode(execMode);
    setSelectedMode(mode);
  }

  // Compute score of a single question across all 3 formats (MCQ, True/False 4 statements, Short Answer)
  function scoreQuestion(q: MultipleChoiceQuestion): number {
    const fmt = q.format || "mcq";
    if (fmt === "true_false" && q.statements) {
      const pickedMap = tfAnswers[q.id] || {};
      let correctStmts = 0;
      for (const st of q.statements) {
        if (pickedMap[st.id] === st.isTrue) correctStmts++;
      }
      return calcTrueFalseProgressivePoints(correctStmts);
    }
    if (fmt === "short_answer") {
      const userVal = (shortAnswers[q.id] || "").trim().replace(",", ".");
      const targetVal = (q.shortAnswerValue || "").trim().replace(",", ".");
      return userVal !== "" && userVal === targetVal ? 1.0 : 0;
    }
    return userAnswers[q.id] === q.correctOptionId ? 1.0 : 0;
  }

  function submitSession() {
    if (activeQuestions.length === 0 || isSubmitted) return;
    let totalPointsEarned = 0;
    for (const q of activeQuestions) {
      totalPointsEarned += scoreQuestion(q);
    }
    const score10 = Number(((totalPointsEarned / activeQuestions.length) * 10).toFixed(1));
    let earned = 0;
    if (selectedMode === "pvp_battle") {
      earned = score10 >= 8 ? library.starRules.pvpBattleRewards.winnerStars : 1;
    } else if (selectedMode === "mock_exam") {
      const tier = library.starRules.mockExamRewards.find(
        (r) => score10 >= r.minScore && score10 <= r.maxScore,
      );
      earned = tier ? tier.stars : 0;
    } else {
      earned = score10 >= 7 ? 2 : 1;
    }

    setStars((prev) => prev + earned);
    setIsSubmitted(true);
    setHistory((prev) => [
      {
        id: `att-${Date.now()}`,
        mode: selectedMode === "overview" ? "topic" : selectedMode,
        executionMode,
        title:
          selectedMode === "pvp_battle"
            ? `Thách đấu 5 câu (${currentSubject.name})`
            : selectedMode === "mock_exam"
              ? `Thi thử THPT 2026 (${currentSubject.name})`
              : `Luyện chuyên đề (${currentSubject.name})`,
        subjectId: currentSubject.id,
        totalQuestions: activeQuestions.length,
        correctCount: Math.round(totalPointsEarned * 10) / 10,
        score10,
        starsEarned: earned,
        durationSeconds: 180,
        completedAt: new Date().toLocaleString("vi-VN"),
      },
      ...prev,
    ]);
  }

  function handleReportQuestionError(questionId: string) {
    setLibrary((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, reportedError: true } : q,
      ),
    }));
  }

  async function handleAskAi(q: MultipleChoiceQuestion) {
    const ragPrompt = buildSocraticRagTutorPrompt(q, userAnswers[q.id] || shortAnswers[q.id]);
    if (onAskAiTutor) {
      setAiExplanations((prev) => ({
        ...prev,
        [q.id]: "⏳ Gia sư AI Socratic (RAG) đang phân tích từng bước...",
      }));
      const ans = await onAskAiTutor(q);
      setAiExplanations((prev) => ({ ...prev, [q.id]: ans }));
      return;
    }
    setAiExplanations((prev) => ({
      ...prev,
      [q.id]: `💡 [Socratic RAG · ${q.grade || "GRADE_12"} · Dạng: ${q.questionCategory || q.topic || "Trọng tâm"}] (1) Xác định từ khóa giả thiết; (2) Áp dụng định lý của bài "${q.topic || currentSubject.name}"; (3) Kiểm tra bẫy phương án nhiễu. (${ragPrompt.slice(0, 140)}...)`,
    }));
  }

  function startCustomMatrixSession(categoryKw?: string) {
    const customQs = buildCustomMatrixExam(library.questions, {
      subjectId: currentSubject.id,
      grade: matrixGrade || undefined,
      chapterKeyword: matrixChapterKw || undefined,
      categoryKeyword: categoryKw || undefined,
      part1McqCount: matrixMcqCount,
      part2TrueFalseCount: matrixTfCount,
      part3ShortAnswerCount: matrixSaCount,
    });
    if (customQs.length === 0) return;
    setActiveQuestions(customQs);
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setExecutionMode("chill_step");
    setSelectedMode("mock_exam");
    setActiveNav("tracks");
  }

  function handlePostClassroomQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!newQuestionText.trim() || !activeClassroom) return;
    const newDisc = {
      id: `disc-${Date.now()}`,
      isAnonymous: postAnonymously,
      authorAlias: postAnonymously ? "Chế độ ẩn danh" : displayName,
      content: newQuestionText.trim(),
      createdAt: new Date().toLocaleString("vi-VN"),
      comments: [],
    };
    setLibrary((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === activeClassroom.id
          ? { ...c, discussions: [newDisc, ...c.discussions] }
          : c,
      ),
    }));
    setNewQuestionText("");
  }

  function handleAddComment(discussionId: string) {
    const text = (replyTexts[discussionId] || "").trim();
    if (!text || !activeClassroom) return;
    setLibrary((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === activeClassroom.id
          ? {
              ...c,
              discussions: c.discussions.map((d) =>
                d.id === discussionId
                  ? {
                      ...d,
                      comments: [
                        ...d.comments,
                        {
                          id: `cm-${Date.now()}`,
                          authorName:
                            role === "teacher" ? `${displayName} (Giáo viên)` : displayName,
                          isTeacher: role === "teacher",
                          content: text,
                        },
                      ],
                    }
                  : d,
              ),
            }
          : c,
      ),
    }));
    setReplyTexts((prev) => ({ ...prev, [discussionId]: "" }));
  }

  function handleImportRawText(e: React.FormEvent) {
    e.preventDefault();
    if (!rawPasteText.trim()) return;
    try {
      if (rawPasteText.trim().startsWith("{")) {
        const parsedJson = JSON.parse(rawPasteText);
        const res = mergeVinaTestLibrary(library, parsedJson);
        setLibrary(res.merged);
        setImportNotice(
          `✓ Đã nạp thành công ${res.addedQuestions} câu hỏi và ${res.addedDocs} đề thi từ JSON!`,
        );
      } else {
        const parsedQs = parseRawExamTextToQuestions(rawPasteText, {
          subjectId: currentSubject.id,
          topicId: currentSubject.topics[0]?.id || "general",
          trackIds: [currentTrack.id],
        });
        if (parsedQs.length === 0) {
          setImportNotice(
            "⚠️ Không tìm thấy câu hỏi đúng định dạng (Câu 1: ... A. ... B. ... C. ... D. ... Đáp án: A).",
          );
          return;
        }
        setLibrary((prev) => ({
          ...prev,
          questions: [...parsedQs, ...prev.questions],
        }));
        setImportNotice(
          `✓ Đã bóc tách và nạp thành công ${parsedQs.length} câu hỏi trắc nghiệm mới vào môn ${currentSubject.name}!`,
        );
      }
      setRawPasteText("");
    } catch (err) {
      setImportNotice(`⚠️ Lỗi định dạng dữ liệu: ${(err as Error).message}`);
    }
  }

  const avgMyScore =
    history.length > 0
      ? Number((history.reduce((s, h) => s + h.score10, 0) / history.length).toFixed(1))
      : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-900">
      {/* =====================================================================
          1. TOP GAMIFIED COMMAND BAR (Hợp nhất NK-VinaTest + DOL THPT Streak)
         ===================================================================== */}
      <div className="rounded-3xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* User Identity + Stars + Streak + Countdown + Referral Code */}
          <div className="flex items-center gap-3.5">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/20 text-xl font-extrabold backdrop-blur-xs">
              KS
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold">{displayName}</h2>
                <button
                  type="button"
                  onClick={() => setShowStarRulesModal(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-0.5 text-xs font-extrabold text-slate-950 shadow-xs hover:bg-amber-300 cursor-pointer"
                >
                  <span>⭐ {stars} sao</span>
                </button>
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/90 px-2.5 py-0.5 text-xs font-extrabold text-white">
                  🔥 Streak: {studyGoal.currentStreakDays} ngày
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold text-blue-100">
                  ⏳ Còn {daysUntilExam} ngày tới kỳ thi
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-blue-100">
                <span className="font-mono font-semibold">Mã GT: {referralCode}</span>
                <button
                  type="button"
                  onClick={() => setShowStarRulesModal(true)}
                  className="rounded-full border border-white/30 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-white/20 cursor-pointer"
                >
                  🎁 GT bạn nhận được gì?
                </button>
              </div>
            </div>
          </div>

          {/* 1-Click Role Switcher: Giáo viên 🔄 Học sinh */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-2xl bg-black/25 p-1 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => setRole("student")}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                  role === "student"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-blue-100 hover:text-white"
                }`}
              >
                👨‍🎓 Phần học sinh
              </button>
              <button
                type="button"
                onClick={() => setRole("teacher")}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                  role === "teacher"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-blue-100 hover:text-white"
                }`}
              >
                👨‍🏫 Phần giáo viên (Kho đề PDF/Word)
              </button>
            </div>
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/15 pt-3 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setActiveNav("tracks");
              setSelectedMode("overview");
            }}
            className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "tracks"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            🎯 Kho đề &amp; Lộ trình ({library.tracks.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveNav("pvp");
              startSession("pvp_battle", "pvp_5q", pvpFilterKind);
            }}
            className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "pvp"
                ? "bg-amber-400 text-slate-950"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            🏅 Thách đấu nhận sao (5 câu)
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("analytics")}
            className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "analytics"
                ? "bg-emerald-400 text-slate-950"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            📊 Quản lý luyện tập &amp; Bản đồ Mạnh/Yếu
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("classrooms")}
            className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "classrooms"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            🏫 Lớp học &amp; Hỏi đáp ẩn danh ({library.classrooms.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("history")}
            className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "history"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            📜 Lịch sử thi ({history.length})
          </button>
        </div>
      </div>

      {/* Modal: Quy tắc tính sao & Giới thiệu bạn bè */}
      {showStarRulesModal && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-5 text-xs space-y-3 shadow-sm">
          <div className="flex items-center justify-between border-b border-amber-200 pb-2">
            <h3 className="text-sm font-extrabold text-amber-950">
              ⭐ Quy tắc tính Sao &amp; Quyền lợi Mã giới thiệu ({referralCode})
            </h3>
            <button
              type="button"
              onClick={() => setShowStarRulesModal(false)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 cursor-pointer"
            >
              Đóng ✕
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-white p-3.5 border border-amber-200">
              <div className="font-bold text-amber-900 mb-1.5">
                1. Thưởng Sao khi Thi thử đề THPT &amp; Thách đấu:
              </div>
              <ul className="space-y-1 text-slate-700">
                {library.starRules.mockExamRewards.map((r) => (
                  <li key={r.badge}>
                    • Điểm từ <strong>{r.minScore} – {r.maxScore}</strong> ({r.badge}): Nhận{" "}
                    <strong>+{r.stars} ⭐</strong>
                  </li>
                ))}
                <li>
                  • Thắng phòng <strong>Thách đấu nhận sao (5 câu)</strong>: Nhận{" "}
                  <strong>+{library.starRules.pvpBattleRewards.winnerStars} ⭐</strong>
                </li>
              </ul>
            </div>
            <div className="rounded-xl bg-white p-3.5 border border-amber-200">
              <div className="font-bold text-amber-900 mb-1.5">2. Giới thiệu bạn bè nhận được gì?</div>
              <p className="text-slate-700 leading-relaxed">
                Khi bạn bè nhập Mã giới thiệu <strong>{referralCode}</strong> của bạn, cả hai đều nhận
                ngay <strong>+{library.starRules.referralRewardStars} ⭐</strong> để mở khóa kho đề
                thi VIP và phòng luyện thi chuyên sâu!
              </p>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2. PHẦN GIÁO VIÊN: KHO ĐỀ PDF / WORD (CÓ ĐIỂM TB CỘNG ĐỒNG) & IMPORT ĐỀ
         ===================================================================== */}
      {role === "teacher" && (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            {/* Kho đề PDF & Word + Benchmark Cộng đồng kiểu DOL THPT */}
            <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b pb-2.5">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    📚 Kho Đề Thi Chuẩn (Tải đề file PDF &amp; File Word)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Tải file PDF để in phát trên lớp, file Word (.docx) để chỉnh sửa hoặc giao thi thử trực tuyến.
                  </p>
                </div>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">
                  {library.documentRepository.length} bộ đề
                </span>
              </div>

              <div className="space-y-2.5">
                {library.documentRepository.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-slate-200 p-3.5 transition hover:border-blue-400 space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      <span className="rounded bg-blue-100 px-2 py-0.5 text-blue-800">
                        {doc.sourceType || "Thi thử Sở/Trường"}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        Năm {doc.year || 2026}
                      </span>
                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-emerald-800">
                        Điểm TB cộng đồng: {doc.communityAvgScore ?? 6.5}/10
                      </span>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">
                        {(doc.communityAttempts ?? 12500).toLocaleString("vi-VN")} lượt làm
                      </span>
                    </div>
                    <div className="font-bold text-sm text-slate-900">{doc.title}</div>
                    <div className="text-xs text-slate-500">
                      Biên soạn: <strong>{doc.authorName}</strong> · {doc.questionCount} câu ·{" "}
                      {doc.durationMinutes} phút · 📥 {doc.downloads} lượt tải
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          openExamPrintablePdfWindow(
                            doc.title,
                            library.questions.filter((q) => q.subjectId === doc.subjectId),
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                      >
                        📄 Tải / In đề file PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadExamAsWordFile(
                            doc.title,
                            library.questions.filter((q) => q.subjectId === doc.subjectId),
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50 border border-blue-200 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        📝 Tải đề file Word (.doc)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRole("student");
                          setActiveNav("tracks");
                          startSession("mock_exam", "chill_step");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        🌿 Luyện từng câu (Chill)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRole("student");
                          setActiveNav("tracks");
                          startSession("mock_exam", "serious_timed");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                      >
                        🔥 Thi nghiêm túc ({doc.durationMinutes}p)
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Đóng góp đề thi & Bóc tách câu hỏi tự động */}
            <form
              onSubmit={handleImportRawText}
              className="rounded-2xl border bg-white p-5 shadow-xs space-y-3"
            >
              <div className="border-b pb-2.5">
                <h3 className="text-base font-extrabold text-slate-900">
                  📤 Đóng góp Đề thi &amp; Import Ngân hàng Câu hỏi
                </h3>
                <p className="text-xs text-slate-500">
                  Dán nội dung đề thi từ file Word/PDF hoặc chuỗi JSON thư viện để nạp thẳng vào Ngân hàng câu hỏi.
                </p>
              </div>

              {importNotice && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">
                  {importNotice}
                </div>
              )}

              <textarea
                rows={7}
                value={rawPasteText}
                onChange={(e) => setRawPasteText(e.target.value)}
                placeholder={`Dán câu hỏi theo mẫu:\nCâu 1: Đạo hàm của hàm số $y = x^2$ là:\nA. $2x$\nB. $x$\nC. $2$\nD. $x^2$\nĐáp án: A\nGiải thích: Áp dụng công thức $(x^n)' = n.x^{n-1}$.`}
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs focus:border-blue-600 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Tự động nhận diện câu hỏi <strong>Lý thuyết</strong> vs <strong>Tính toán</strong> &amp; công thức LaTeX.
                </span>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  + Nạp vào Ngân hàng Đề ({currentSubject.name})
                </button>
              </div>
            </form>
          </div>

          {/* Trình Tạo Đề Theo Ma Trận 3 Phần Từ Kho Dữ Liệu Chuyên Sâu (Next-Gen Feature cho Giáo viên) */}
          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 pb-2.5">
              <div>
                <h3 className="text-base font-extrabold text-indigo-950">
                  ⚡ Trình Rút Đề Theo Ma Trận 3 Phần &amp; Xuất File Word / PDF ({library.questions.length} câu đã nạp · Danh mục 2.067 đề)
                </h3>
                <p className="text-xs text-slate-600">
                  Lọc theo Khối lớp (GRADE_10/11/12), Chương, Dạng toán vi mô và tùy chỉnh số câu Phần I, Phần II, Phần III để sinh đề thi trực tuyến hoặc xuất ngay ra file Word (.doc) / PDF in ấn.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const qs = buildCustomMatrixExam(library.questions, {
                      subjectId: currentSubject.id,
                      grade: matrixGrade || undefined,
                      chapterKeyword: matrixChapterKw || undefined,
                      part1McqCount: matrixMcqCount,
                      part2TrueFalseCount: matrixTfCount,
                      part3ShortAnswerCount: matrixSaCount,
                    });
                    downloadExamAsWordFile(
                      `Đề Ma Trận ${currentSubject.name} - Toán Khai Sáng`,
                      qs,
                      true,
                    );
                  }}
                  className="rounded-xl border border-blue-300 bg-white px-3 py-2 text-xs font-extrabold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  📝 Xuất đề này ra Word (.doc)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const qs = buildCustomMatrixExam(library.questions, {
                      subjectId: currentSubject.id,
                      grade: matrixGrade || undefined,
                      chapterKeyword: matrixChapterKw || undefined,
                      part1McqCount: matrixMcqCount,
                      part2TrueFalseCount: matrixTfCount,
                      part3ShortAnswerCount: matrixSaCount,
                    });
                    openExamPrintablePdfWindow(
                      `Đề Ma Trận ${currentSubject.name} - Toán Khai Sáng`,
                      qs,
                      true,
                    );
                  }}
                  className="rounded-xl border border-red-300 bg-white px-3 py-2 text-xs font-extrabold text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  📄 In / Xuất PDF đề này
                </button>
                <button
                  type="button"
                  onClick={() => startCustomMatrixSession()}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
                >
                  ▶️ Mở phòng thi đề này
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-5 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-700">Khối lớp kiến thức</label>
                <select
                  value={matrixGrade}
                  onChange={(e) => setMatrixGrade(e.target.value)}
                  className="w-full rounded-xl border bg-white px-3 py-2"
                >
                  <option value="">Tất cả (Lớp 10 + 11 + 12)</option>
                  <option value="GRADE_12">Chỉ kiến thức Lớp 12</option>
                  <option value="GRADE_11">Chỉ kiến thức Lớp 11</option>
                  <option value="GRADE_10">Chỉ kiến thức Lớp 10</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Từ khóa Chương / Dạng toán</label>
                <input
                  value={matrixChapterKw}
                  onChange={(e) => setMatrixChapterKw(e.target.value)}
                  placeholder="VD: nguyên hàm, tọa độ, xác suất..."
                  className="w-full rounded-xl border bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Số câu Phần I (MCQ)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={matrixMcqCount}
                  onChange={(e) => setMatrixMcqCount(Number(e.target.value) || 12)}
                  className="w-full rounded-xl border bg-white px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Số câu Phần II (Đúng/Sai)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={matrixTfCount}
                  onChange={(e) => setMatrixTfCount(Number(e.target.value) || 4)}
                  className="w-full rounded-xl border bg-white px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Số câu Phần III (Trả lời ngắn)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={matrixSaCount}
                  onChange={(e) => setMatrixSaCount(Number(e.target.value) || 6)}
                  className="w-full rounded-xl border bg-white px-3 py-2 font-bold"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          3. PHẦN HỌC SINH: WIDGET CỘNG ĐỒNG VS CỦA BẠN + 4 LỘ TRÌNH + DUAL-MODE
         ===================================================================== */}
      {activeNav === "tracks" && (
        <div className="space-y-5">
          {/* DOL THPT Dual-Tab Stats Widget: Cộng đồng vs Của bạn */}
          <div className="rounded-2xl border bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase text-slate-700">
                  📈 Thống kê Luyện tập môn {currentSubject.name}:
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  🟢 30+ học viên đang luyện hôm nay
                </span>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setStatsTab("community")}
                  className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                    statsTab === "community" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600"
                  }`}
                >
                  🌐 Cộng đồng
                </button>
                <button
                  type="button"
                  onClick={() => setStatsTab("personal")}
                  className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                    statsTab === "personal" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600"
                  }`}
                >
                  👤 Của bạn
                </button>
              </div>
            </div>

            {statsTab === "community" ? (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-center">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-blue-700">
                    {(currentSubject.communityAttempts ?? 329255).toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Lượt làm bài toàn quốc</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-indigo-700">
                    {(currentSubject.communityMinutes ?? 5326636).toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Phút luyện tập tích lũy</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-emerald-700">2.060+</div>
                  <div className="text-[11px] text-slate-500">Đề chuẩn Ma trận 3 Phần</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-amber-700">6.8 / 10</div>
                  <div className="text-[11px] text-slate-500">Điểm TB cộng đồng</div>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-center">
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-blue-700">{avgMyScore} / 10</div>
                  <div className="text-[11px] text-slate-600">Điểm TB của bạn</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-indigo-700">{history.length}</div>
                  <div className="text-[11px] text-slate-600">Bài bạn đã hoàn thành</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-emerald-700">
                    {studyGoal.targetScore} / 10
                  </div>
                  <div className="text-[11px] text-slate-600">Mục tiêu đã đặt</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-orange-600">
                    🔥 {studyGoal.currentStreakDays} ngày
                  </div>
                  <div className="text-[11px] text-slate-600">Chuỗi ngày học liên tiếp</div>
                </div>
              </div>
            )}
          </div>

          {/* 4 Track Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {library.tracks.map((tr) => {
              const active = tr.id === currentTrack.id;
              return (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => {
                    setSelectedTrackId(tr.id);
                    setSelectedSubjectId(tr.subjects[0] || "math");
                    setSelectedMode("overview");
                  }}
                  className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition cursor-pointer ${
                    active
                      ? "border-blue-600 bg-blue-50/70 shadow-sm ring-2 ring-blue-600/20"
                      : "bg-white hover:border-blue-300"
                  }`}
                >
                  <div>
                    <span className="inline-block rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-extrabold text-blue-800">
                      Khối Lớp {tr.gradeLevel}
                    </span>
                    <h3 className="mt-2 text-base font-extrabold text-slate-900">{tr.title}</h3>
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">{tr.subtitle}</p>
                  </div>
                  <div className="mt-3 text-xs font-bold text-blue-700">
                    {tr.subjects.length} môn trọng tâm →
                  </div>
                </button>
              );
            })}
          </div>

          {/* Subject Selector Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase text-slate-500">Chọn môn học:</span>
              {trackSubjects.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    setSelectedSubjectId(sub.id);
                    setSelectedMode("overview");
                  }}
                  className={`rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                    currentSubject.id === sub.id
                      ? "bg-blue-600 text-white shadow-xs"
                      : "border bg-slate-50 text-slate-700 hover:border-blue-400"
                  }`}
                >
                  {sub.name}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setActiveNav("analytics")}
              className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
            >
              📊 Xem Bản đồ Điểm Mạnh / Điểm Yếu môn {currentSubject.name} →
            </button>
          </div>

          {/* 3 Assessment Mode Cards (Hợp nhất NK-VinaTest + Dual-Mode DOL THPT) */}
          {selectedMode === "overview" && (
            <div className="grid gap-4 md:grid-cols-3">
              {/* Mode 1: Vừa học vừa chill (Socratic Từng Câu) */}
              <div className="flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs space-y-4">
                <div>
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
                    Chế độ 1 · Vừa học vừa chill 🌿
                  </span>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    ✍️ Luyện từng câu &amp; Xem giải thích 4 bước
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Không áp lực thời gian. Làm từng câu 1, bấm <strong>Check đáp án</strong> để xem ngay lời giải 4 bước trực quan (📃 Dữ kiện → ❓ Dạng toán → 🔎 Cách làm → ⚠️ Bẫy).
                  </p>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
                    {currentSubject.topics.slice(0, 4).map((tp) => (
                      <li key={tp.id} className="truncate">
                        • {tp.title}{" "}
                        <span className="text-slate-400">({tp.questionCount} câu)</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => startSession("topic", "chill_step")}
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  🌿 Bắt đầu &quot;Vừa học vừa chill&quot; →
                </button>
              </div>

              {/* Mode 2: Học thi nghiêm túc (Ma trận 3 phần 2025-2026) */}
              <div className="flex flex-col justify-between rounded-2xl border-2 border-blue-200 bg-white p-5 shadow-xs space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-extrabold text-blue-800">
                      Chế độ 2 · Học thi nghiêm túc 🔥
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStarRulesModal(true)}
                      className="text-xs font-bold text-amber-600 hover:underline cursor-pointer"
                    >
                      Quy tắc tính sao ⭐
                    </button>
                  </div>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    📋 Phòng Thi Thử THPT (Ma trận 3 Phần)
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Mô phỏng 100% phòng thi máy CBT: Có <strong>Máy tính Casio ảo</strong>, <strong>Bảng Nháp</strong>, đủ 3 phần (Trắc nghiệm 4 lựa chọn + Đúng/Sai 4 ý a-b-c-d + Trả lời ngắn). Làm hết bài mới xem đáp án!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startSession("mock_exam", "serious_timed")}
                  className="w-full rounded-xl bg-blue-600 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  🔥 Vào phòng Thi nghiêm túc →
                </button>
              </div>

              {/* Mode 3: Thi đấu nhận sao */}
              <div className="flex flex-col justify-between rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-50/50 to-white p-5 shadow-xs space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-extrabold text-amber-900">
                      Chế độ 3 · PvP 5 câu
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStarRulesModal(true)}
                      className="text-xs font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      Quy tắc tính sao ⭐
                    </button>
                  </div>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    🏆 Thi đấu nhận sao (5 câu ngắn)
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Vào phòng thi nhanh 5 câu. Đặc biệt: Cho phép tách riêng{" "}
                    <strong>Chỉ ôn Lý thuyết</strong> để không bị mất điểm vì câu tính toán dài!
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs">
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        checked={pvpFilterKind === "theory"}
                        onChange={() => setPvpFilterKind("theory")}
                      />
                      <span>⚡ Chỉ câu hỏi Lý thuyết (Phản xạ nhanh)</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        checked={pvpFilterKind === "all"}
                        onChange={() => setPvpFilterKind("all")}
                      />
                      <span>🧮 Tổng hợp Lý thuyết + Bài tập tính toán</span>
                    </label>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startSession("pvp_battle", "pvp_5q", pvpFilterKind)}
                  className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  ⚔️ Vào phòng Thách đấu 5 câu →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          4. PHÒNG THI CBT TƯƠNG TÁC (Hỗ trợ 3 Dạng câu hỏi + Máy tính Casio + Bảng Nháp)
         ===================================================================== */}
      {((activeNav === "tracks" && selectedMode !== "overview") || activeNav === "pvp") && (
        <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-5">
          {/* Top CBT Exam Toolbar (Học từ dolthpt.vn) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase text-blue-600">
                  {currentTrack.title} · Môn {currentSubject.name}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    executionMode === "chill_step"
                      ? "bg-emerald-100 text-emerald-800"
                      : executionMode === "serious_timed"
                        ? "bg-red-100 text-red-800"
                        : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {executionMode === "chill_step"
                    ? "🌿 Chế độ: Vừa học vừa chill (Check đáp án từng câu)"
                    : executionMode === "serious_timed"
                      ? "🔥 Chế độ: Học thi nghiêm túc (90:00)"
                      : "⚔️ Chế độ: Thách đấu 5 câu"}
                </span>
              </div>
              <h3 className="mt-1 text-lg font-extrabold text-slate-900">
                {selectedMode === "pvp_battle"
                  ? `🏆 Phòng Thách đấu nhận sao (${activeQuestions.length} câu)`
                  : selectedMode === "mock_exam"
                    ? `📋 Đề Thi thử THPT chuẩn Ma trận 3 Phần (${activeQuestions.length} câu)`
                    : `✍️ Luyện tập theo chuyên đề (${activeQuestions.length} câu)`}
              </h3>
            </div>

            {/* CBT Utility Buttons: Máy tính Casio + Bảng Nháp + Quay lại */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCalculator((v) => !v)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showCalculator
                    ? "border-blue-600 bg-blue-50 text-blue-800"
                    : "bg-slate-50 text-slate-700 hover:border-blue-400"
                }`}
              >
                🧮 Máy tính khoa học
              </button>
              <button
                type="button"
                onClick={() => setShowScratchpad((v) => !v)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showScratchpad
                    ? "border-amber-600 bg-amber-50 text-amber-900"
                    : "bg-slate-50 text-slate-700 hover:border-amber-400"
                }`}
              >
                📝 Bảng Nháp
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedMode("overview");
                  setActiveNav("tracks");
                }}
                className="rounded-xl border px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                ← Quay lại
              </button>
            </div>
          </div>

          {/* Floating / Inline Scientific Calculator & Scratchpad Drawer */}
          {(showCalculator || showScratchpad) && (
            <div className="grid gap-4 rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
              {showCalculator && (
                <div className="rounded-xl border bg-slate-900 p-3.5 text-white space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono font-bold text-emerald-400">
                      CASIO fx-580VN X · SIMULATOR
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCalcExpr("");
                        setCalcResult("0");
                      }}
                      className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                    >
                      AC
                    </button>
                  </div>
                  <div className="rounded-lg bg-emerald-950/90 border border-emerald-700/50 p-2.5 font-mono">
                    <input
                      value={calcExpr}
                      onChange={(e) => setCalcExpr(e.target.value)}
                      placeholder="Nhập biểu thức: VD (2^3 + sqrt(16)) / 2"
                      className="w-full bg-transparent text-xs text-emerald-200 focus:outline-none"
                    />
                    <div className="mt-1 text-right text-lg font-extrabold text-emerald-400">
                      = {calcResult}
                    </div>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 text-xs font-mono font-bold">
                    {[
                      "7", "8", "9", "+", "sqrt(",
                      "4", "5", "6", "-", "^",
                      "1", "2", "3", "*", "sin(",
                      "0", ".", "(", ")", "/",
                    ].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setCalcExpr((prev) => prev + k)}
                        className="rounded bg-slate-800 py-1.5 hover:bg-slate-700 cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={evaluateCalculator}
                    className="w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-500 cursor-pointer"
                  >
                    = TÍNH KẾT QUẢ (SOLVE)
                  </button>
                </div>
              )}

              {showScratchpad && (
                <div className="rounded-xl border bg-amber-50/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                    <span>📝 Bảng Nháp trên màn hình (Ghi dữ kiện, biến đổi nhanh)</span>
                    <button
                      type="button"
                      onClick={() => setScratchpadText("")}
                      className="text-[11px] text-red-600 hover:underline cursor-pointer"
                    >
                      Xóa nháp
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={scratchpadText}
                    onChange={(e) => setScratchpadText(e.target.value)}
                    placeholder="Ghi nháp các bước tính, bảng xét dấu y', hoặc dữ kiện đề bài tại đây..."
                    className="w-full rounded-lg border border-amber-200 bg-white p-2.5 font-mono text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Questions List (Hỗ trợ cả 3 Format: MCQ, True/False 4 statements, Short Answer) */}
          <div className="space-y-4">
            {activeQuestions.map((q, idx) => {
              const fmt = q.format || "mcq";
              const picked = userAnswers[q.id];
              const isFlagged = Boolean(flaggedQuestionIds[q.id]);
              const showExplanationNow =
                isSubmitted || (executionMode === "chill_step" && Boolean(checkedQuestionIds[q.id]));

              return (
                <div
                  key={q.id}
                  className={`rounded-2xl border p-4 space-y-3 transition ${
                    isFlagged ? "border-amber-400 bg-amber-50/20" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-extrabold text-blue-800">
                        Câu {idx + 1}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {fmt === "true_false"
                          ? "Phần II · Đúng/Sai 4 ý (1.0đ)"
                          : fmt === "short_answer"
                            ? "Phần III · Trả lời ngắn"
                            : "Phần I · Trắc nghiệm 4 lựa chọn"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-bold ${
                          q.questionType === "theory"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-purple-100 text-purple-800"
                        }`}
                      >
                        {q.questionType === "theory" ? "⚡ Lý thuyết" : "🧮 Tính toán"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFlaggedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          isFlagged
                            ? "bg-amber-200 text-amber-900"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        🔖 {isFlagged ? "Đã đánh dấu xem lại" : "Đánh dấu xem lại"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportQuestionError(q.id)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        {q.reportedError ? "🚩 Đã báo lỗi" : "🚩 Báo lỗi"}
                      </button>
                    </div>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                    {q.content}
                  </div>
                  {(q.chapter || q.topic || q.questionCategory) && (
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                      {q.grade && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-bold">
                          {q.grade}
                        </span>
                      )}
                      {q.chapter && (
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-800">
                          Chương: {q.chapter}
                        </span>
                      )}
                      {q.topic && (
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-800">
                          Bài: {q.topic}
                        </span>
                      )}
                      {q.questionCategory && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                          Dạng toán: {q.questionCategory}
                        </span>
                      )}
                    </div>
                  )}
                  {q.imageUrl && (
                    <div className="my-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={q.imageUrl}
                        alt="Hình minh họa câu hỏi"
                        className="max-h-60 rounded-xl border bg-white p-2 object-contain"
                      />
                    </div>
                  )}

                  {/* FORMAT 1: PHẦN I - Trắc nghiệm 4 phương án A, B, C, D */}
                  {fmt === "mcq" && q.options && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isPicked = picked === opt.id;
                        const isCorrect = q.correctOptionId === opt.id;
                        let btnStyle = "border-slate-200 bg-white hover:border-blue-400";
                        if (showExplanationNow) {
                          if (isCorrect)
                            btnStyle = "border-emerald-500 bg-emerald-50 text-emerald-950 font-bold";
                          else if (isPicked && !isCorrect)
                            btnStyle = "border-red-400 bg-red-50 text-red-900";
                        } else if (isPicked) {
                          btnStyle = "border-blue-600 bg-blue-50 text-blue-950 font-bold";
                        }

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isSubmitted}
                            onClick={() => setUserAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                            className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition cursor-pointer ${btnStyle}`}
                          >
                            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border font-extrabold">
                              {opt.id}
                            </span>
                            <span>{opt.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* FORMAT 2: PHẦN II - Trắc nghiệm Đúng / Sai 4 mệnh đề a, b, c, d (Chuẩn DOL THPT) */}
                  {fmt === "true_false" && q.statements && (
                    <div className="overflow-x-auto rounded-xl border">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-extrabold">
                          <tr>
                            <th className="p-2.5 text-left">PHÁT BIỂU MỆNH ĐỀ</th>
                            <th className="p-2.5 text-center w-20">ĐÚNG</th>
                            <th className="p-2.5 text-center w-20">SAI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {q.statements.map((st) => {
                            const userMap = tfAnswers[q.id] || {};
                            const chosen = userMap[st.id];
                            return (
                              <tr key={st.id} className="bg-white">
                                <td className="p-2.5 font-medium text-slate-900">
                                  <strong className="mr-1.5 text-blue-700">{st.id})</strong>
                                  {st.text}
                                  {showExplanationNow && (
                                    <span
                                      className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        st.isTrue
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-amber-100 text-amber-900"
                                      }`}
                                    >
                                      Đáp án: {st.isTrue ? "ĐÚNG" : "SAI"}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 text-center">
                                  <input
                                    type="radio"
                                    disabled={isSubmitted}
                                    checked={chosen === true}
                                    onChange={() =>
                                      setTfAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: { ...(prev[q.id] || {}), [st.id]: true },
                                      }))
                                    }
                                  />
                                </td>
                                <td className="p-2.5 text-center">
                                  <input
                                    type="radio"
                                    disabled={isSubmitted}
                                    checked={chosen === false}
                                    onChange={() =>
                                      setTfAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: { ...(prev[q.id] || {}), [st.id]: false },
                                      }))
                                    }
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* FORMAT 3: PHẦN III - Trả lời ngắn điền đáp số + ANSWER PREVIEW (Chuẩn DOL THPT) */}
                  {fmt === "short_answer" && (
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-slate-50 p-3 text-xs">
                      <label className="font-bold text-slate-700">Điền đáp số của bạn:</label>
                      <input
                        disabled={isSubmitted}
                        value={shortAnswers[q.id] || ""}
                        onChange={(e) =>
                          setShortAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="VD: 10 hoặc -2.5"
                        className="w-36 rounded-lg border border-blue-400 bg-white px-3 py-1.5 font-mono text-sm font-extrabold text-blue-900 focus:outline-none"
                      />
                      <span className="rounded-lg bg-white border px-2.5 py-1 font-mono text-[11px] text-slate-600">
                        ANSWER PREVIEW: <strong>{shortAnswers[q.id] || "—"}</strong>
                      </span>
                      {showExplanationNow && (
                        <span className="rounded-lg bg-emerald-100 px-3 py-1 font-mono font-extrabold text-emerald-900">
                          ✓ Đáp số chuẩn: {q.shortAnswerValue}
                        </span>
                      )}
                    </div>
                  )}

                  {/* In "Vừa học vừa chill" mode: allow checking single question immediately */}
                  {executionMode === "chill_step" && !isSubmitted && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCheckedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        {checkedQuestionIds[q.id]
                          ? "Ẩn lời giải câu này"
                          : "✓ Check đáp án & Xem giải thích 4 bước"}
                      </button>
                    </div>
                  )}

                  {/* 4-Step Visual Explanation (Chuẩn DOL THPT + Socratic Toán Khai Sáng) */}
                  {showExplanationNow && (
                    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 pb-2">
                        <span className="font-extrabold text-emerald-950">
                          😎 Cùng Khai Sáng xem qua cách giải tư duy câu này nhé!
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAskAi(q)}
                          className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                        >
                          🤖 Hỏi Gia sư AI giải thích sâu hơn
                        </button>
                      </div>

                      {q.structuredExplanation ? (
                        <div className="space-y-1.5 text-slate-800 leading-relaxed">
                          <div>
                            <strong>📃 1. Thông tin đề bài cho:</strong>{" "}
                            {q.structuredExplanation.givenInfo}
                          </div>
                          <div>
                            <strong>❓ 2. Hiểu câu hỏi &amp; Nhận diện dạng toán:</strong>{" "}
                            {q.structuredExplanation.conceptHint}
                          </div>
                          <div className="whitespace-pre-line">
                            <strong>🔎 3. Hướng dẫn cách làm từng bước:</strong>{" "}
                            {q.structuredExplanation.stepByStep}
                          </div>
                          {q.structuredExplanation.commonTrap && (
                            <div className="rounded-lg bg-amber-100/80 p-2 text-amber-950">
                              <strong>⚠️ 4. Bẫy phòng thi cần tránh:</strong>{" "}
                              {q.structuredExplanation.commonTrap}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-slate-700 leading-relaxed">{q.explanation}</p>
                      )}

                      {aiExplanations[q.id] && (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-indigo-950">
                          {aiExplanations[q.id]}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            {!isSubmitted ? (
              <button
                type="button"
                onClick={submitSession}
                className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-blue-700 cursor-pointer"
              >
                ✓ Nộp bài &amp; Chấm điểm nhận Sao ⭐
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-xl bg-emerald-100 px-4 py-2 text-sm font-extrabold text-emerald-900">
                  🎉 Đã hoàn thành bài làm! Kiểm tra lời giải 4 bước ở trên.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    startSession(
                      selectedMode === "overview" ? "topic" : selectedMode,
                      executionMode,
                      pvpFilterKind,
                    )
                  }
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  🔄 Làm đề mới
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          5. TRUNG TÂM QUẢN LÝ LUYỆN TẬP & BẢN ĐỒ MẠNH/YẾU (Chuẩn /quan-ly-luyen-tap DOL THPT)
         ===================================================================== */}
      {activeNav === "analytics" && (
        <div className="space-y-5">
          {/* Top Goal & Countdown Banner */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-1.5">
              <div className="text-xs font-bold uppercase text-blue-600">🎯 Mục tiêu của bạn</div>
              <div className="text-base font-extrabold text-slate-900">
                {studyGoal.targetExamName}
              </div>
              <div className="text-xs text-slate-500">Tổ hợp: {studyGoal.targetBlock}</div>
              <div className="pt-1 text-2xl font-extrabold text-emerald-700">
                Mục tiêu: {studyGoal.targetScore} / 10 điểm
              </div>
            </div>

            <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-1.5">
              <div className="text-xs font-bold uppercase text-amber-600">
                ⏳ Đếm ngược Lịch thi dự kiến
              </div>
              <div className="text-base font-extrabold text-slate-900">
                Ngày thi: {studyGoal.targetExamDate}
              </div>
              <div className="text-xs text-slate-500">Mỗi ngày 1 đề ngắn là đủ để bứt phá</div>
              <div className="pt-1 text-2xl font-extrabold text-amber-600">
                Còn lại {daysUntilExam} ngày
              </div>
            </div>

            <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-1.5">
              <div className="text-xs font-bold uppercase text-orange-600">
                🔥 Độ chăm chỉ &amp; Streak
              </div>
              <div className="text-base font-extrabold text-slate-900">
                Streak hiện tại: {studyGoal.currentStreakDays} ngày liên tiếp
              </div>
              <div className="text-xs text-slate-500">
                Kỷ lục Streak cao nhất: {studyGoal.bestStreakDays} ngày
              </div>
              <div className="pt-1 text-2xl font-extrabold text-blue-700">
                Điểm TB hiện tại: {avgMyScore || "7.6"} / 10
              </div>
            </div>
          </div>

          {/* Mastery Tree: Phân tích Điểm Mạnh & Điểm Yếu theo từng Chương/Bài SGK */}
          <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  🧭 Trợ lý Phân tích Điểm Mạnh &amp; Điểm Yếu theo Chương / Bài học ({currentSubject.name})
                </h3>
                <p className="text-xs text-slate-500">
                  Bóc tách chi tiết từng Chương và Chủ đề nhỏ. Các chương có tỷ lệ đúng dưới 70% được đánh dấu để bạn bấm luyện bù ngay.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {library.subjects.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(sub.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      currentSubject.id === sub.id
                        ? "bg-blue-600 text-white"
                        : "border bg-slate-50 text-slate-700"
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 font-extrabold uppercase">
                  <tr>
                    <th className="p-3 text-left">Chương &amp; Các bài học thành phần</th>
                    <th className="p-3 text-right w-28">Đã làm</th>
                    <th className="p-3 text-right w-32">Tỷ lệ đúng (%)</th>
                    <th className="p-3 text-right w-40">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {currentSubject.topics.map((tp) => {
                    const acc = tp.accuracyPct ?? 75;
                    const isWeak = acc < 70;
                    return (
                      <tr key={tp.id} className={isWeak ? "bg-red-50/30" : "hover:bg-slate-50"}>
                        <td className="p-3">
                          <div className="font-extrabold text-sm text-slate-900">{tp.title}</div>
                          {tp.subTopics && tp.subTopics.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {tp.subTopics.map((st) => (
                                <span
                                  key={st}
                                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                                >
                                  • {st}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-700">
                          {tp.attemptedCount ?? 10} / {tp.questionCount} câu
                        </td>
                        <td className="p-3 text-right">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 font-extrabold ${
                              isWeak
                                ? "bg-red-100 text-red-800"
                                : acc >= 80
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {acc}% {isWeak ? "⚠️ Cần bù lỗ hổng" : "✓ Vững"}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveNav("tracks");
                              startSession("topic", "chill_step");
                            }}
                            className={`rounded-lg px-3 py-1.5 font-bold text-white cursor-pointer ${
                              isWeak
                                ? "bg-red-600 hover:bg-red-700"
                                : "bg-blue-600 hover:bg-blue-700"
                            }`}
                          >
                            {isWeak ? "⚡ Luyện bù lỗ hổng" : "✍️ Luyện nâng cao"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bảng Phân Tích Kho Dữ Liệu Vi Mô (Micro-Skill & Bloom Taxonomy Warehouse) */}
          <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  🔬 Kho Dữ Liệu Dạng Toán Vi Mô (Micro-Skill &amp; Bloom Taxonomy) — Môn {currentSubject.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Dữ liệu thật được bóc tách từ các đề thi chính thức, phân loại đến từng Khối lớp (GRADE_10/11/12), Chương, Bài học và Dạng toán cụ thể để phục vụ chẩn đoán chuyên sâu &amp; sinh đề luyện bù.
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-800">
                {microSkillStats.length} dạng toán vi mô đã lập chỉ mục
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 font-extrabold uppercase">
                  <tr>
                    <th className="p-2.5 text-left">Khối</th>
                    <th className="p-2.5 text-left">Chương &amp; Bài học SGK</th>
                    <th className="p-2.5 text-left">Dạng toán vi mô (questionCategory)</th>
                    <th className="p-2.5 text-center">Mức độ Bloom</th>
                    <th className="p-2.5 text-right">Cấu trúc câu (P.I / P.II / P.III)</th>
                    <th className="p-2.5 text-right">Luyện chuyên sâu</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {microSkillStats.slice(0, 25).map((ms, idx) => (
                    <tr key={`${ms.questionCategory}-${idx}`} className="hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-bold text-slate-700">{ms.grade}</td>
                      <td className="p-2.5">
                        <div className="font-semibold text-slate-900 capitalize">{ms.chapter}</div>
                        <div className="text-[11px] text-slate-500 capitalize">{ms.topic}</div>
                      </td>
                      <td className="p-2.5 font-bold text-indigo-900 capitalize">
                        {ms.questionCategory}
                      </td>
                      <td className="p-2.5 text-center">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {ms.difficulty}
                        </span>
                      </td>
                      <td className="p-2.5 text-right font-mono text-slate-600">
                        {ms.totalQuestions} câu ({ms.mcqCount} MCQ · {ms.trueFalseCount} Đ/S ·{" "}
                        {ms.shortAnswerCount} TLN)
                      </td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => startCustomMatrixSession(ms.questionCategory)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          🎯 Luyện dạng này
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          6. LỚP HỌC TRỰC TUYẾN & HỎI ĐÁP CHẾ ĐỘ ẨN DANH (Screens 6 & 7)
         ===================================================================== */}
      {activeNav === "classrooms" && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Classroom Search & List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl border bg-white p-4 shadow-xs space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">🔍 Tìm kiếm Lớp học</h3>
              <input
                value={classSearch}
                onChange={(e) => setClassSearch(e.target.value)}
                placeholder="Tìm kiếm lớp học theo tên lớp hoặc mã lớp..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-blue-600 focus:outline-none"
              />
              <div className="space-y-2">
                {filteredClassrooms.map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setActiveClassId(cls.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition cursor-pointer ${
                      activeClassroom?.id === cls.id
                        ? "border-blue-600 bg-blue-50/70"
                        : "bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-sm text-slate-900">{cls.name}</span>
                      <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                        Lớp {cls.grade}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      GV: {cls.teacherName} · 👥 {cls.memberCount} thành viên
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {cls.subjects.map((s) => (
                        <span
                          key={s}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Inside Selected Classroom (Assigned Exams + Anonymous Discussion Q&A) */}
          {activeClassroom && (
            <div className="lg:col-span-7 space-y-4">
              {/* Section 1: Bài thi trong lớp */}
              <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b pb-2.5">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      📋 Bài thi trong lớp — {activeClassroom.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mã lớp: <strong className="font-mono">{activeClassroom.code}</strong> ·{" "}
                      {activeClassroom.memberCount} thành viên
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  {activeClassroom.assignedExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{ex.title}</div>
                        <div className="text-slate-500">
                          {ex.questionCount} câu trắc nghiệm · Thời gian: {ex.durationMinutes} phút
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav("tracks");
                          startSession("mock_exam", "serious_timed");
                        }}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Làm bài ngay →
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: Câu hỏi thảo luận trong lớp (Chế độ ẩn danh) */}
              <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-4">
                <div className="border-b pb-2.5">
                  <h3 className="text-base font-extrabold text-slate-900">
                    💬 Câu hỏi thảo luận trong lớp (Hỗ trợ Chế độ ẩn danh)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Bật chế độ ẩn danh khi đăng câu hỏi để tự tin hỏi bài mà không lộ tên.
                  </p>
                </div>

                <form onSubmit={handlePostClassroomQuestion} className="space-y-2.5">
                  <textarea
                    rows={2}
                    value={newQuestionText}
                    onChange={(e) => setNewQuestionText(e.target.value)}
                    placeholder="Nhập câu hỏi hoặc bài tập cần thầy cô và các bạn giải đáp..."
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={postAnonymously}
                        onChange={(e) => setPostAnonymously(e.target.checked)}
                      />
                      <span>🕵️ Đăng ở Chế độ ẩn danh</span>
                    </label>
                    <button
                      type="submit"
                      className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      Đăng câu hỏi
                    </button>
                  </div>
                </form>

                <div className="space-y-3 pt-2">
                  {activeClassroom.discussions.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-extrabold text-slate-800 underline">
                          {d.isAnonymous ? "🕵️ Chế độ ẩn danh" : d.authorAlias}
                        </span>
                        <span>{d.createdAt}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900">{d.content}</p>

                      {/* Comments list */}
                      <div className="space-y-1.5 border-t pt-2">
                        {d.comments.map((cm) => (
                          <div key={cm.id} className="rounded-lg bg-white p-2 border text-xs">
                            <span className="font-bold text-blue-700">{cm.authorName}: </span>
                            <span className="text-slate-700">{cm.content}</span>
                          </div>
                        ))}
                        <div className="flex gap-1.5 pt-1">
                          <input
                            value={replyTexts[d.id] || ""}
                            onChange={(e) =>
                              setReplyTexts((prev) => ({ ...prev, [d.id]: e.target.value }))
                            }
                            placeholder="Viết phản hồi / giải đáp..."
                            className="flex-1 rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddComment(d.id)}
                            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-900 cursor-pointer"
                          >
                            Gửi
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          7. LỊCH SỬ THI (Exam History)
         ===================================================================== */}
      {activeNav === "history" && (
        <div className="rounded-2xl border bg-white p-5 shadow-xs space-y-3">
          <h3 className="text-base font-extrabold text-slate-900">📜 Lịch sử làm bài &amp; Nhận Sao</h3>
          {history.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Bạn chưa có lượt làm bài nào. Hãy chọn một lộ trình hoặc vào phòng Thách đấu 5 câu để nhận Sao!
            </p>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 text-xs"
                >
                  <div>
                    <div className="font-extrabold text-slate-900">{h.title}</div>
                    <div className="text-slate-500">
                      Thời gian: {h.completedAt} · Đạt {h.correctCount}/{h.totalQuestions} điểm câu
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-lg bg-blue-50 px-3 py-1 font-extrabold text-blue-800">
                      Điểm: {h.score10} / 10
                    </span>
                    <span className="rounded-full bg-amber-100 px-3 py-1 font-extrabold text-amber-900">
                      +{h.starsEarned} ⭐
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
