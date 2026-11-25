"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  BarChart3,
  BookmarkPlus,
  BookOpen,
  Bot,
  Calculator,
  CheckCircle2,
  CircleDashed,
  Clock,
  FileDown,
  FileText,
  Flag,
  Flame,
  GraduationCap,
  HandHelping,
  History,
  MessageSquare,
  NotebookPen,
  Play,
  Send,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Star,
  Target,
  Trophy,
  Upload,
  Users,
  X,
} from "lucide-react";
import { ExamCatalogBrowser } from "./ExamCatalogBrowser";
import { cleanMathAndRscText, MathRenderer, QuestionImage } from "./MathRenderer";
import {
  analyzeMicroSkillWarehouse,
  buildCustomMatrixExam,
  buildSocraticRagTutorPrompt,
  downloadExamAsWordFile,
  isValidQuestionContent,
  mergeVinaTestLibrary,
  openExamPrintablePdfWindow,
  parseRawExamTextToQuestions,
} from "./vinatest-importer";
import seedDataRaw from "./vinatest-seed-data.json";
import type {
  ClassroomItem,
  ExamAttemptRecord,
  MultipleChoiceQuestion,
  PersistedUserDatabase,
  PracticeExecutionMode,
  QuestionKind,
  StreakDayRecord,
  StreakState,
  StudyGoalConfig,
  UserRoleMode,
  VinaTestDataLibrary,
} from "./vinatest-types";

const initialLibrary = seedDataRaw as unknown as VinaTestDataLibrary;

export interface VinaTestArenaProps {
  /** Thông tin user từ toankhaisang.app (hoặc hồ sơ học viên hiện tại) */
  currentUser?: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null;
  /** Tên hiển thị đồng bộ trực tiếp từ shell toankhaisang.app */
  currentUserName?: string;
  /** Dữ liệu đã lưu từ localStorage / database */
  initialDatabase?: Partial<PersistedUserDatabase> | null;
  /** Callback đồng bộ toàn bộ thay đổi (câu hỏi, sao, XP, streak 3 trạng thái, mục tiêu, lịch sử) */
  onDatabaseChange?: (db: PersistedUserDatabase) => void;
  /** Callback gọi Gia sư AI Socratic RAG qua Gemini API backend */
  onAskAiTutor?: (
    prompt: string,
    question: MultipleChoiceQuestion,
    followUp?: {
      message: string;
      history: Array<{ role: "user" | "assistant"; text: string }>;
    },
  ) => Promise<string>;
  /** Bộ đề tự luyện từ Thư viện riêng (Trụ cột 5) */
  externalCustomExam?: {
    title: string;
    questions: MultipleChoiceQuestion[];
    nonce: number;
  } | null;
  /** Lưu nhanh 1 câu hỏi vào Thư viện riêng */
  onSaveQuestionToVault?: (question: MultipleChoiceQuestion) => void;
  /** Mở phiếu nhờ bạn giỏi / tình nguyện viên / thầy cô trợ giúp câu hỏi */
  onRequestPeerHelp?: (question: MultipleChoiceQuestion) => void;
}

interface AiChatMessage {
  role: "user" | "assistant";
  text: string;
}

function buildDefaultWeeklyDays(): StreakDayRecord[] {
  const labels = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const now = new Date();
  const dayIdx = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
  return labels.map((label, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (dayIdx - idx));
    const iso = d.toISOString().slice(0, 10);
    let status: StreakDayRecord["status"] = "NOT_STREAK";
    if (idx === dayIdx - 3 || idx === dayIdx - 2) status = "STREAK";
    else if (idx === dayIdx - 1) status = "FREEZE";
    return { date: iso, label, status };
  });
}

