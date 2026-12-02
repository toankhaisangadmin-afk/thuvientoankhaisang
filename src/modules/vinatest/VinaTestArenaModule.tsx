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
  HandHelping,
  History,
  Keyboard,
  NotebookPen,
  Play,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Star,
  Target,
  Trophy,
  Upload,
  Users,
  Wand2,
  X,
} from "lucide-react";
import {
  gradePracticeExamWithAiEdge,
  previewOrCommitLibraryImportEdge,
  queryLibraryQuestionsEdge,
} from "../../adapters/cloudflareEdgeClient";
import { ToanKhaiSangCatalogBrowser } from "../toankhaisang/ToanKhaiSangCatalogBrowser";
import { canonicalQuestionToMcq } from "../toankhaisang/toankhaisang-mappers";
import { MathRenderer, QuestionImage } from "./MathRenderer";
import { ScientificCalculator } from "./ScientificCalculator";
import { MultimediaWhiteboard } from "./MultimediaWhiteboard";
import {
  analyzeMicroSkillWarehouse,
  buildCustomMatrixExam,
  buildSocraticRagTutorPrompt,
  downloadExamAsWordFile,
  isValidQuestionContent,
  mergeVinaTestLibrary,
  openExamPrintablePdfWindow,
  parseRawExamTextToQuestions,
  reconcileLibraryWithSeed,
} from "./vinatest-importer";
import seedDataRaw from "./vinatest-seed-data.json";
import type {
  ExamAttemptRecord,
  MultipleChoiceQuestion,
  PersistedUserDatabase,
  PracticeAiGradeResult,
  PracticeExecutionMode,
  QuestionKind,
  StreakDayRecord,
  StreakState,
  StudyGoalConfig,
  VinaTestDataLibrary,
} from "./vinatest-types";

const initialLibrary = seedDataRaw as unknown as VinaTestDataLibrary;

export interface ToanKhaiSangArenaProps {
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
    onChunk?: (partialText: string) => void,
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
  /** Chuyển nhanh sang Xưởng Đề Cloud của Giáo viên */
  onOpenTeacherStudio?: () => void;
  /** Chuyển nhanh sang Lớp Học Cloud 2 chiều */
  onOpenClassrooms?: () => void;
  /** Báo cho App shell biết khi học sinh đang vào phòng thi CBT Zen */
  onExamStateChange?: (inExam: boolean) => void;
}

interface AiChatMessage {
  role: "user" | "assistant";
  text: string;
}

interface SubmissionDualGradeSnapshot {
  attemptId: string;
  examTitle: string;
  subjectName: string;
  mode: string;
  teacherScore10: number;
  totalQuestions: number;
  totalPointsEarned: number;
  starsEarned: number;
  xpEarned: number;
  partStats: {
    mcqCorrect: number;
    mcqTotal: number;
    tfPoints: number;
    tfTotal: number;
    shortCorrect: number;
    shortTotal: number;
  };
  questionsSummary: Array<{
    index: number;
    format: "mcq" | "true_false" | "short_answer";
    topic: string;
    content: string;
    studentAnswer: string;
    teacherKey: string;
    teacherPoints: number;
    explanation: string;
  }>;
}

function buildDefaultWeeklyDays(): StreakDayRecord[] {
  const labels = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const now = new Date();
  const dayIdx = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
  return labels.map((label, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (dayIdx - idx));
    const iso = d.toISOString().slice(0, 10);
    return { date: iso, label, status: "NOT_STREAK" };
  });
}

function createDefaultStreak(goal: StudyGoalConfig): StreakState {
  return {
    currentStreakDays: goal.currentStreakDays || 0,
    bestStreakDays: goal.bestStreakDays || 0,
    freezeTokens: 0,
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

export type VinaTestArenaProps = ToanKhaiSangArenaProps;

export default function ToanKhaiSangArenaModule({
  currentUser,
  currentUserName,
  initialDatabase,
  onDatabaseChange,
  onAskAiTutor,
  externalCustomExam,
  onSaveQuestionToVault,
  onRequestPeerHelp,
  onOpenTeacherStudio,
  onOpenClassrooms,
  onExamStateChange,
}: ToanKhaiSangArenaProps) {
  const defaultGoal: StudyGoalConfig = {
    targetExamName: initialLibrary.defaultStudyGoal?.targetExamName || "Kỳ thi Tốt nghiệp THPT & ĐGNL 2027",
    targetExamDate: initialLibrary.defaultStudyGoal?.targetExamDate || "2027-06-11",
    targetBlock: initialLibrary.defaultStudyGoal?.targetBlock || "A00 (Toán - Lý - Hóa)",
    targetScore: initialLibrary.defaultStudyGoal?.targetScore || 9.0,
    currentStreakDays: 0,
    bestStreakDays: 0,
  };

  const [library, setLibrary] = useState<VinaTestDataLibrary>(() =>
    reconcileLibraryWithSeed(initialDatabase?.library, initialLibrary),
  );
  const [stars, setStars] = useState<number>(
    () => initialDatabase?.stars ?? 0,
  );
  const [xp, setXp] = useState<number>(() => initialDatabase?.xp ?? 0);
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
    "tracks" | "catalog" | "pvp" | "analytics" | "matrix" | "history"
  >("tracks");

  // Community vs Personal Stats widget tab
  const [statsTab, setStatsTab] = useState<"community" | "personal">("personal");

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
  const [focusedQuestionIdx, setFocusedQuestionIdx] = useState<number>(0);
  const questionCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [userAnswers, setUserAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, Record<string, boolean>>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Record<string, boolean>>({});
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Record<string, boolean>>({});
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [submissionReport, setSubmissionReport] = useState<SubmissionDualGradeSnapshot | null>(null);
  const [practiceAiGrade, setPracticeAiGrade] = useState<PracticeAiGradeResult>({ status: "idle" });

  // Socratic RAG AI Tutor chat state per question
  const [aiChats, setAiChats] = useState<Record<string, AiChatMessage[]>>({});
  const [aiLoadingIds, setAiLoadingIds] = useState<Record<string, boolean>>({});
  const [aiFollowUpInputs, setAiFollowUpInputs] = useState<Record<string, string>>({});

  // In-Exam CBT Tools (Máy tính khoa học ảo + Bảng đa phương tiện vẽ hình)
  const [showCalculator, setShowCalculator] = useState<boolean>(false);
  const [showWhiteboard, setShowWhiteboard] = useState<boolean>(false);

  // Matrix Builder, Export Options & Import state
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
  const [sessionNotice, setSessionNotice] = useState<string>("");

  // Rehydrate if user switches profile in parent App OR when newly approved Cloud questions arrive
  const lastUidRef = useRef<string | undefined>(currentUser?.uid);
  useEffect(() => {
    if (currentUser?.uid !== lastUidRef.current) {
      lastUidRef.current = currentUser?.uid;
      setLibrary(reconcileLibraryWithSeed(initialDatabase?.library, initialLibrary));
      setStars(initialDatabase?.stars ?? 0);
      setXp(initialDatabase?.xp ?? 0);
      setHistory(initialDatabase?.history || []);
      const nextGoal = initialDatabase?.studyGoal || defaultGoal;
      setStudyGoal(nextGoal);
      setStreak(initialDatabase?.streak || createDefaultStreak(nextGoal));
      return;
    }
    const incomingQs = initialDatabase?.library?.questions;
    if (Array.isArray(incomingQs) && incomingQs.length > 0) {
      setLibrary((prev) => {
        const existingIds = new Set(prev.questions.map((q) => q.id));
        const newValid = incomingQs.filter(
          (q) => q && q.id && !existingIds.has(q.id) && isValidQuestionContent(q),
        );
        if (newValid.length === 0) return prev;
        return {
          ...prev,
          questions: [...newValid, ...prev.questions],
        };
      });
    }
  }, [currentUser?.uid, initialDatabase]);

  // Hydrate canonical approved questions from Cloudflare D1 + KV on mount
  useEffect(() => {
    let active = true;
    queryLibraryQuestionsEdge({ approvalStatus: "approved", limit: 80 })
      .then((res) => {
        if (!active || !res.questions || res.questions.length === 0) return;
        const mapped = res.questions.map(canonicalQuestionToMcq).filter(isValidQuestionContent);
        if (mapped.length === 0) return;
        setLibrary((prev) => {
          const seenIds = new Set(prev.questions.map((q) => q.id));
          const seenContents = new Set(prev.questions.map((q) => q.content.trim()));
          const additions = mapped.filter(
            (q) => !seenIds.has(q.id) && !seenContents.has(q.content.trim()),
          );
          if (additions.length === 0) return prev;
          return {
            ...prev,
            questions: [...additions, ...prev.questions],
          };
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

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
    onExamStateChange?.(inExamView);
    return () => onExamStateChange?.(false);
  }, [inExamView, onExamStateChange]);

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

  // Keyboard shortcuts inside Zen CBT Exam Room (1-4 select A-D, arrows navigate, M flags)
  useEffect(() => {
    if (!inExamView || isSubmitted || activeQuestions.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const q = activeQuestions[focusedQuestionIdx];
      if (!q) return;

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        const nextIdx = Math.min(activeQuestions.length - 1, focusedQuestionIdx + 1);
        setFocusedQuestionIdx(nextIdx);
        const nextQ = activeQuestions[nextIdx];
        if (nextQ) {
          questionCardRefs.current[nextQ.id]?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }
        return;
      }

      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const prevIdx = Math.max(0, focusedQuestionIdx - 1);
        setFocusedQuestionIdx(prevIdx);
        const prevQ = activeQuestions[prevIdx];
        if (prevQ) {
          questionCardRefs.current[prevQ.id]?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }
        return;
      }

      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setFlaggedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
        return;
      }

      if ((q.format || "mcq") === "mcq" && ["1", "2", "3", "4"].includes(e.key)) {
        const optionMap: Record<string, "A" | "B" | "C" | "D"> = {
          "1": "A",
          "2": "B",
          "3": "C",
          "4": "D",
        };
        const chosenOpt = optionMap[e.key];
        if (chosenOpt && q.options?.some((o) => o.id === chosenOpt)) {
          e.preventDefault();
          setUserAnswers((prev) => ({ ...prev, [q.id]: chosenOpt }));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inExamView, isSubmitted, activeQuestions, focusedQuestionIdx]);

  const referralCode =
    currentUser?.uid?.slice(0, 10).toUpperCase() || "TKS-KHAISANG";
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
      library.subjects.find((s) => s.id === selectedSubjectId) ||
      trackSubjects[0] ||
      library.subjects[0],
    [library.subjects, trackSubjects, selectedSubjectId],
  );

  const microSkillStats = useMemo(
    () => analyzeMicroSkillWarehouse(library.questions, currentSubject.id),
    [library.questions, currentSubject.id],
  );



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

  // Start a Practice / Mock Exam / PvP 5-question session (chọn câu đúng chuẩn từng môn, ưu tiên dữ liệu chuẩn D1)
  function startSession(
    mode: "topic" | "mock_exam" | "pvp_battle",
    execMode: PracticeExecutionMode = "chill_step",
    filterKind: "all" | QuestionKind = "all",
    customSubjectId?: string,
    customTitle?: string,
    prefetchedPool?: MultipleChoiceQuestion[],
  ) {
    const targetSubId = customSubjectId || currentSubject.id;
    setSessionNotice("");

    if (customSubjectId) {
      setSelectedSubjectId(customSubjectId);
      const currentHasSubject = currentTrack?.subjects.includes(customSubjectId);
      if (!currentHasSubject) {
        const preferredTrackOrder =
          customSubjectId === "biology"
            ? ["track-y-khoa", "track-lop-12"]
            : customSubjectId === "dgnl"
              ? ["track-quan-doi-cong-an", "track-lop-12"]
              : ["track-lop-12", "track-y-khoa", "track-quan-doi-cong-an", "track-lop-9"];
        const matchingTrack =
          preferredTrackOrder
            .map((tid) => library.tracks.find((t) => t.id === tid && t.subjects.includes(customSubjectId)))
            .find(Boolean) ||
          library.tracks.find((t) => t.subjects.includes(customSubjectId));
        if (matchingTrack) {
          setSelectedTrackId(matchingTrack.id);
        }
      }
    }

    let pool =
      prefetchedPool && prefetchedPool.length > 0
        ? prefetchedPool.filter(isValidQuestionContent)
        : library.questions.filter(
            (q) => q.subjectId === targetSubId && isValidQuestionContent(q),
          );
    if (pool.length === 0) {
      pool = initialLibrary.questions.filter(
        (q) => q.subjectId === targetSubId && isValidQuestionContent(q),
      );
    }

    if (pool.length === 0) {
      const targetSubName =
        library.subjects.find((s) => s.id === targetSubId)?.name || targetSubId;
      setSessionNotice(
        `Chưa có câu hỏi luyện tập trực tuyến cho môn ${targetSubName} trong bộ nhớ hiện tại. Vui lòng nạp thêm câu hỏi hoặc chọn môn khác.`,
      );
      return;
    }

    if (mode === "pvp_battle" && filterKind !== "all") {
      const byKind = pool.filter((q) => q.questionType === filterKind);
      if (byKind.length > 0) pool = byKind;
    }

    const count = mode === "pvp_battle" ? Math.min(5, pool.length) : Math.min(22, pool.length);
    setActiveQuestions(pool.slice(0, count));
    setFocusedQuestionIdx(0);
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setSubmissionReport(null);
    setPracticeAiGrade({ status: "idle" });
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
    setFocusedQuestionIdx(0);
    setUserAnswers({});
    setTfAnswers({});
    setShortAnswers({});
    setCheckedQuestionIds({});
    setFlaggedQuestionIds({});
    setIsSubmitted(false);
    setSubmissionReport(null);
    setPracticeAiGrade({ status: "idle" });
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

  function getTeacherCanonicalAnswerText(q: MultipleChoiceQuestion): string {
    const fmt = q.format || "mcq";
    if (fmt === "short_answer") return q.shortAnswerValue || "(Chưa có đáp số chuẩn)";
    if (fmt === "true_false" && q.statements) {
      return q.statements
        .map((st) => `${st.id}) ${st.isTrue ? "Đúng" : "Sai"}`)
        .join(", ");
    }
    return q.correctOptionId || "(Chưa có đáp án)";
  }

  async function runAiPracticeGrading(snapshot: SubmissionDualGradeSnapshot) {
    setPracticeAiGrade({ status: "loading" });
    try {
      const aiRes = await gradePracticeExamWithAiEdge({
        examTitle: snapshot.examTitle,
        subjectName: snapshot.subjectName,
        studentName: displayName,
        mode: snapshot.mode,
        teacherScore10: snapshot.teacherScore10,
        totalQuestions: snapshot.totalQuestions,
        totalPointsEarned: snapshot.totalPointsEarned,
        partStats: snapshot.partStats,
        questionsSummary: snapshot.questionsSummary,
      });

      const gradedAt = new Date().toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      setPracticeAiGrade({
        status: "ready",
        aiScore10: aiRes.aiScore10,
        agreementSummary: aiRes.agreementSummary,
        praiseMessage: aiRes.praiseMessage,
        encouragementMessage: aiRes.encouragementMessage,
        studyNextStep: aiRes.studyNextStep,
        questionHighlights: aiRes.questionHighlights,
        gradedAt,
      });
      setHistory((prev) =>
        prev.map((item) =>
          item.id === snapshot.attemptId
            ? {
                ...item,
                teacherScore10: snapshot.teacherScore10,
                aiScore10: aiRes.aiScore10,
                aiAgreementSummary: aiRes.agreementSummary,
                aiPraiseMessage: aiRes.praiseMessage,
                aiEncouragementMessage: aiRes.encouragementMessage,
              }
            : item,
        ),
      );
    } catch (err) {
      setPracticeAiGrade({
        status: "error",
        error:
          err instanceof Error
            ? err.message
            : "Không thể chấm điểm & nhận xét đối chiếu bằng AI lúc này.",
      });
    }
  }

  function submitSession() {
    if (activeQuestions.length === 0 || isSubmitted) return;
    let totalPointsEarned = 0;
    let mcqCorrect = 0;
    let mcqTotal = 0;
    let tfPoints = 0;
    let tfTotal = 0;
    let shortCorrect = 0;
    let shortTotal = 0;

    const questionsSummary = activeQuestions.map((q, idx) => {
      const pts = scoreQuestion(q);
      totalPointsEarned += pts;
      const fmt = (q.format || "mcq") as "mcq" | "true_false" | "short_answer";
      if (fmt === "true_false") {
        tfTotal += 1;
        tfPoints += pts;
      } else if (fmt === "short_answer") {
        shortTotal += 1;
        if (pts >= 1) shortCorrect += 1;
      } else {
        mcqTotal += 1;
        if (pts >= 1) mcqCorrect += 1;
      }
      return {
        index: idx + 1,
        format: fmt,
        topic: q.questionCategory || q.topic || q.chapter || currentSubject.name,
        content: q.content,
        studentAnswer: getStudentAnswerText(q) || "Chưa trả lời",
        teacherKey: getTeacherCanonicalAnswerText(q),
        teacherPoints: pts,
        explanation:
          q.structuredExplanation?.stepByStep || q.explanation || "",
      };
    });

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
    const attemptId = `att-${Date.now()}`;
    const resolvedTitle =
      sessionTitle ||
      (selectedMode === "pvp_battle"
        ? `Thách đấu 5 câu (${currentSubject.name})`
        : selectedMode === "mock_exam"
          ? `Thi thử THPT 2026 (${currentSubject.name})`
          : `Luyện chuyên đề (${currentSubject.name})`);

    setStars((prev) => prev + earned);
    setXp((prev) => prev + earnedXp);
    setIsSubmitted(true);
    recordTodayStreakActivity();

    const snapshot: SubmissionDualGradeSnapshot = {
      attemptId,
      examTitle: resolvedTitle,
      subjectName: currentSubject.name,
      mode: selectedMode === "overview" ? "topic" : selectedMode,
      teacherScore10: score10,
      totalQuestions: activeQuestions.length,
      totalPointsEarned: Math.round(totalPointsEarned * 100) / 100,
      starsEarned: earned,
      xpEarned: earnedXp,
      partStats: {
        mcqCorrect,
        mcqTotal,
        tfPoints: Math.round(tfPoints * 100) / 100,
        tfTotal,
        shortCorrect,
        shortTotal,
      },
      questionsSummary,
    };
    setSubmissionReport(snapshot);

    setHistory((prev) => [
      {
        id: attemptId,
        mode: selectedMode === "overview" ? "topic" : selectedMode,
        executionMode,
        title: resolvedTitle,
        subjectId: currentSubject.id,
        totalQuestions: activeQuestions.length,
        correctCount: Math.round(totalPointsEarned * 10) / 10,
        score10,
        teacherScore10: score10,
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

    void runAiPracticeGrading(snapshot);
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
      let hasStreamedBubble = false;
      try {
        const reply = await onAskAiTutor(
          ragPrompt,
          q,
          followUpMsg ? { message: followUpMsg, history: prevHistory } : undefined,
          (partialText) => {
            setAiChats((prev) => {
              const list = [...(prev[q.id] || [])];
              if (
                hasStreamedBubble &&
                list.length > 0 &&
                list[list.length - 1].role === "assistant"
              ) {
                list[list.length - 1] = { role: "assistant", text: partialText };
              } else {
                hasStreamedBubble = true;
                list.push({ role: "assistant", text: partialText });
              }
              return { ...prev, [q.id]: list };
            });
          },
        );
        setAiChats((prev) => {
          const list = [...(prev[q.id] || [])];
          if (
            hasStreamedBubble &&
            list.length > 0 &&
            list[list.length - 1].role === "assistant"
          ) {
            list[list.length - 1] = { role: "assistant", text: reply };
          } else {
            list.push({ role: "assistant", text: reply });
          }
          return { ...prev, [q.id]: list };
        });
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
    setFocusedQuestionIdx(0);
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

  async function handleImportRawText(e: React.FormEvent) {
    e.preventDefault();
    const raw = rawPasteText.trim();
    if (!raw) return;
    try {
      let localMsg = "";
      let payloadForCloud: unknown = raw;
      let formatForCloud: "auto" | "raw_text_exam" = "raw_text_exam";

      if (raw.startsWith("{") || raw.startsWith("[")) {
        const parsedJson = JSON.parse(raw);
        const res = mergeVinaTestLibrary(library, parsedJson);
        setLibrary(res.merged);
        payloadForCloud = parsedJson;
        formatForCloud = "auto";
        localMsg = `✓ Đã nạp ${res.addedQuestions} câu hỏi và ${res.addedDocs} đề thi từ JSON!`;
      } else {
        const parsedQs = parseRawExamTextToQuestions(raw, {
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
        localMsg = `✓ Đã bóc tách ${parsedQs.length} câu hỏi mới vào môn ${currentSubject.name}!`;
      }

      if (currentUser?.uid && currentUser.uid !== "guest") {
        try {
          const cloudRes = await previewOrCommitLibraryImportEdge({
            format: formatForCloud,
            rawPayload: payloadForCloud,
            defaults: {
              subjectId: currentSubject.id,
              grade: 12,
              examTitle: `Đóng góp từ ${displayName} (${currentSubject.name})`,
              sourceName: `Đóng góp Toán Khai Sáng (${currentSubject.name})`,
              authorName: displayName,
              visibilityScope: "federated_global",
            },
            mode: "commit",
            archiveToR2: true,
          });
          localMsg += ` · Đã lưu Cloud (${cloudRes.questionsAdded ?? 0} câu mới, ${cloudRes.examsAdded ?? 0} đề).`;
        } catch {
          localMsg += " (Đã lưu cục bộ; cần quyền Giáo viên/Admin để đẩy thẳng lên kho chung.)";
        }
      }

      setImportNotice(localMsg);
      setRawPasteText("");
    } catch (err) {
      setImportNotice(`⚠️ Lỗi định dạng dữ liệu: ${(err as Error).message}`);
    }
  }

  const avgMyScore =
    history.length > 0
      ? Number((history.reduce((s, h) => s + h.score10, 0) / history.length).toFixed(1))
      : 0;

  const isQuestionAnswered = (q: MultipleChoiceQuestion): boolean => {
    const fmt = q.format || "mcq";
    if (fmt === "short_answer") return Boolean((shortAnswers[q.id] || "").trim());
    if (fmt === "true_false") {
      return Boolean(tfAnswers[q.id] && Object.keys(tfAnswers[q.id]).length > 0);
    }
    return Boolean(userAnswers[q.id]);
  };

  const scrollToQuestion = (idx: number) => {
    setFocusedQuestionIdx(idx);
    const targetQ = activeQuestions[idx];
    if (targetQ) {
      questionCardRefs.current[targetQ.id]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-900 dark:text-slate-100">
      {/* =====================================================================
          1. COMPACT THEME-AWARE ARENA BAR (Ẩn trong chế độ Zen Phòng thi)
         ===================================================================== */}
      {!inExamView && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-700 text-lg font-extrabold text-white">
                {displayName
                  .split(" ")
                  .slice(-2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase() || "KS"}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base md:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {displayName}
                  </h2>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => setShowStarRulesModal(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-100 dark:bg-amber-900/40 px-2.5 py-0.5 text-xs font-extrabold text-amber-900 dark:text-amber-200 hover:bg-amber-200 cursor-pointer font-mono tabular-nums"
                  >
                    <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-600" />
                    <span>{stars} sao</span>
                  </button>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{xp} XP</span>
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-extrabold font-mono tabular-nums ${
                      streak.todayStatus === "STREAK"
                        ? "bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200"
                        : streak.todayStatus === "FREEZE"
                          ? "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
                          : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {streak.todayStatus === "FREEZE" ? (
                      <Snowflake className="h-3.5 w-3.5" />
                    ) : (
                      <Flame className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {streak.currentStreakDays} ngày ({streak.todayStatus})
                    </span>
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Còn {daysUntilExam} ngày tới kỳ thi</span>
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold">Mã GT: {referralCode}</span>
                  <button
                    type="button"
                    onClick={() => setShowStarRulesModal(true)}
                    className="font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Quy tắc sao &amp; Giới thiệu
                  </button>
                  <button
                    type="button"
                    onClick={activateStreakFreeze}
                    className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    <Snowflake className="h-3.5 w-3.5" />
                    <span>Đóng băng Streak ({streak.freezeTokens} thẻ)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Direct links to Unified Cloud Studio & Cloud Classrooms */}
            <div className="flex flex-wrap items-center gap-2">
              {onOpenTeacherStudio && (
                <button
                  type="button"
                  onClick={onOpenTeacherStudio}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-2 text-xs font-extrabold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>Xưởng Đề GV</span>
                </button>
              )}
              {onOpenClassrooms && (
                <button
                  type="button"
                  onClick={onOpenClassrooms}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5 text-blue-600" />
                  <span>Lớp Học Cloud</span>
                </button>
              )}
            </div>
          </div>

          {streakNotice && (
            <div className="flex items-center justify-between rounded-xl border border-sky-200 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/50 px-3 py-2 text-xs font-semibold text-sky-900 dark:text-sky-100">
              <span>{streakNotice}</span>
              <button
                type="button"
                onClick={() => setStreakNotice("")}
                className="text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {sessionNotice && (
            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/50 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-100">
              <span>{sessionNotice}</span>
              <button
                type="button"
                onClick={() => setSessionNotice("")}
                className="text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Clean single-level sub-navigation */}
          <div className="flex flex-wrap gap-2 border-t border-slate-200 dark:border-slate-700 pt-3 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setActiveNav("tracks");
                setSelectedMode("overview");
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
                activeNav === "tracks"
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              <span>Lộ trình &amp; Phòng thi ({library.tracks.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("catalog")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
                activeNav === "catalog"
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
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
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-amber-100"
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>Thách đấu 5 câu</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("analytics")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
                activeNav === "analytics"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Vi kỹ năng &amp; Điểm yếu</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("matrix")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
                activeNav === "matrix"
                  ? "bg-indigo-700 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Rút đề Ma trận &amp; In Word/PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("history")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
                activeNav === "history"
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Lịch sử thi ({history.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal: Quy tắc tính sao & Giới thiệu bạn bè */}
      {showStarRulesModal && !inExamView && (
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
          2. RÚT ĐỀ MA TRẬN 3 PHẦN, KHO XUẤT WORD/PDF & IMPORT DỮ LIỆU
         ===================================================================== */}
      {activeNav === "matrix" && !inExamView && (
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
                          {doc.questionCount} câu chuẩn hóa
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
              onSubmit={(e) => void handleImportRawText(e)}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="border-b border-slate-200 dark:border-slate-700 pb-2.5">
                <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900 dark:text-slate-100">
                  <Upload className="h-4 w-4 text-blue-600" />
                  <span>Đóng góp Đề thi &amp; Import Ngân hàng Câu hỏi</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dán nội dung đề thi từ file Word/PDF hoặc chuỗi JSON thư viện để nạp và đồng bộ lên Kho Đề Toán Khai Sáng.
                </p>
              </div>

              {importNotice && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  {importNotice}
                </div>
              )}

              <textarea
                rows={8}
                value={rawPasteText}
                onChange={(e) => setRawPasteText(e.target.value)}
                placeholder={`Dán câu hỏi theo mẫu:\nCâu 1: Đạo hàm của hàm số $y = x^2$ là:\nA. $2x$\nB. $x$\nC. $2$\nD. $x^2$\nĐáp án: A\nGiải thích: Áp dụng công thức $(x^n)' = n.x^{n-1}$.`}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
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
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 dark:border-indigo-800 pb-2.5">
              <div>
                <h3 className="text-base font-extrabold text-indigo-950 dark:text-indigo-200">
                  Trình Rút Đề Theo Ma Trận 3 Phần &amp; Xuất File Word / PDF ({library.questions.length} câu đã nạp · Kho đề Toán Khai Sáng)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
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
      {activeNav === "catalog" && !inExamView && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200">
              Tùy chọn xuất Word / In PDF từ Danh mục 2.067 đề:
            </span>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSolutionsExport}
                onChange={(e) => setIncludeSolutionsExport(e.target.checked)}
              />
              <span>Kèm đáp án &amp; lời giải tư duy 4 bước Toán Khai Sáng</span>
            </label>
          </div>
          <ToanKhaiSangCatalogBrowser
            questions={library.questions}
            includeSolutionsOnExport={includeSolutionsExport}
            onLaunchExamPractice={(subId, title, _system, examQuestions) => {
              setActiveNav("tracks");
              startSession("mock_exam", "chill_step", "all", subId, title, examQuestions);
            }}
          />
        </div>
      )}

      {/* =====================================================================
          3. PHẦN HỌC SINH: WIDGET CỘNG ĐỒNG VS CỦA BẠN + 4 LỘ TRÌNH + DUAL-MODE
         ===================================================================== */}
      {activeNav === "tracks" && !inExamView && (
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
                    {library.documentRepository.length.toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Đề thi trong Thư viện</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-indigo-700 font-mono">
                    {library.questions.length.toLocaleString("vi-VN")}
                  </div>
                  <div className="text-[11px] text-slate-500">Câu hỏi chuẩn hóa LaTeX</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-emerald-700 font-mono">
                    {library.subjects.length}
                  </div>
                  <div className="text-[11px] text-slate-500">Môn học GDPT 2018</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-lg font-extrabold text-amber-700 font-mono">
                    {history.length > 0 ? `${avgMyScore} / 10` : "—"}
                  </div>
                  <div className="text-[11px] text-slate-500">Điểm TB thực tế</div>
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
                    lời giải tư duy 4 bước và hỏi Gia sư AI Socratic ngay.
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
          4. PHÒNG THI CBT ZEN (Bảng câu hỏi 1..N + Phím tắt 1-4 / Mũi tên / M)
         ===================================================================== */}
      {inExamView && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 md:p-5 space-y-5">
          {/* Top CBT Exam Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold uppercase text-blue-700 dark:text-blue-400">
                  {currentTrack.title} · Môn {currentSubject.name}
                </span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold font-mono tabular-nums ${
                    executionMode === "chill_step"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                      : executionMode === "serious_timed"
                        ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200"
                        : "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                  }`}
                >
                  {executionMode === "chill_step"
                    ? "Vừa học vừa chill (Check từng câu)"
                    : executionMode === "serious_timed"
                      ? `Học thi nghiêm túc · ${formatTimer(remainingSeconds)}`
                      : `Thách đấu 5 câu · ${formatTimer(remainingSeconds)}`}
                </span>
              </div>
              <h3 className="mt-1 text-base md:text-lg font-extrabold text-slate-900 dark:text-slate-100">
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
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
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
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>In PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCalculator((v) => !v)}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showCalculator
                    ? "border-blue-600 bg-blue-50 text-blue-800"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400"
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                <span>Máy tính Khoa học</span>
              </button>
              <button
                type="button"
                onClick={() => setShowWhiteboard((v) => !v)}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showWhiteboard
                    ? "border-indigo-600 bg-indigo-50 text-indigo-900"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400"
                }`}
              >
                <NotebookPen className="h-3.5 w-3.5" />
                <span>Bảng Vẽ &amp; Nháp</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedMode("overview");
                  setActiveNav("tracks");
                }}
                className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                ← Thoát phòng thi
              </button>
            </div>
          </div>

          {/* Floating Configurable Scientific Calculator Modal */}
          {showCalculator && (
            <ScientificCalculator onClose={() => setShowCalculator(false)} />
          )}

          {/* Floating Multimedia Whiteboard Modal */}
          {showWhiteboard && (
            <MultimediaWhiteboard onClose={() => setShowWhiteboard(false)} />
          )}

          {/* Dual-Grading Comparison Panel (Teacher Standardized Key vs AI + Praise & Encouragement) */}
          {isSubmitted && submissionReport && (
            <section
              aria-live="polite"
              className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-gradient-to-br from-slate-50 via-white to-blue-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/30 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                    <Scale className="h-4 w-4" />
                    <span>Kết quả nộp bài · Đối chiếu chấm điểm 2 chiều</span>
                  </div>
                  <h4 className="text-base md:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {submissionReport.examTitle}
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                  <span className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-1.5 font-extrabold text-amber-900 dark:text-amber-200">
                    +{submissionReport.starsEarned} Sao
                  </span>
                  <span className="rounded-xl border border-indigo-200 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-1.5 font-extrabold text-indigo-900 dark:text-indigo-200">
                    +{submissionReport.xpEarned} XP
                  </span>
                </div>
              </div>

              {/* Side-by-Side Score Comparison Cards */}
              <div className="grid gap-4 md:grid-cols-2">
                {/* 1. Teacher Standardized Answer Key Score */}
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900/90 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>1. Chấm theo Đáp án Chuẩn Thầy/Cô</span>
                    </span>
                    <span className="text-[11px] font-bold font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {submissionReport.totalPointsEarned}/{submissionReport.totalQuestions} điểm câu
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                      {submissionReport.teacherScore10.toFixed(1)}
                    </span>
                    <span className="text-sm font-bold text-slate-500 dark:text-slate-400">/ 10 điểm</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    <div>
                      <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Phần I (MCQ)</div>
                      <div className="font-extrabold">
                        {submissionReport.partStats.mcqCorrect}/{submissionReport.partStats.mcqTotal} câu
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Phần II (Đ/S)</div>
                      <div className="font-extrabold">
                        {submissionReport.partStats.tfPoints}/{submissionReport.partStats.tfTotal} đ
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Phần III (TLN)</div>
                      <div className="font-extrabold">
                        {submissionReport.partStats.shortCorrect}/{submissionReport.partStats.shortTotal} câu
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. AI Independent Grading & Comparison */}
                <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900/90 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-indigo-800 dark:text-indigo-300">
                      <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>2. Chấm điểm &amp; Đối chiếu theo AI</span>
                    </span>
                    {practiceAiGrade.status === "ready" &&
                      typeof practiceAiGrade.aiScore10 === "number" && (
                        <span className="text-[11px] font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                          {Math.abs(practiceAiGrade.aiScore10 - submissionReport.teacherScore10) < 0.05
                            ? "Khớp 100% đáp án Thầy/Cô"
                            : `Chênh lệch ${
                                practiceAiGrade.aiScore10 - submissionReport.teacherScore10 > 0 ? "+" : ""
                              }${(practiceAiGrade.aiScore10 - submissionReport.teacherScore10).toFixed(1)}đ`}
                        </span>
                      )}
                  </div>

                  {practiceAiGrade.status === "loading" && (
                    <div className="space-y-2 py-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 animate-pulse">
                        <Sparkles className="h-4 w-4" />
                        <span>AI đang đọc bài làm, đối chiếu với đáp án chuẩn và soạn lời động viên...</span>
                      </div>
                      <div className="h-3 w-3/4 rounded bg-indigo-100 dark:bg-indigo-950/60 animate-pulse" />
                      <div className="h-3 w-1/2 rounded bg-indigo-100 dark:bg-indigo-950/60 animate-pulse" />
                    </div>
                  )}

                  {practiceAiGrade.status === "error" && (
                    <div className="space-y-2.5 text-xs">
                      <p className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-2.5 font-semibold text-red-800 dark:text-red-200">
                        {practiceAiGrade.error}
                      </p>
                      <button
                        type="button"
                        onClick={() => void runAiPracticeGrading(submissionReport)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Chấm lại bằng AI</span>
                      </button>
                    </div>
                  )}

                  {practiceAiGrade.status === "ready" &&
                    typeof practiceAiGrade.aiScore10 === "number" && (
                      <>
                        <div className="flex items-baseline gap-2">
                          <span className="text-3xl font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                            {practiceAiGrade.aiScore10.toFixed(1)}
                          </span>
                          <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                            / 10 điểm
                          </span>
                        </div>
                        <p className="border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          <MathRenderer text={practiceAiGrade.agreementSummary || ""} />
                        </p>
                      </>
                    )}
                </div>
              </div>

              {/* Praise & Encouragement Cards from AI */}
              {practiceAiGrade.status === "ready" && (
                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-800 dark:text-emerald-300">
                        <Award className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span>Lời khen ngợi dành cho bạn</span>
                      </div>
                      <div className="text-xs md:text-sm text-emerald-950 dark:text-emerald-100 leading-relaxed">
                        <MathRenderer text={practiceAiGrade.praiseMessage || ""} />
                      </div>
                    </div>

                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-amber-900 dark:text-amber-300">
                        <HandHelping className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span>Động viên &amp; Lộ trình bứt phá</span>
                      </div>
                      <div className="text-xs md:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                        <MathRenderer text={practiceAiGrade.encouragementMessage || ""} />
                      </div>
                      {practiceAiGrade.studyNextStep && (
                        <div className="mt-2 border-t border-amber-200/80 dark:border-amber-800 pt-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                          <strong>Bước tiếp theo:</strong>{" "}
                          <MathRenderer text={practiceAiGrade.studyNextStep} />
                        </div>
                      )}
                    </div>
                  </div>

                  {practiceAiGrade.questionHighlights &&
                    practiceAiGrade.questionHighlights.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 p-3.5 space-y-2">
                        <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                          Đối chiếu nhanh các câu đáng chú ý:
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {practiceAiGrade.questionHighlights.map((hl, hIdx) => (
                            <div
                              key={`${hl.index}-${hIdx}`}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 font-extrabold">
                                <span className="font-mono text-blue-700 dark:text-blue-300">
                                  Câu {hl.index}
                                </span>
                                <span
                                  className={
                                    hl.status === "aligned"
                                      ? "text-emerald-700 dark:text-emerald-300"
                                      : hl.status === "partial_credit"
                                        ? "text-amber-700 dark:text-amber-300"
                                        : "text-red-700 dark:text-red-300"
                                  }
                                >
                                  {hl.status === "aligned"
                                    ? "Làm chắc"
                                    : hl.status === "partial_credit"
                                      ? "Đạt điểm thành phần"
                                      : "Cần ôn lại"}
                                </span>
                              </div>
                              <div className="mt-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                                <MathRenderer text={hl.note} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </section>
          )}

          {/* 12-Col Zen CBT Layout: 9-Col Questions + 3-Col Sticky Question Navigator Grid */}
          <div className="grid gap-5 lg:grid-cols-12 items-start">
            <div className="lg:col-span-9 space-y-4">
            {activeQuestions.map((q, idx) => {
              const fmt = q.format || "mcq";
              const picked = userAnswers[q.id];
              const isFlagged = Boolean(flaggedQuestionIds[q.id]);
              const isFocused = focusedQuestionIdx === idx;
              const showExplanationNow =
                isSubmitted || (executionMode === "chill_step" && Boolean(checkedQuestionIds[q.id]));
              const chatHistory = aiChats[q.id] || [];
              const isAiLoading = Boolean(aiLoadingIds[q.id]);

              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    questionCardRefs.current[q.id] = el;
                  }}
                  onClick={() => setFocusedQuestionIdx(idx)}
                  className={`rounded-2xl border p-4 space-y-3 transition ${
                    isFlagged
                      ? "border-amber-400 bg-amber-50/20"
                      : isFocused
                        ? "border-blue-500 ring-2 ring-blue-500/20"
                        : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded-lg bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 font-extrabold text-blue-800 dark:text-blue-200 font-mono">
                        Câu {idx + 1}
                      </span>
                      <span className="font-bold text-slate-600 dark:text-slate-300">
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

                  {/* FORMAT 3: PHẦN III - Trả lời ngắn điền đáp số */}
                  {fmt === "short_answer" && (
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 text-xs">
                      <label className="font-bold text-slate-700 dark:text-slate-200">
                        Điền đáp số của bạn:
                      </label>
                      <input
                        disabled={isSubmitted}
                        value={shortAnswers[q.id] || ""}
                        onChange={(e) =>
                          setShortAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="VD: 10 hoặc -2.5"
                        className="w-36 rounded-lg border border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-extrabold text-blue-900 dark:text-blue-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      />
                      <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                        Xem trước: <strong>{shortAnswers[q.id] || "—"}</strong>
                      </span>
                      {showExplanationNow && (
                        <span className="rounded-lg bg-emerald-100 dark:bg-emerald-950/60 px-3 py-1 font-mono font-extrabold text-emerald-900 dark:text-emerald-200">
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
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3 py-1.5 text-xs font-bold text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span>Lưu vào Thư viện</span>
                      </button>
                    )}
                    {onRequestPeerHelp && (
                      <button
                        type="button"
                        onClick={() => onRequestPeerHelp(q)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 focus-visible:outline-2 focus-visible:outline-emerald-600 cursor-pointer"
                      >
                        <HandHelping className="h-3.5 w-3.5" />
                        <span>Nhờ Bạn giỏi / Thầy</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isAiLoading}
                      onClick={() => handleAskAi(q)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-indigo-600 cursor-pointer"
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
                        className="min-h-[40px] rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-600 cursor-pointer"
                      >
                        {checkedQuestionIds[q.id]
                          ? "Ẩn lời giải câu này"
                          : "Check đáp án & Xem giải thích 4 bước"}
                      </button>
                    )}
                  </div>

                  {/* 4-Step Visual Explanation (Toán Khai Sáng) */}
                  {showExplanationNow && (
                    <div className="mt-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25 p-4 text-xs space-y-2.5">
                      <div className="border-b border-emerald-200 dark:border-emerald-800 pb-2 font-extrabold text-emerald-950 dark:text-emerald-200">
                        Lời giải tư duy 4 bước Toán Khai Sáng
                      </div>

                      {q.structuredExplanation ? (
                        <div className="space-y-2 text-slate-800 dark:text-slate-200 leading-relaxed">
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
                            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-100/70 dark:bg-amber-950/40 p-2.5 text-amber-950 dark:text-amber-200">
                              <strong>4. Bẫy phòng thi cần tránh:</strong>{" "}
                              <MathRenderer text={q.structuredExplanation.commonTrap} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-slate-700 dark:text-slate-200 leading-relaxed">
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
                    <div
                      aria-live="polite"
                      className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/25 p-3.5 text-xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-extrabold text-indigo-950 dark:text-indigo-200">
                        <span className="inline-flex items-center gap-1.5">
                          <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                          <span>Gia sư AI Socratic (Gợi mở tư duy 3 nấc)</span>
                        </span>
                        {isAiLoading && (
                          <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                            Đang truyền trực tiếp...
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {chatHistory.map((msg, mIdx) => (
                          <div
                            key={mIdx}
                            className={`rounded-lg p-2.5 leading-relaxed ${
                              msg.role === "user"
                                ? "bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-900 dark:text-slate-100 font-semibold"
                                : "bg-indigo-100/70 dark:bg-slate-800/90 text-indigo-950 dark:text-slate-100"
                            }`}
                          >
                            <span className="font-bold mr-1">
                              {msg.role === "user" ? "Bạn:" : "Gia sư AI:"}
                            </span>
                            <MathRenderer text={msg.text} />
                          </div>
                        ))}
                        {isAiLoading &&
                          !(
                            chatHistory.length > 0 &&
                            chatHistory[chatHistory.length - 1]?.role === "assistant"
                          ) && (
                            <div className="rounded-lg bg-indigo-100/70 dark:bg-slate-800/80 p-2.5 text-indigo-800 dark:text-indigo-200 font-semibold animate-pulse">
                              Gia sư AI đang phân tích dữ kiện bài toán...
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
                          className="flex-1 rounded-lg border border-indigo-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isAiLoading}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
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

            {/* Sticky Question Navigator Grid (1..N) + Keyboard Shortcuts */}
            <aside className="lg:col-span-3 lg:sticky lg:top-20 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                <span className="text-xs font-extrabold uppercase text-slate-800 dark:text-slate-100">
                  Bảng câu hỏi
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                  {activeQuestions.filter((item) => isQuestionAnswered(item)).length}/
                  {activeQuestions.length} đã làm
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {activeQuestions.map((item, idx) => {
                  const answered = isQuestionAnswered(item);
                  const flagged = Boolean(flaggedQuestionIds[item.id]);
                  const isFocused = focusedQuestionIdx === idx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToQuestion(idx)}
                      className={`relative min-h-[38px] rounded-lg border text-xs font-extrabold font-mono tabular-nums transition cursor-pointer ${
                        answered
                          ? "border-emerald-500 bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100"
                          : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400"
                      } ${isFocused ? "ring-2 ring-blue-600" : ""}`}
                    >
                      {idx + 1}
                      {flagged && (
                        <span
                          title="Đã đánh dấu xem lại"
                          className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 border border-white"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-400" /> Đã làm
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Xem lại
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs border border-blue-600" /> Đang chọn
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                <div className="flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-100">
                  <Keyboard className="h-3.5 w-3.5 text-blue-600" />
                  <span>Phím tắt làm bài nhanh</span>
                </div>
                <div>• Phím 1–4: Chọn nhanh A–D</div>
                <div>• Mũi tên ← / →: Chuyển câu</div>
                <div>• Phím M: Đánh dấu xem lại</div>
              </div>

              {!isSubmitted ? (
                <button
                  type="button"
                  onClick={submitSession}
                  className="w-full min-h-[44px] rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                >
                  Nộp bài &amp; Chấm điểm
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    startSession(
                      selectedMode === "overview" ? "topic" : selectedMode,
                      executionMode,
                      pvpFilterKind,
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Làm đề mới
                </button>
              )}
            </aside>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-700 pt-4">
            {!isSubmitted ? (
              <button
                type="button"
                onClick={submitSession}
                className="min-h-[44px] rounded-xl bg-blue-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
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
                  className="min-h-[44px] rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer"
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
      {activeNav === "analytics" && !inExamView && (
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
                Điểm TB: {history.length > 0 ? `${avgMyScore} / 10` : "Chưa có"}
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
          6. LỊCH SỬ THI (Exam History)
         ===================================================================== */}
      {activeNav === "history" && !inExamView && (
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
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-slate-900 dark:text-slate-100">{h.title}</div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Thời gian: {h.completedAt} · Đạt {h.correctCount}/{h.totalQuestions} điểm câu
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 font-extrabold text-emerald-800 dark:text-emerald-200">
                        Thầy/Cô: {(h.teacherScore10 ?? h.score10).toFixed(1)}/10
                      </span>
                      {typeof h.aiScore10 === "number" && (
                        <span className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 px-3 py-1 font-extrabold text-indigo-800 dark:text-indigo-200">
                          AI: {h.aiScore10.toFixed(1)}/10
                        </span>
                      )}
                      <span className="rounded-lg bg-amber-100 dark:bg-amber-950/60 px-3 py-1 font-extrabold text-amber-900 dark:text-amber-200">
                        +{h.starsEarned} sao
                      </span>
                      {h.xpEarned && (
                        <span className="rounded-lg bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 font-bold text-blue-800 dark:text-blue-200">
                          +{h.xpEarned} XP
                        </span>
                      )}
                    </div>
                  </div>
                  {(h.aiPraiseMessage || h.aiEncouragementMessage) && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-2.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                      {h.aiPraiseMessage && (
                        <div>
                          <strong className="text-emerald-700 dark:text-emerald-300">Lời khen AI: </strong>
                          {h.aiPraiseMessage}
                        </div>
                      )}
                      {h.aiEncouragementMessage && (
                        <div>
                          <strong className="text-amber-700 dark:text-amber-300">Động viên: </strong>
                          {h.aiEncouragementMessage}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