function createDefaultStreak(goal: StudyGoalConfig): StreakState {
  return {
    currentStreakDays: goal.currentStreakDays || 3,
    bestStreakDays: goal.bestStreakDays || 14,
    freezeTokens: 2,
    todayStatus: "NOT_STREAK",
    weeklyDays: buildDefaultWeeklyDays(),
  };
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

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mm = String(Math.floor(safe / 60)).padStart(2, "0");
  const ss = String(safe % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export default function VinaTestArenaModule({
  currentUser,
  currentUserName,
  initialDatabase,
  onDatabaseChange,
  onAskAiTutor,
  externalCustomExam,
  onSaveQuestionToVault,
  onRequestPeerHelp,
}: VinaTestArenaProps) {
  const defaultGoal: StudyGoalConfig = initialLibrary.defaultStudyGoal || {
    targetExamName: "Kỳ thi Tốt nghiệp THPT & ĐGNL 2027",
    targetExamDate: "2027-06-11",
    targetBlock: "A00 (Toán - Lý - Hóa)",
    targetScore: 9.0,
    currentStreakDays: 3,
    bestStreakDays: 14,
  };

  const [library, setLibrary] = useState<VinaTestDataLibrary>(
    () => initialDatabase?.library || initialLibrary,
  );
  const [role, setRole] = useState<UserRoleMode>("student");
  const [stars, setStars] = useState<number>(
    () => initialDatabase?.stars ?? initialLibrary.starRules.initialStars,
  );
  const [xp, setXp] = useState<number>(() => initialDatabase?.xp ?? 240);
  const [history, setHistory] = useState<ExamAttemptRecord[]>(
    () => initialDatabase?.history || [],
  );
  const [studyGoal, setStudyGoal] = useState<StudyGoalConfig>(
    () => initialDatabase?.studyGoal || defaultGoal,
  );
  const [streak, setStreak] = useState<StreakState>(
    () => initialDatabase?.streak || createDefaultStreak(defaultGoal),
  );

  const [activeNav, setActiveNav] = useState<
    "tracks" | "catalog" | "pvp" | "analytics" | "classrooms" | "history"
  >("tracks");

  // Community vs Personal Stats widget tab
  const [statsTab, setStatsTab] = useState<"community" | "personal">("community");

  // Track & Subject selection state
  const [selectedTrackId, setSelectedTrackId] = useState<string>("track-y-khoa");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("math");
  const [selectedMode, setSelectedMode] = useState<
    "overview" | "topic" | "mock_exam" | "pvp_battle"
  >("overview");
  const [sessionTitle, setSessionTitle] = useState<string>("");
  const [executionMode, setExecutionMode] = useState<PracticeExecutionMode>("chill_step");

  // Quiz / Exam session state (3 Phần: MCQ, Đúng/Sai 4 ý, Trả lời ngắn)
  const [pvpFilterKind, setPvpFilterKind] = useState<"all" | QuestionKind>("theory");
  const [activeQuestions, setActiveQuestions] = useState<MultipleChoiceQuestion[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, Record<string, boolean>>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Record<string, boolean>>({});
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Record<string, boolean>>({});
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  // Socratic RAG AI Tutor chat state per question
  const [aiChats, setAiChats] = useState<Record<string, AiChatMessage[]>>({});
  const [aiLoadingIds, setAiLoadingIds] = useState<Record<string, boolean>>({});
  const [aiFollowUpInputs, setAiFollowUpInputs] = useState<Record<string, string>>({});

  // In-Exam CBT Tools (Máy tính khoa học ảo + Bảng Nháp)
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

  // Teacher Import / Upload, Export Options & Custom Matrix Exam Builder state
  const [rawPasteText, setRawPasteText] = useState<string>("");
  const [importNotice, setImportNotice] = useState<string>("");
  const [includeSolutionsExport, setIncludeSolutionsExport] = useState<boolean>(true);
  const [showStarRulesModal, setShowStarRulesModal] = useState<boolean>(false);
  const [showGoalEditor, setShowGoalEditor] = useState<boolean>(false);
  const [matrixGrade, setMatrixGrade] = useState<string>("");
  const [matrixChapterKw, setMatrixChapterKw] = useState<string>("");
  const [matrixMcqCount, setMatrixMcqCount] = useState<number>(12);
  const [matrixTfCount, setMatrixTfCount] = useState<number>(4);
  const [matrixSaCount, setMatrixSaCount] = useState<number>(6);
  const [streakNotice, setStreakNotice] = useState<string>("");

  // Rehydrate if user switches profile in parent App
  const lastUidRef = useRef<string | undefined>(currentUser?.uid);
  useEffect(() => {
    if (currentUser?.uid !== lastUidRef.current) {
      lastUidRef.current = currentUser?.uid;
      setLibrary(initialDatabase?.library || initialLibrary);
      setStars(initialDatabase?.stars ?? initialLibrary.starRules.initialStars);
      setXp(initialDatabase?.xp ?? 240);
      setHistory(initialDatabase?.history || []);
      const nextGoal = initialDatabase?.studyGoal || defaultGoal;
      setStudyGoal(nextGoal);
      setStreak(initialDatabase?.streak || createDefaultStreak(nextGoal));
    }
  }, [currentUser?.uid, initialDatabase]);

  // Emit database changes upstream for localStorage / backend persistence
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    onDatabaseChange?.({
      library,
      stars,
      xp,
      history,
      studyGoal,
      streak,
      updatedAt: new Date().toISOString(),
    });
  }, [library, stars, xp, history, studyGoal, streak, onDatabaseChange]);

  // Live countdown timer for timed CBT sessions
  const inExamView = (activeNav === "tracks" && selectedMode !== "overview") || activeNav === "pvp";
  useEffect(() => {
    if (!inExamView || isSubmitted || executionMode === "chill_step" || remainingSeconds <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [inExamView, isSubmitted, executionMode, remainingSeconds]);

  const referralCode =
    currentUser?.phoneNumber || currentUser?.uid?.slice(0, 10).toUpperCase() || "0368937458";
  const displayName =
    currentUserName || currentUser?.displayName || "Học viên Khai Sáng";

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

  function activateStreakFreeze() {
    if (streak.todayStatus === "STREAK") {
      setStreakNotice("Hôm nay bạn đã hoàn thành chuỗi Streak (STREAK) rồi!");
      return;
    }
    if (streak.todayStatus === "FREEZE") {
      setStreakNotice("Hôm nay chuỗi ngày học đã được Đóng băng bảo vệ (FREEZE).");
      return;
    }
    if (streak.freezeTokens <= 0 && stars < 10) {
      setStreakNotice("Bạn cần ít nhất 1 thẻ Đóng băng hoặc 10 Sao để kích hoạt FREEZE.");
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    if (streak.freezeTokens > 0) {
      setStreak((prev) => ({
        ...prev,
        freezeTokens: prev.freezeTokens - 1,
        todayStatus: "FREEZE",
        weeklyDays: prev.weeklyDays.map((d) =>
          d.date === todayIso ? { ...d, status: "FREEZE" } : d,
        ),
      }));
      setStreakNotice("Đã dùng 1 thẻ Đóng băng bảo vệ chuỗi Streak hôm nay (FREEZE).");
    } else {
      setStars((prev) => prev - 10);
      setStreak((prev) => ({
        ...prev,
        todayStatus: "FREEZE",
        weeklyDays: prev.weeklyDays.map((d) =>
          d.date === todayIso ? { ...d, status: "FREEZE" } : d,
        ),
      }));
      setStreakNotice("Đã đổi 10 Sao để kích hoạt Đóng băng bảo vệ Streak hôm nay (FREEZE).");
    }
  }

  function recordTodayStreakActivity() {
    const todayIso = new Date().toISOString().slice(0, 10);
    setStreak((prev) => {
      const alreadyDoneToday = prev.todayStatus === "STREAK";
      const nextDays = alreadyDoneToday ? prev.currentStreakDays : prev.currentStreakDays + 1;
      const nextBest = Math.max(prev.bestStreakDays, nextDays);
      setStudyGoal((g) => ({
        ...g,
        currentStreakDays: nextDays,
        bestStreakDays: nextBest,
      }));
      return {
        ...prev,
        currentStreakDays: nextDays,
        bestStreakDays: nextBest,
        todayStatus: "STREAK",
        weeklyDays: prev.weeklyDays.map((d) =>
          d.date === todayIso ? { ...d, status: "STREAK" } : d,
        ),
      };
    });
  }

  // Start a Practice / Mock Exam / PvP 5-question session (chọn câu có nội dung sạch chuẩn)
  function startSession(
    mode: "topic" | "mock_exam" | "pvp_battle",
    execMode: PracticeExecutionMode = "chill_step",
    filterKind: "all" | QuestionKind = "all",
    customSubjectId?: string,
    customTitle?: string,
  ) {
    const targetSubId = customSubjectId || currentSubject.id;
    if (customSubjectId) {
      setSelectedSubjectId(customSubjectId);
    }

    let pool = library.questions.filter(
      (q) => q.subjectId === targetSubId && isValidQuestionContent(q),
    );
    if (pool.length === 0) {
      pool = library.questions.filter((q) => isValidQuestionContent(q));
    }
    if (mode === "pvp_battle" && filterKind !== "all") {
      const byKind = pool.filter((q) => q.questionType === filterKind);
      if (byKind.length > 0) pool = byKind;
    }

    const count = mode === "pvp_battle" ? 5 : Math.min(22, pool.length);
    setActiveQuestions(pool.slice(0, count));
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setExecutionMode(execMode);
    setSelectedMode(mode);
    setSessionTitle(customTitle || "");
    setRemainingSeconds(
      execMode === "serious_timed" ? 5400 : execMode === "pvp_5q" ? 300 : 0,
    );
  }

  useEffect(() => {
    if (!externalCustomExam || externalCustomExam.questions.length === 0) return;
    setActiveQuestions(externalCustomExam.questions);
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setExecutionMode("chill_step");
    setSelectedMode("topic");
    setSessionTitle(externalCustomExam.title);
    setRemainingSeconds(0);
    setActiveNav("tracks");
  }, [externalCustomExam?.nonce]);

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

    const earnedXp = Math.max(15, Math.round(score10 * 12));
    setStars((prev) => prev + earned);
    setXp((prev) => prev + earnedXp);
    setIsSubmitted(true);
    recordTodayStreakActivity();

    setHistory((prev) => [
      {
        id: `att-${Date.now()}`,
        mode: selectedMode === "overview" ? "topic" : selectedMode,
        executionMode,
        title:
          sessionTitle ||
          (selectedMode === "pvp_battle"
            ? `Thách đấu 5 câu (${currentSubject.name})`
            : selectedMode === "mock_exam"
              ? `Thi thử THPT 2026 (${currentSubject.name})`
              : `Luyện chuyên đề (${currentSubject.name})`),
        subjectId: currentSubject.id,
        totalQuestions: activeQuestions.length,
        correctCount: Math.round(totalPointsEarned * 10) / 10,
        score10,
        starsEarned: earned,
        xpEarned: earnedXp,
        durationSeconds:
          executionMode === "serious_timed"
            ? Math.max(30, 5400 - remainingSeconds)
            : executionMode === "pvp_5q"
              ? Math.max(15, 300 - remainingSeconds)
              : 180,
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

  function getStudentAnswerText(q: MultipleChoiceQuestion): string | undefined {
    const fmt = q.format || "mcq";
    if (fmt === "short_answer") return shortAnswers[q.id] || undefined;
    if (fmt === "true_false") {
      const map = tfAnswers[q.id];
      if (!map || Object.keys(map).length === 0) return undefined;
      return Object.entries(map)
        .map(([k, v]) => `${k}) ${v ? "Đúng" : "Sai"}`)
        .join(", ");
    }
    return userAnswers[q.id];
  }

  async function handleAskAi(q: MultipleChoiceQuestion, followUpMsg?: string) {
    const studentAns = getStudentAnswerText(q);
    const ragPrompt = buildSocraticRagTutorPrompt(q, studentAns);
    const prevHistory = aiChats[q.id] || [];

    if (followUpMsg) {
      setAiChats((prev) => ({
        ...prev,
        [q.id]: [...(prev[q.id] || []), { role: "user", text: followUpMsg }],
      }));
      setAiFollowUpInputs((prev) => ({ ...prev, [q.id]: "" }));
    }

    if (onAskAiTutor) {
      setAiLoadingIds((prev) => ({ ...prev, [q.id]: true }));
      try {
        const reply = await onAskAiTutor(
          ragPrompt,
          q,
          followUpMsg ? { message: followUpMsg, history: prevHistory } : undefined,
        );
        setAiChats((prev) => ({
          ...prev,
          [q.id]: [...(prev[q.id] || []), { role: "assistant", text: reply }],
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Không thể kết nối Gia sư AI.";
        setAiChats((prev) => ({
          ...prev,
          [q.id]: [
            ...(prev[q.id] || []),
            { role: "assistant", text: `⚠️ ${msg}` },
          ],
        }));
      } finally {
        setAiLoadingIds((prev) => ({ ...prev, [q.id]: false }));
      }
      return;
    }

    // Fallback offline Socratic hint if no callback wired
    const fallback = `**Nấc 1 (Giả thiết):** Xác định dữ kiện cốt lõi của bài **${q.topic || currentSubject.name}**.\n**Nấc 2 (Gợi mở):** Em hãy liên hệ công thức đặc trưng thuộc dạng toán *${q.questionCategory || "trọng tâm"}*.\n**Nấc 3 (Kiểm tra bẫy):** ${q.structuredExplanation?.commonTrap || "Kiểm tra điều kiện xác định và dấu biểu thức trước khi chọn đáp án."}`;
    setAiChats((prev) => ({
      ...prev,
      [q.id]: [...(prev[q.id] || []), { role: "assistant", text: fallback }],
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
    setSessionTitle(
      categoryKw
        ? `Luyện dạng: ${categoryKw}`
        : `Đề Ma Trận ${currentSubject.name} (${customQs.length} câu)`,
    );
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
          1. TOP GAMIFIED COMMAND BAR (Hợp nhất NK-VinaTest + Streak 3 trạng thái)
         ===================================================================== */}
      <div className="rounded-3xl bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* User Identity + Stars + XP + 3-State Streak + Countdown */}
          <div className="flex items-center gap-3.5">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/15 text-xl font-extrabold border border-white/20">
              {displayName
                .split(" ")
                .slice(-2)
                .map((w) => w[0])
                .join("")
                .toUpperCase() || "KS"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold">{displayName}</h2>
                <button
                  type="button"
                  onClick={() => setShowStarRulesModal(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-0.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300 cursor-pointer"
                >
                  <Star className="h-3.5 w-3.5 fill-slate-950" />
                  <span>{stars} sao</span>
                </button>
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-0.5 text-xs font-bold text-white font-mono">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  <span>{xp} XP</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                    streak.todayStatus === "STREAK"
                      ? "bg-orange-500 text-white"
                      : streak.todayStatus === "FREEZE"
                        ? "bg-sky-400 text-slate-950"
                        : "bg-white/15 text-blue-100"
                  }`}
                >
                  {streak.todayStatus === "FREEZE" ? (
                    <Snowflake className="h-3.5 w-3.5" />
                  ) : (
                    <Flame className="h-3.5 w-3.5" />
                  )}
                  <span>
                    Streak: {streak.currentStreakDays} ngày ·{" "}
                    {streak.todayStatus === "STREAK"
                      ? "STREAK"
                      : streak.todayStatus === "FREEZE"
                        ? "FREEZE"
                        : "NOT_STREAK"}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-0.5 text-[11px] font-bold text-blue-100">
                  <Clock className="h-3 w-3" />
                  <span>Còn {daysUntilExam} ngày tới kỳ thi</span>
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-blue-100">
                <span className="font-mono font-semibold">Mã GT: {referralCode}</span>
                <button
                  type="button"
                  onClick={() => setShowStarRulesModal(true)}
                  className="rounded-lg border border-white/25 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-white/20 cursor-pointer"
                >
                  Quy tắc sao &amp; Giới thiệu bạn bè
                </button>
                <button
                  type="button"
                  onClick={activateStreakFreeze}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-300/40 bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
                >
                  <Snowflake className="h-3 w-3" />
                  <span>Đóng băng Streak ({streak.freezeTokens} thẻ)</span>
                </button>
              </div>
            </div>
          </div>

          {/* 1-Click Role Switcher: Giáo viên <-> Học sinh */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-black/25 p-1">
              <button
                type="button"
                onClick={() => setRole("student")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                  role === "student"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-blue-100 hover:text-white"
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" />
                <span>Phần học sinh</span>
              </button>
              <button
                type="button"
                onClick={() => setRole("teacher")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                  role === "teacher"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-blue-100 hover:text-white"
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Phần giáo viên (Kho đề Word/PDF)</span>
              </button>
            </div>
          </div>
        </div>

        {streakNotice && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white">
            <span>{streakNotice}</span>
            <button
              type="button"
              onClick={() => setStreakNotice("")}
              className="text-white/80 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Sub-navigation tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/15 pt-3 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setActiveNav("tracks");
              setSelectedMode("overview");
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "tracks"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Target className="h-3.5 w-3.5" />
            <span>Lộ trình &amp; Phòng thi ({library.tracks.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("catalog")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "catalog"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Kho 2.067 Đề Thi</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveNav("pvp");
              startSession("pvp_battle", "pvp_5q", pvpFilterKind);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "pvp"
                ? "bg-amber-400 text-slate-950"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            <span>Thách đấu nhận sao (5 câu)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("analytics")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "analytics"
                ? "bg-emerald-400 text-slate-950"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Quản lý luyện tập &amp; Vi kỹ năng</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("classrooms")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "classrooms"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Lớp học &amp; Hỏi đáp ẩn danh ({library.classrooms.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav("history")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
              activeNav === "history"
                ? "bg-white text-blue-700"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Lịch sử thi ({history.length})</span>
          </button>
        </div>
      </div>

      {/* Modal: Quy tắc tính sao & Giới thiệu bạn bè */}
      {showStarRulesModal && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-xs space-y-3">
          <div className="flex items-center justify-between border-b border-amber-200 pb-2">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-amber-950">
              <Star className="h-4 w-4 text-amber-600 fill-amber-500" />
              <span>Quy tắc tính Sao &amp; Quyền lợi Mã giới thiệu ({referralCode})</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowStarRulesModal(false)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 cursor-pointer"
            >
              Đóng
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
                    <strong>+{r.stars} sao</strong>
                  </li>
                ))}
                <li>
                  • Thắng phòng <strong>Thách đấu nhận sao (5 câu)</strong>: Nhận{" "}
                  <strong>+{library.starRules.pvpBattleRewards.winnerStars} sao</strong>
                </li>
              </ul>
            </div>
            <div className="rounded-xl bg-white p-3.5 border border-amber-200">
              <div className="font-bold text-amber-900 mb-1.5">
                2. Giới thiệu bạn bè &amp; Đóng băng Streak:
              </div>
              <p className="text-slate-700 leading-relaxed">
                Khi bạn bè nhập Mã giới thiệu <strong>{referralCode}</strong>, cả hai nhận ngay{" "}
                <strong>+{library.starRules.referralRewardStars} sao</strong>. Bạn có thể dùng{" "}
                <strong>10 sao</strong> hoặc thẻ <strong>Đóng băng (FREEZE)</strong> để bảo toàn
                chuỗi ngày học nếu nghỉ 1 ngày.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2. PHẦN GIÁO VIÊN: KHO ĐỀ PDF / WORD & TRÌNH RÚT ĐỀ THEO MA TRẬN 3 PHẦN
         ===================================================================== */}
      {role === "teacher" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <div className="font-bold text-slate-800">
              Tùy chọn xuất bản File Word (.doc) &amp; Bản in PDF A4:
            </div>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSolutionsExport}
                onChange={(e) => setIncludeSolutionsExport(e.target.checked)}
              />
              <span>Kèm đáp án &amp; lời giải chi tiết 4 bước khi xuất Word / In PDF</span>
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Kho đề PDF & Word + Benchmark Cộng đồng */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
                    <BookOpen className="h-4 w-4 text-blue-600" />
                    <span>Kho Đề Thi Chuẩn (Xuất Word &amp; In PDF)</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Xuất file Word (.doc) để chỉnh sửa hoặc In bản PDF A4 chuẩn Bộ GD&amp;ĐT.
                  </p>
                </div>
                <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">
                  {library.documentRepository.length} bộ đề nổi bật
                </span>
              </div>

              <div className="space-y-2.5">
                {library.documentRepository.map((doc) => {
                  const exportQs = library.questions.filter(
                    (q) => q.subjectId === doc.subjectId && isValidQuestionContent(q),
                  );
                  return (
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
                          TB cộng đồng: {doc.communityAvgScore ?? 6.5}/10
                        </span>
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">
                          {(doc.communityAttempts ?? 12500).toLocaleString("vi-VN")} lượt làm
                        </span>
                      </div>
                      <div className="font-bold text-sm text-slate-900">{doc.title}</div>
                      <div className="text-xs text-slate-500">
                        Biên soạn: <strong>{doc.authorName}</strong> · {doc.questionCount} câu ·{" "}
                        {doc.durationMinutes} phút · {doc.downloads} lượt tải
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            openExamPrintablePdfWindow(doc.title, exportQs, includeSolutionsExport)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          <span>In PDF / Đáp án</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadExamAsWordFile(doc.title, exportQs, includeSolutionsExport)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 border border-blue-200 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Tải Word (.doc)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRole("student");
                            setActiveNav("tracks");
                            startSession("mock_exam", "chill_step", "all", doc.subjectId, doc.title);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Luyện từng câu</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Đóng góp đề thi & Bóc tách câu hỏi tự động */}
            <form
              onSubmit={handleImportRawText}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <div className="border-b border-slate-200 pb-2.5">
                <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
                  <Upload className="h-4 w-4 text-blue-600" />
                  <span>Đóng góp Đề thi &amp; Import Ngân hàng Câu hỏi</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Dán nội dung đề thi từ file Word/PDF hoặc chuỗi JSON thư viện để nạp thẳng vào Ngân
                  hàng câu hỏi.
                </p>
              </div>

              {importNotice && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">
                  {importNotice}
                </div>
              )}

              <textarea
                rows={8}
                value={rawPasteText}
                onChange={(e) => setRawPasteText(e.target.value)}
                placeholder={`Dán câu hỏi theo mẫu:\nCâu 1: Đạo hàm của hàm số $y = x^2$ là:\nA. $2x$\nB. $x$\nC. $2$\nD. $x^2$\nĐáp án: A\nGiải thích: Áp dụng công thức $(x^n)' = n.x^{n-1}$.`}
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs focus:border-blue-600 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Tự động nhận diện Lý thuyết vs Tính toán &amp; LaTeX.
                </span>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  + Nạp vào Ngân hàng ({currentSubject.name})
                </button>
              </div>
            </form>
          </div>

          {/* Trình Tạo Đề Theo Ma Trận 3 Phần */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 pb-2.5">
              <div>
                <h3 className="text-base font-extrabold text-indigo-950">
                  Trình Rút Đề Theo Ma Trận 3 Phần &amp; Xuất File Word / PDF ({library.questions.length} câu đã nạp · Danh mục 2.067 đề)
                </h3>
                <p className="text-xs text-slate-600">
                  Lọc theo Khối lớp (GRADE_10/11/12), Chương, Dạng toán vi mô và tùy chỉnh số câu
                  Phần I, Phần II, Phần III.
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
                      includeSolutionsExport,
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-blue-300 bg-white px-3 py-2 text-xs font-extrabold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Tải Word (.doc)</span>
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
                      includeSolutionsExport,
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-red-300 bg-white px-3 py-2 text-xs font-extrabold text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>In PDF / Đáp án</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCustomMatrixSession()}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Mở phòng thi đề này</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-5 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-700">Khối lớp kiến thức</label>
                <select
                  value={matrixGrade}
                  onChange={(e) => setMatrixGrade(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">Tất cả (Lớp 10 + 11 + 12)</option>
                  <option value="GRADE_12">Chỉ kiến thức Lớp 12</option>
                  <option value="GRADE_11">Chỉ kiến thức Lớp 11</option>
                  <option value="GRADE_10">Chỉ kiến thức Lớp 10</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Từ khóa Chương / Dạng toán
                </label>
                <input
                  value={matrixChapterKw}
                  onChange={(e) => setMatrixChapterKw(e.target.value)}
                  placeholder="VD: nguyên hàm, tọa độ..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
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
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Số câu Phần II (Đúng/Sai)
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={matrixTfCount}
                  onChange={(e) => setMatrixTfCount(Number(e.target.value) || 4)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Số câu Phần III (Trả lời ngắn)
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={matrixSaCount}
                  onChange={(e) => setMatrixSaCount(Number(e.target.value) || 6)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2B. DANH MỤC 2.067 ĐỀ THI THẬT (THPTQG + ĐGNL/ĐGTD)
         ===================================================================== */}
      {activeNav === "catalog" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <span className="font-bold text-slate-800">
              Tùy chọn xuất Word / In PDF từ Danh mục 2.067 đề:
            </span>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSolutionsExport}
                onChange={(e) => setIncludeSolutionsExport(e.target.checked)}
              />
              <span>Kèm đáp án &amp; lời giải 4 bước Linear Thinking</span>
            </label>
          </div>
          <ExamCatalogBrowser
            questions={library.questions}
            includeSolutionsOnExport={includeSolutionsExport}
            onLaunchExamPractice={(subId, title) => {
              setActiveNav("tracks");
              startSession("mock_exam", "chill_step", "all", subId, title);
            }}
          />
        </div>
      )}

      {/* =====================================================================
          3. PHẦN HỌC SINH: WIDGET CỘNG ĐỒNG VS CỦA BẠN + 4 LỘ TRÌNH + DUAL-MODE
         ===================================================================== */}
      {activeNav === "tracks" && (
        <div className="space-y-5">
          {/* Dual-Tab Stats Widget: Cộng đồng vs Của bạn */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase text-slate-700">
                  Thống kê Luyện tập môn {currentSubject.name}
                </span>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Cộng đồng đang luyện thi tích cực</span>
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
                  Cộng đồng
                </button>
                <button
                  type="button"
                  onClick={() => setStatsTab("personal")}
                  className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                    statsTab === "personal" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600"
                  }`}
                >
                  Của bạn
                </button>
              </div>
            </div>

            {statsTab === "community" ? (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-center">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-blue-700 font-mono">
                    {(currentSubject.communityAttempts ?? 329255).toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Lượt làm bài toàn quốc</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-indigo-700 font-mono">
                    {(currentSubject.communityMinutes ?? 5326636).toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Phút luyện tập tích lũy</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-emerald-700 font-mono">2.067</div>
                  <div className="text-[11px] text-slate-500">Đề chuẩn Ma trận 3 Phần</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-amber-700 font-mono">6.8 / 10</div>
                  <div className="text-[11px] text-slate-500">Điểm TB cộng đồng</div>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-center">
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-blue-700 font-mono">
                    {avgMyScore} / 10
                  </div>
                  <div className="text-[11px] text-slate-600">Điểm TB của bạn</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-indigo-700 font-mono">
                    {history.length}
                  </div>
                  <div className="text-[11px] text-slate-600">Bài bạn đã hoàn thành</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-emerald-700 font-mono">
                    {studyGoal.targetScore} / 10
                  </div>
                  <div className="text-[11px] text-slate-600">Mục tiêu đã đặt</div>
                </div>
                <div className="rounded-xl bg-blue-50/60 p-3">
                  <div className="text-lg font-extrabold text-orange-600 font-mono">
                    {streak.currentStreakDays} ngày
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Trạng thái hôm nay: {streak.todayStatus}
                  </div>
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
                      ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/20"
                      : "border-slate-200 bg-white hover:border-blue-300"
                  }`}
                >
                  <div>
                    <span className="inline-block rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-extrabold text-blue-800">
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

          {/* Subject Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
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
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400"
                  }`}
                >
                  {sub.name}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveNav("catalog")}
                className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
              >
                Mở Kho 2.067 đề thi →
              </button>
              <button
                type="button"
                onClick={() => setActiveNav("analytics")}
                className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                Xem Bản đồ Điểm Mạnh / Điểm Yếu →
              </button>
            </div>
          </div>

          {/* 3 Assessment Mode Cards */}
          {selectedMode === "overview" && (
            <div className="grid gap-4 md:grid-cols-3">
              {/* Mode 1: Vừa học vừa chill */}
              <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div>
                  <span className="inline-block rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-800">
                    Chế độ 1 · Vừa học vừa chill
                  </span>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    Luyện từng câu &amp; Giải thích 4 bước
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Không áp lực thời gian. Làm từng câu, bấm <strong>Check đáp án</strong> để xem
                    lời giải 4 bước Linear Thinking và hỏi Gia sư AI Socratic ngay.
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
                  Bắt đầu &quot;Vừa học vừa chill&quot; →
                </button>
              </div>

              {/* Mode 2: Học thi nghiêm túc */}
              <div className="flex flex-col justify-between rounded-2xl border border-blue-200 bg-white p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-blue-100 px-2.5 py-1 text-xs font-extrabold text-blue-800">
                      Chế độ 2 · Học thi nghiêm túc
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStarRulesModal(true)}
                      className="text-xs font-bold text-amber-600 hover:underline cursor-pointer"
                    >
                      Quy tắc tính sao
                    </button>
                  </div>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    Phòng Thi Thử THPT (Ma trận 3 Phần)
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Mô phỏng phòng thi máy CBT 90 phút: Có <strong>Máy tính Casio fx-580VN X</strong>,{" "}
                    <strong>Bảng Nháp</strong>, đủ 3 phần (MCQ + Đúng/Sai lũy tiến + Trả lời ngắn).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startSession("mock_exam", "serious_timed")}
                  className="w-full rounded-xl bg-blue-600 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  Vào phòng Thi nghiêm túc →
                </button>
              </div>

              {/* Mode 3: Thi đấu nhận sao */}
              <div className="flex flex-col justify-between rounded-2xl border border-amber-300 bg-amber-50/40 p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-amber-200 px-2.5 py-1 text-xs font-extrabold text-amber-900">
                      Chế độ 3 · PvP 5 câu
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStarRulesModal(true)}
                      className="text-xs font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      Quy tắc tính sao
                    </button>
                  </div>
                  <h3 className="mt-3 text-lg font-extrabold text-slate-900">
                    Thi đấu nhận sao (5 câu ngắn)
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Phòng thi nhanh 5 phút / 5 câu. Cho phép tách riêng{" "}
                    <strong>Chỉ ôn Lý thuyết</strong> để rèn phản xạ ghi điểm nhanh.
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs">
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        checked={pvpFilterKind === "theory"}
                        onChange={() => setPvpFilterKind("theory")}
                      />
                      <span>Chỉ câu hỏi Lý thuyết (Phản xạ nhanh)</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        checked={pvpFilterKind === "all"}
                        onChange={() => setPvpFilterKind("all")}
                      />
                      <span>Tổng hợp Lý thuyết + Bài tập tính toán</span>
                    </label>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startSession("pvp_battle", "pvp_5q", pvpFilterKind)}
                  className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Vào phòng Thách đấu 5 câu →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          4. PHÒNG THI CBT TƯƠNG TÁC (3 Dạng câu hỏi + KaTeX + Casio + Bảng Nháp + AI Socratic)
         ===================================================================== */}
      {inExamView && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          {/* Top CBT Exam Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase text-blue-600">
                  {currentTrack.title} · Môn {currentSubject.name}
                </span>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-extrabold ${
                    executionMode === "chill_step"
                      ? "bg-emerald-100 text-emerald-800"
                      : executionMode === "serious_timed"
                        ? "bg-red-100 text-red-800"
                        : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {executionMode === "chill_step"
                    ? "Vừa học vừa chill (Check từng câu)"
                    : executionMode === "serious_timed"
                      ? `Học thi nghiêm túc · ${formatTimer(remainingSeconds)}`
                      : `Thách đấu 5 câu · ${formatTimer(remainingSeconds)}`}
                </span>
              </div>
              <h3 className="mt-1 text-lg font-extrabold text-slate-900">
                {sessionTitle ||
                  (selectedMode === "pvp_battle"
                    ? `Phòng Thách đấu nhận sao (${activeQuestions.length} câu)`
                    : selectedMode === "mock_exam"
                      ? `Đề Thi thử THPT chuẩn Ma trận 3 Phần (${activeQuestions.length} câu)`
                      : `Luyện tập theo chuyên đề (${activeQuestions.length} câu)`)}
              </h3>
            </div>

            {/* CBT Utility Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadExamAsWordFile(
                    sessionTitle || `Đề ${currentSubject.name}`,
                    activeQuestions,
                    true,
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Tải Word</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openExamPrintablePdfWindow(
                    sessionTitle || `Đề ${currentSubject.name}`,
                    activeQuestions,
                    true,
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>In PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCalculator((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showCalculator
                    ? "border-blue-600 bg-blue-50 text-blue-800"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400"
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                <span>Casio fx-580</span>
              </button>
              <button
                type="button"
                onClick={() => setShowScratchpad((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showScratchpad
                    ? "border-amber-600 bg-amber-50 text-amber-900"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-400"
                }`}
              >
                <NotebookPen className="h-3.5 w-3.5" />
                <span>Bảng Nháp</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedMode("overview");
                  setActiveNav("tracks");
                }}
                className="rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                ← Quay lại
              </button>
            </div>
          </div>

          {/* Floating / Inline Scientific Calculator & Scratchpad Drawer */}
          {(showCalculator || showScratchpad) && (
            <div className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
              {showCalculator && (
                <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 text-white space-y-2.5">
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
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                    <span>Bảng Nháp trên màn hình (Ghi dữ kiện, biến đổi nhanh)</span>
                    <button
                      type="button"
                      onClick={() => setScratchpadText("")}
                      className="text-[11px] text-red-600 hover:underline cursor-pointer"
                    >
                      Xóa nháp
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    value={scratchpadText}
                    onChange={(e) => setScratchpadText(e.target.value)}
                    placeholder="Ghi nháp các bước tính, bảng xét dấu y', hoặc dữ kiện đề bài tại đây..."
                    className="w-full rounded-lg border border-amber-200 bg-white p-2.5 font-mono text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Questions List */}
          <div className="space-y-4">
            {activeQuestions.map((q, idx) => {
              const fmt = q.format || "mcq";
              const picked = userAnswers[q.id];
              const isFlagged = Boolean(flaggedQuestionIds[q.id]);
              const showExplanationNow =
                isSubmitted || (executionMode === "chill_step" && Boolean(checkedQuestionIds[q.id]));
              const chatHistory = aiChats[q.id] || [];
              const isAiLoading = Boolean(aiLoadingIds[q.id]);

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
                      <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {fmt === "true_false"
                          ? "Phần II · Đúng/Sai 4 ý (1.0đ)"
                          : fmt === "short_answer"
                            ? "Phần III · Trả lời ngắn"
                            : "Phần I · Trắc nghiệm 4 lựa chọn"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          q.questionType === "theory"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-purple-100 text-purple-800"
                        }`}
                      >
                        {q.questionType === "theory" ? "Lý thuyết" : "Tính toán"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFlaggedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          isFlagged
                            ? "bg-amber-200 text-amber-900"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        <Flag className="h-3 w-3" />
                        <span>{isFlagged ? "Đã đánh dấu" : "Đánh dấu xem lại"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportQuestionError(q.id)}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        <span>{q.reportedError ? "Đã báo lỗi" : "Báo lỗi"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Question Stem rendered with KaTeX */}
                  <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                    <MathRenderer text={q.content} />
                  </div>

                  {/* Micro-Skill 8-Field Metadata Strip */}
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

                  {/* Safe Image Rendering with no-referrer & fallback */}
                  <QuestionImage
                    src={q.imageUrl}
                    alt={`Hình minh họa câu ${idx + 1} - ${q.topic || currentSubject.name}`}
                  />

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
                            <span className="leading-relaxed">
                              <MathRenderer text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* FORMAT 2: PHẦN II - Trắc nghiệm Đúng / Sai 4 mệnh đề a, b, c, d */}
                  {fmt === "true_false" && q.statements && (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-extrabold">
                          <tr>
                            <th className="p-2.5 text-left">PHÁT BIỂU MỆNH ĐỀ</th>
                            <th className="p-2.5 text-center w-20">ĐÚNG</th>
                            <th className="p-2.5 text-center w-20">SAI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {q.statements.map((st) => {
                            const userMap = tfAnswers[q.id] || {};
                            const chosen = userMap[st.id];
                            return (
                              <tr key={st.id} className="bg-white">
                                <td className="p-2.5 font-medium text-slate-900">
                                  <strong className="mr-1.5 text-blue-700">{st.id})</strong>
                                  <MathRenderer text={st.text} />
                                  {showExplanationNow && (
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                          st.isTrue
                                            ? "bg-emerald-100 text-emerald-800"
                                            : "bg-amber-100 text-amber-900"
                                        }`}
                                      >
                                        Đáp án: {st.isTrue ? "ĐÚNG" : "SAI"}
                                      </span>
                                      {st.questionCategory && (
                                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                          {st.questionCategory}
                                        </span>
                                      )}
                                    </div>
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

                  {/* FORMAT 3: PHẦN III - Trả lời ngắn điền đáp số + ANSWER PREVIEW */}
                  {fmt === "short_answer" && (
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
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
                      <span className="rounded-lg bg-white border border-slate-200 px-2.5 py-1 font-mono text-[11px] text-slate-600">
                        ANSWER PREVIEW: <strong>{shortAnswers[q.id] || "—"}</strong>
                      </span>
                      {showExplanationNow && (
                        <span className="rounded-lg bg-emerald-100 px-3 py-1 font-mono font-extrabold text-emerald-900">
                          Đáp số chuẩn: {q.shortAnswerValue}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Quick action bar: Vault, Peer Help, Check 4-step OR Ask Socratic AI anytime */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {onSaveQuestionToVault && (
                      <button
                        type="button"
                        onClick={() => onSaveQuestionToVault(q)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span>Lưu vào Thư viện</span>
                      </button>
                    )}
                    {onRequestPeerHelp && (
                      <button
                        type="button"
                        onClick={() => onRequestPeerHelp(q)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        <HandHelping className="h-3.5 w-3.5" />
                        <span>Nhờ Bạn giỏi / Thầy</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isAiLoading}
                      onClick={() => handleAskAi(q)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>
                        {isAiLoading
                          ? "Gia sư AI đang phân tích..."
                          : "Hỏi Gia sư AI giải thích sâu hơn"}
                      </span>
                    </button>
                    {executionMode === "chill_step" && !isSubmitted && (
                      <button
                        type="button"
                        onClick={() =>
                          setCheckedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        {checkedQuestionIds[q.id]
                          ? "Ẩn lời giải câu này"
                          : "Check đáp án & Xem giải thích 4 bước"}
                      </button>
                    )}
                  </div>

                  {/* 4-Step Visual Explanation (Linear Thinking) */}
                  {showExplanationNow && (
                    <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs space-y-2.5">
                      <div className="border-b border-emerald-200 pb-2 font-extrabold text-emerald-950">
                        Lời giải tư duy 4 bước (Linear Thinking)
                      </div>

                      {q.structuredExplanation ? (
                        <div className="space-y-2 text-slate-800 leading-relaxed">
                          <div>
                            <strong>1. Thông tin đề bài cho:</strong>{" "}
                            <MathRenderer text={q.structuredExplanation.givenInfo} />
                          </div>
                          <div>
                            <strong>2. Hiểu câu hỏi &amp; Nhận diện dạng toán:</strong>{" "}
                            <MathRenderer text={q.structuredExplanation.conceptHint} />
                          </div>
                          <div>
                            <strong>3. Hướng dẫn cách làm từng bước:</strong>{" "}
                            <div className="mt-1">
                              <MathRenderer text={q.structuredExplanation.stepByStep} />
                            </div>
                          </div>
                          {q.structuredExplanation.commonTrap && (
                            <div className="rounded-lg border border-amber-200 bg-amber-100/70 p-2.5 text-amber-950">
                              <strong>4. Bẫy phòng thi cần tránh:</strong>{" "}
                              <MathRenderer text={q.structuredExplanation.commonTrap} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-slate-700 leading-relaxed">
                          <MathRenderer
                            text={q.explanation}
                            fallbackText={`Đáp án chuẩn: ${
                              q.correctOptionId || q.shortAnswerValue || "Xem bảng mệnh đề"
                            }. Bấm "Hỏi Gia sư AI giải thích sâu hơn" để AI hướng dẫn chi tiết từng bước theo dạng toán ${
                              q.questionCategory || q.topic || "này"
                            }.`}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Socratic RAG AI Tutor Interactive Thread */}
                  {(chatHistory.length > 0 || isAiLoading) && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs space-y-2.5">
                      <div className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                        <Bot className="h-4 w-4 text-indigo-600" />
                        <span>Gia sư AI Socratic (Gợi mở tư duy 3 nấc)</span>
                      </div>
                      <div className="space-y-2">
                        {chatHistory.map((msg, mIdx) => (
                          <div
                            key={mIdx}
                            className={`rounded-lg p-2.5 leading-relaxed ${
                              msg.role === "user"
                                ? "bg-white border border-indigo-200 text-slate-900 font-semibold"
                                : "bg-indigo-100/70 text-indigo-950"
                            }`}
                          >
                            <span className="font-bold mr-1">
                              {msg.role === "user" ? "Bạn:" : "Gia sư AI:"}
                            </span>
                            <MathRenderer text={msg.text} />
                          </div>
                        ))}
                        {isAiLoading && (
                          <div className="rounded-lg bg-indigo-100/70 p-2.5 text-indigo-800 font-semibold">
                            Gia sư AI đang suy luận theo dữ liệu bài toán...
                          </div>
                        )}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const msg = (aiFollowUpInputs[q.id] || "").trim();
                          if (!msg || isAiLoading) return;
                          handleAskAi(q, msg);
                        }}
                        className="flex gap-2 pt-1"
                      >
                        <input
                          value={aiFollowUpInputs[q.id] || ""}
                          onChange={(e) =>
                            setAiFollowUpInputs((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          placeholder="Hỏi tiếp Gia sư AI (VD: Em chưa hiểu bước 2, hoặc Cho em xem kết quả cuối)..."
                          className="flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isAiLoading}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="h-3 w-3" />
                          <span>Hỏi tiếp</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            {!isSubmitted ? (
              <button
                type="button"
                onClick={submitSession}
                className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
              >
                Nộp bài &amp; Chấm điểm nhận Sao
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-xl bg-emerald-100 px-4 py-2 text-sm font-extrabold text-emerald-900">
                  Đã hoàn thành bài làm! Chuỗi Streak hôm nay đã được ghi nhận.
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
                  Làm đề mới
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          5. TRUNG TÂM QUẢN LÝ LUYỆN TẬP, STREAK 3 TRẠNG THÁI & BẢN ĐỒ VI KỸ NĂNG
         ===================================================================== */}
      {activeNav === "analytics" && (
        <div className="space-y-5">
          {/* Top Goal & Countdown Banner */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-blue-600">Mục tiêu của bạn</span>
                <button
                  type="button"
                  onClick={() => setShowGoalEditor((v) => !v)}
                  className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  {showGoalEditor ? "Đóng" : "Chỉnh sửa"}
                </button>
              </div>
              <div className="text-base font-extrabold text-slate-900">
                {studyGoal.targetExamName}
              </div>
              <div className="text-xs text-slate-500">Tổ hợp: {studyGoal.targetBlock}</div>
              <div className="pt-1 text-2xl font-extrabold text-emerald-700 font-mono">
                {studyGoal.targetScore} / 10 điểm
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-1.5">
              <div className="text-xs font-bold uppercase text-amber-600">
                Đếm ngược Lịch thi dự kiến
              </div>
              <div className="text-base font-extrabold text-slate-900">
                Ngày thi: {studyGoal.targetExamDate}
              </div>
              <div className="text-xs text-slate-500">Mỗi ngày 1 đề ngắn là đủ để bứt phá</div>
              <div className="pt-1 text-2xl font-extrabold text-amber-600 font-mono">
                Còn lại {daysUntilExam} ngày
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-1.5">
              <div className="text-xs font-bold uppercase text-orange-600">
                Độ chăm chỉ &amp; Streak 3 trạng thái
              </div>
              <div className="text-base font-extrabold text-slate-900">
                Chuỗi hiện tại: {streak.currentStreakDays} ngày liên tiếp
              </div>
              <div className="text-xs text-slate-500">
                Kỷ lục cao nhất: {streak.bestStreakDays} ngày · Thẻ Đóng băng: {streak.freezeTokens}
              </div>
              <div className="pt-1 text-2xl font-extrabold text-blue-700 font-mono">
                Điểm TB: {avgMyScore || "7.6"} / 10
              </div>
            </div>
          </div>

          {/* Inline Study Goal Editor */}
          {showGoalEditor && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 grid gap-3 sm:grid-cols-4 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-700">Tên kỳ thi mục tiêu</label>
                <input
                  value={studyGoal.targetExamName}
                  onChange={(e) =>
                    setStudyGoal((prev) => ({ ...prev, targetExamName: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Khối xét tuyển</label>
                <input
                  value={studyGoal.targetBlock}
                  onChange={(e) =>
                    setStudyGoal((prev) => ({ ...prev, targetBlock: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Ngày thi dự kiến</label>
                <input
                  type="date"
                  value={studyGoal.targetExamDate}
                  onChange={(e) =>
                    setStudyGoal((prev) => ({ ...prev, targetExamDate: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Điểm mục tiêu</label>
                <input
                  type="number"
                  step="0.1"
                  min={1}
                  max={10}
                  value={studyGoal.targetScore}
                  onChange={(e) =>
                    setStudyGoal((prev) => ({
                      ...prev,
                      targetScore: Number(e.target.value) || 9.0,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono font-bold"
                />
              </div>
            </div>
          )}

          {/* 3-State Weekly Streak Strip (STREAK / FREEZE / NOT_STREAK) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Lịch Streak Tuần Này (3 Trạng thái: STREAK · FREEZE · NOT_STREAK)
                </h3>
                <p className="text-xs text-slate-500">
                  Hoàn thành 1 bài luyện tập mỗi ngày để đạt STREAK, hoặc dùng FREEZE để bảo toàn
                  chuỗi ngày học.
                </p>
              </div>
              <button
                type="button"
                onClick={activateStreakFreeze}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
              >
                <Snowflake className="h-3.5 w-3.5" />
                <span>Kích hoạt FREEZE hôm nay</span>
              </button>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {streak.weeklyDays.map((day) => {
                const isStreak = day.status === "STREAK";
                const isFreeze = day.status === "FREEZE";
                return (
                  <div
                    key={day.date}
                    className={`flex flex-col items-center justify-center rounded-xl border p-2.5 text-center ${
                      isStreak
                        ? "border-orange-300 bg-orange-50 text-orange-900"
                        : isFreeze
                          ? "border-sky-300 bg-sky-50 text-sky-900"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                    }`}
                  >
                    <span className="text-xs font-extrabold">{day.label}</span>
                    <div className="my-1">
                      {isStreak ? (
                        <Flame className="h-4 w-4 text-orange-600" />
                      ) : isFreeze ? (
                        <Snowflake className="h-4 w-4 text-sky-600" />
                      ) : (
                        <CircleDashed className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                    <span className="text-[10px] font-bold font-mono">{day.status}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mastery Tree */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Trợ lý Phân tích Điểm Mạnh &amp; Điểm Yếu theo Chương / Bài học (
                  {currentSubject.name})
                </h3>
                <p className="text-xs text-slate-500">
                  Các chương có tỷ lệ đúng dưới 70% được đánh dấu để bạn bấm luyện bù ngay.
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
                        : "border border-slate-200 bg-slate-50 text-slate-700"
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 font-extrabold uppercase">
                  <tr>
                    <th className="p-3 text-left">Chương &amp; Các bài học thành phần</th>
                    <th className="p-3 text-right w-28">Đã làm</th>
                    <th className="p-3 text-right w-36">Tỷ lệ đúng (%)</th>
                    <th className="p-3 text-right w-40">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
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
                            className={`inline-block rounded-md px-2 py-0.5 font-extrabold ${
                              isWeak
                                ? "bg-red-100 text-red-800"
                                : acc >= 80
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {acc}% {isWeak ? "Cần bù lỗ hổng" : "Vững"}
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
                            {isWeak ? "Luyện bù lỗ hổng" : "Luyện nâng cao"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Micro-Skill & Bloom Taxonomy Warehouse Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Kho Dữ Liệu Dạng Toán Vi Mô (Micro-Skill &amp; Bloom Taxonomy) — Môn{" "}
                  {currentSubject.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Phân loại chi tiết theo Khối lớp, Chương, Bài học và Dạng toán cụ thể để luyện bù
                  chuyên sâu.
                </p>
              </div>
              <span className="rounded-lg bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-800">
                {microSkillStats.length} dạng toán vi mô đã lập chỉ mục
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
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
                <tbody className="divide-y divide-slate-200">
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
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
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
                          Luyện dạng này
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
          6. LỚP HỌC TRỰC TUYẾN & HỎI ĐÁP CHẾ ĐỘ ẨN DANH
         ===================================================================== */}
      {activeNav === "classrooms" && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Classroom Search & List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">Tìm kiếm Lớp học</h3>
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
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-sm text-slate-900">{cls.name}</span>
                      <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                        Lớp {cls.grade}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      GV: {cls.teacherName} · {cls.memberCount} thành viên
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

          {/* Right: Inside Selected Classroom */}
          {activeClassroom && (
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Bài thi trong lớp — {activeClassroom.name}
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
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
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
                          startSession(
                            "mock_exam",
                            "serious_timed",
                            "all",
                            ex.subjectId,
                            ex.title,
                          );
                        }}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Làm bài ngay →
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="border-b border-slate-200 pb-2.5">
                  <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
                    <MessageSquare className="h-4 w-4 text-blue-600" />
                    <span>Câu hỏi thảo luận trong lớp (Hỗ trợ Chế độ ẩn danh)</span>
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
                      <span>Đăng ở Chế độ ẩn danh</span>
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
                          {d.isAnonymous ? "Chế độ ẩn danh" : d.authorAlias}
                        </span>
                        <span>{d.createdAt}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-900">
                        <MathRenderer text={d.content} />
                      </div>

                      <div className="space-y-1.5 border-t border-slate-200 pt-2">
                        {d.comments.map((cm) => (
                          <div
                            key={cm.id}
                            className="rounded-lg bg-white p-2 border border-slate-200 text-xs"
                          >
                            <span className="font-bold text-blue-700">{cm.authorName}: </span>
                            <span className="text-slate-700">
                              <MathRenderer text={cm.content} />
                            </span>
                          </div>
                        ))}
                        <div className="flex gap-1.5 pt-1">
                          <input
                            value={replyTexts[d.id] || ""}
                            onChange={(e) =>
                              setReplyTexts((prev) => ({ ...prev, [d.id]: e.target.value }))
                            }
                            placeholder="Viết phản hồi / giải đáp..."
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
            <Award className="h-4 w-4 text-amber-600" />
            <span>Lịch sử làm bài &amp; Nhận Sao</span>
          </h3>
          {history.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Bạn chưa có lượt làm bài nào. Hãy chọn một lộ trình hoặc vào phòng Thách đấu 5 câu để
              nhận Sao và tích lũy XP!
            </p>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3.5 text-xs"
                >
                  <div>
                    <div className="font-extrabold text-slate-900">{h.title}</div>
                    <div className="text-slate-500">
                      Thời gian: {h.completedAt} · Đạt {h.correctCount}/{h.totalQuestions} điểm câu
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-blue-50 px-3 py-1 font-extrabold text-blue-800 font-mono">
                      Điểm: {h.score10} / 10
                    </span>
                    <span className="rounded-lg bg-amber-100 px-3 py-1 font-extrabold text-amber-900 font-mono">
                      +{h.starsEarned} sao
                    </span>
                    {h.xpEarned && (
                      <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-bold text-indigo-800 font-mono">
                        +{h.xpEarned} XP
                      </span>
                    )}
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
