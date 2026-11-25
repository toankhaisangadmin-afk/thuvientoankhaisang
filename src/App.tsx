import React, { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import {
  ArrowRight,
  BookOpen,
  Compass,
  Flame,
  GraduationCap,
  HeartHandshake,
  LogIn,
  LogOut,
  Snowflake,
  Sparkles,
  Star,
  Target,
  Trophy,
  User,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { ClassroomEcosystemPanel } from "./modules/ecosystem/ClassroomEcosystemPanel";
import { ParentReportViewer } from "./modules/ecosystem/ParentReportViewer";
import { PersonalVaultAndPeerHelpPanel } from "./modules/ecosystem/PersonalVaultAndPeerHelpPanel";
import { TeacherStudioPanel } from "./modules/ecosystem/TeacherStudioPanel";
import VinaTestArenaModule from "./modules/vinatest/VinaTestArenaModule";
import seedDataRaw from "./modules/vinatest/vinatest-seed-data.json";
import type {
  CanonicalQuestionDoc,
  ClassroomDoc,
  EnrolledClassRefDoc,
  ExamSubmissionDoc,
  MultipleChoiceQuestion,
  PeerHelpTicketDoc,
  PersistedUserDatabase,
  PersonaMode,
  PersonalVaultItemDoc,
  UserProfileDoc,
  VinaTestDataLibrary,
} from "./modules/vinatest/vinatest-types";
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from "./lib/firebase";
import {
  createHelpTicket,
  ensureUserProfile,
  savePersonalVaultItem,
  subscribeCanonicalQuestions,
  subscribeCommunityHelpers,
  subscribeEnrolledClasses,
  subscribeHelpTickets,
  subscribePersonalVault,
  subscribeSubmissionsForRole,
  subscribeTeacherClassrooms,
  updateUserProfileFields,
} from "./services/firestoreEcosystem";

const seedLibrary = seedDataRaw as unknown as VinaTestDataLibrary;

type MainTab = "overview" | "arena" | "studio" | "classrooms" | "vault_help";

const GUEST_STORAGE_KEY_PREFIX = "toankhaisang_vinatest_db_v5_";

function loadUserDatabase(uid: string): Partial<PersistedUserDatabase> | null {
  try {
    const raw = localStorage.getItem(`${GUEST_STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedUserDatabase>;
  } catch {
    return null;
  }
}

export default function App() {
  // Handle public parent report deep-link (?report=<reportId>)
  const [reportIdParam, setReportIdParam] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("report");
    } catch {
      return null;
    }
  });

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [guestPersona, setGuestPersona] = useState<PersonaMode>("student");

  // Real-time Firestore collections
  const [canonicalQuestions, setCanonicalQuestions] = useState<CanonicalQuestionDoc[]>([]);
  const [teacherClassrooms, setTeacherClassrooms] = useState<ClassroomDoc[]>([]);
  const [enrolledClassRefs, setEnrolledClassRefs] = useState<EnrolledClassRefDoc[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmissionDoc[]>([]);
  const [vaultItems, setVaultItems] = useState<PersonalVaultItemDoc[]>([]);
  const [helpTickets, setHelpTickets] = useState<PeerHelpTicketDoc[]>([]);
  const [communityHelpers, setCommunityHelpers] = useState<UserProfileDoc[]>([]);

  const [activeTab, setActiveTab] = useState<MainTab>("arena");
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);

  const [externalCustomExam, setExternalCustomExam] = useState<{
    title: string;
    questions: MultipleChoiceQuestion[];
    nonce: number;
  } | null>(null);

  const activeUid = firebaseUser?.uid || "guest-ks-student";
  const displayName =
    userProfile?.displayName || firebaseUser?.displayName || "Học viên Khai Sáng";
  const activePersona: PersonaMode = userProfile?.personaMode || guestPersona;

  const [userDb, setUserDb] = useState<Partial<PersistedUserDatabase> | null>(() =>
    loadUserDatabase("guest-ks-student"),
  );

  // Test Firestore connectivity once on boot
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        setAuthError(null);
        try {
          const prof = await ensureUserProfile({
            uid: user.uid,
            displayName: user.displayName || "Thành viên Khai Sáng",
            email: user.email,
          });
          setUserProfile(prof);
        } catch (err) {
          console.error("Failed to ensure user profile:", err);
        }
      } else {
        setUserProfile(null);
        setCanonicalQuestions([]);
        setTeacherClassrooms([]);
        setEnrolledClassRefs([]);
        setSubmissions([]);
        setVaultItems([]);
        setHelpTickets([]);
        setCommunityHelpers([]);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to core Firestore data when authenticated
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsubProfile = onSnapshot(
      doc(db, "users", uid),
      (snap) => {
        if (snap.exists()) setUserProfile(snap.data() as UserProfileDoc);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );
    const unsubBank = subscribeCanonicalQuestions(uid, setCanonicalQuestions);
    const unsubTeacherClasses = subscribeTeacherClassrooms(uid, setTeacherClassrooms);
    const unsubEnrolled = subscribeEnrolledClasses(uid, setEnrolledClassRefs);
    const unsubVault = subscribePersonalVault(uid, setVaultItems);
    const unsubTickets = subscribeHelpTickets(setHelpTickets);
    const unsubHelpers = subscribeCommunityHelpers(setCommunityHelpers);

    return () => {
      unsubProfile();
      unsubBank();
      unsubTeacherClasses();
      unsubEnrolled();
      unsubVault();
      unsubTickets();
      unsubHelpers();
    };
  }, [firebaseUser]);

  // Subscribe submissions based on active personaMode
  useEffect(() => {
    if (!firebaseUser) return;
    const unsubSubs = subscribeSubmissionsForRole(
      firebaseUser.uid,
      activePersona,
      setSubmissions,
    );
    return () => unsubSubs();
  }, [firebaseUser, activePersona]);

  // Sync local CBT state when user changes
  useEffect(() => {
    setUserDb(loadUserDatabase(activeUid));
  }, [activeUid]);

  const handleDatabaseChange = useCallback(
    (nextDb: PersistedUserDatabase) => {
      setUserDb(nextDb);
      try {
        localStorage.setItem(`${GUEST_STORAGE_KEY_PREFIX}${activeUid}`, JSON.stringify(nextDb));
      } catch {
        // Ignore storage quota errors
      }
      if (firebaseUser) {
        updateUserProfileFields(firebaseUser.uid, {
          stars: nextDb.stars,
          xp: nextDb.xp,
          streakDays: nextDb.streak?.currentStreakDays,
          bestStreakDays: nextDb.streak?.bestStreakDays,
          freezeTokens: nextDb.streak?.freezeTokens,
          todayStreakStatus: nextDb.streak?.todayStatus,
        }).catch(() => {
          // Non-fatal background profile stat sync
        });
      }
    },
    [activeUid, firebaseUser],
  );

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setShowAccountModal(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Đăng nhập Google chưa thành công.";
      setAuthError(msg);
      setShowAccountModal(true);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setShowAccountModal(false);
  };

  const handleSwitchPersona = async (mode: PersonaMode) => {
    setGuestPersona(mode);
    if (firebaseUser) {
      await updateUserProfileFields(firebaseUser.uid, { personaMode: mode });
    }
  };

  const handleAskAiTutor = useCallback(
    async (
      prompt: string,
      question: MultipleChoiceQuestion,
      followUp?: {
        message: string;
        history: Array<{ role: "user" | "assistant"; text: string }>;
      },
    ): Promise<string> => {
      const response = await fetch("/api/ai-tutor", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          question: {
            id: question.id,
            content: question.content,
            grade: question.grade,
            chapter: question.chapter,
            topic: question.topic,
            questionCategory: question.questionCategory,
            difficulty: question.difficulty,
          },
          followUpMessage: followUp?.message,
          conversationHistory: followUp?.history,
        }),
      });

      const payload = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.error || "Không thể nhận phản hồi từ Gia sư AI Socratic.");
      }
      return payload.reply;
    },
    [],
  );

  const showToast = (msg: string) => {
    setToastNotice(msg);
    setTimeout(() => setToastNotice(null), 3500);
  };

  const handleQuickSaveToVault = async (q: MultipleChoiceQuestion) => {
    if (!firebaseUser) {
      showToast("Hãy đăng nhập Google ở góc phải để lưu câu hỏi vào Thư viện Cloud!");
      setShowAccountModal(true);
      return;
    }
    try {
      await savePersonalVaultItem(firebaseUser.uid, {
        itemType: "saved_question",
        title: q.questionCategory || q.topic || "Câu hỏi đã lưu từ Đấu Trường",
        questionId: q.id,
        note: `Chương: ${q.chapter || "Tổng hợp"}`,
        mastered: false,
      });
      showToast("Đã lưu câu hỏi vào Thư viện riêng của bạn!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể lưu câu hỏi.");
    }
  };

  const handleQuickRequestPeerHelp = async (q: MultipleChoiceQuestion) => {
    if (!firebaseUser) {
      showToast("Hãy đăng nhập Google để mở phiếu nhờ bạn giỏi hoặc thầy cô trợ giúp!");
      setShowAccountModal(true);
      return;
    }
    try {
      await createHelpTicket({
        requesterId: firebaseUser.uid,
        requesterName: displayName,
        subjectId: q.subjectId,
        questionId: q.id,
        questionContent: q.content,
        studentAttemptNote: `Cần giải thích thêm câu dạng "${q.questionCategory || q.topic || "này"}".`,
        targetHelperType: "any",
      });
      setActiveTab("vault_help");
      showToast("Đã mở phiếu nhờ trợ giúp và chuyển sang phòng kèm cặp 1-1!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể mở phiếu trợ giúp.");
    }
  };

  const mergedInitialDb = useMemo(() => {
    const base = userDb ? { ...userDb } : {};
    if (canonicalQuestions.length === 0) return base;
    const currentLib = base.library || seedLibrary;
    const seen = new Set(currentLib.questions.map((q) => q.id));
    const approvedCloud = canonicalQuestions.filter(
      (q) => q.approvalStatus === "approved" && !seen.has(q.id),
    );
    if (approvedCloud.length === 0) return base;
    return {
      ...base,
      library: {
        ...currentLib,
        questions: [...approvedCloud, ...currentLib.questions],
      },
    };
  }, [userDb, canonicalQuestions]);

  // If URL has ?report=<reportId>, render the shareable Parent Report card
  if (reportIdParam) {
    return (
      <ParentReportViewer
        reportId={reportIdParam}
        onBackToApp={() => {
          setReportIdParam(null);
          try {
            window.history.replaceState({}, "", "/");
          } catch {
            // ignore history error
          }
        }}
      />
    );
  }

  const summaryStars = userDb?.stars ?? userProfile?.stars ?? 20;
  const summaryXp = userDb?.xp ?? userProfile?.xp ?? 240;
  const summaryStreak =
    userDb?.streak?.currentStreakDays ??
    userProfile?.streakDays ??
    userDb?.studyGoal?.currentStreakDays ??
    3;
  const summaryStreakStatus =
    userDb?.streak?.todayStatus ?? userProfile?.todayStreakStatus ?? "NOT_STREAK";
  const summaryGoalScore = userDb?.studyGoal?.targetScore ?? 9.0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          {/* Zone 1: Brand Identity */}
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-700 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold tracking-tight text-slate-900">
                Toán Khai Sáng
              </div>
              <div className="text-[11px] font-semibold text-slate-500">
                toankhaisang.app · 2025–2026
              </div>
            </div>
          </div>

          {/* Zone 2: 5-Pillar Primary Navigation */}
          <nav className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            {[
              { id: "overview", label: "Tổng quan", icon: Compass },
              { id: "arena", label: "Đấu Trường & Kho Đề", icon: Trophy },
              { id: "studio", label: "Xưởng Đề & Duyệt Chuẩn", icon: Wand2 },
              { id: "classrooms", label: "Lớp Học & Chấm Bài", icon: Users },
              { id: "vault_help", label: "Thư Viện & Trợ Giúp", icon: HeartHandshake },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id as MainTab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    isActive
                      ? "bg-blue-700 text-white shadow-xs"
                      : "text-slate-700 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Gamification & Firebase Auth */}
          <div className="flex items-center gap-2">
            <div className="hidden xl:flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
              <span className="inline-flex items-center gap-1 text-amber-600 font-mono">
                <Star className="h-3.5 w-3.5 fill-amber-500" />
                {summaryStars}
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 text-indigo-700 font-mono">
                <Sparkles className="h-3.5 w-3.5" />
                {summaryXp}
              </span>
              <span className="text-slate-300">|</span>
              <span
                className={`inline-flex items-center gap-1 font-mono ${
                  summaryStreakStatus === "FREEZE" ? "text-sky-700" : "text-orange-600"
                }`}
              >
                {summaryStreakStatus === "FREEZE" ? (
                  <Snowflake className="h-3.5 w-3.5" />
                ) : (
                  <Flame className="h-3.5 w-3.5" />
                )}
                {summaryStreak}d
              </span>
            </div>

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setShowAccountModal(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-950 hover:border-emerald-500 cursor-pointer"
              >
                <User className="h-3.5 w-3.5 text-emerald-700" />
                <span className="max-w-28 truncate">{displayName}</span>
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-blue-800">
                  {activePersona === "teacher"
                    ? "GV"
                    : activePersona === "volunteer"
                      ? "TNV"
                      : "HS"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!authReady}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Đăng nhập Google</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {toastNotice && (
        <div className="mx-auto max-w-6xl px-4 pt-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 flex items-center justify-between">
            <span>{toastNotice}</span>
            <button
              type="button"
              onClick={() => setToastNotice(null)}
              className="underline cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Account & Role Mode Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Tài khoản &amp; Vai trò Hệ sinh thái
              </h3>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                {authError}
              </div>
            )}

            {firebaseUser ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="font-extrabold text-sm text-slate-900">{displayName}</div>
                  <div className="text-slate-500">{firebaseUser.email}</div>
                  <div className="mt-1 font-mono text-[11px] font-bold text-amber-700">
                    Mentor XP: {userProfile?.mentorXp || 0} · Sao: {summaryStars} · XP: {summaryXp}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-extrabold text-slate-800">Chọn chế độ hiển thị chính:</div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "student", label: "Học sinh" },
                      { id: "teacher", label: "Giáo viên" },
                      { id: "volunteer", label: "Tình nguyện viên" },
                    ].map((roleOpt) => (
                      <button
                        key={roleOpt.id}
                        type="button"
                        onClick={() => handleSwitchPersona(roleOpt.id as PersonaMode)}
                        className={`rounded-xl border py-2 font-extrabold cursor-pointer ${
                          activePersona === roleOpt.id
                            ? "border-blue-600 bg-blue-50 text-blue-900"
                            : "border-slate-200 text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        {roleOpt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 py-2.5 font-extrabold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Đăng xuất tài khoản</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-slate-600 leading-relaxed">
                  Đăng nhập bằng tài khoản Google để đồng bộ Kho Đáp án Chuẩn, Lớp học theo năm học,
                  Bài chấm AI/Thầy, Thư viện riêng và Mạng lưới Trợ giúp.
                </p>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 py-2.5 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Đăng nhập bằng Google</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="pb-12">
        {activeTab === "overview" && (
          <div className="mx-auto max-w-6xl space-y-6 p-4 pt-6">
            <section className="rounded-3xl border border-slate-200 bg-white p-6 md:p-8">
              <div className="grid gap-6 md:grid-cols-12 items-center">
                <div className="md:col-span-8 space-y-3">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-extrabold text-blue-800">
                    <Target className="h-3.5 w-3.5" />
                    <span>HỆ SINH THÁI GIÁO DỤC TOÁN KHAI SÁNG 5 TRỤ CỘT</span>
                  </span>
                  <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 leading-tight">
                    Chào {displayName}, sẵn sàng chinh phục mục tiêu{" "}
                    <span className="text-blue-700">{summaryGoalScore}/10 điểm</span>
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Nền tảng tích hợp trọn vẹn: Kho 2.067 đề thi chuẩn Bộ GD&amp;ĐT 2025–2026,
                    Xưởng tái tạo &amp; phối trộn đề AI cho giáo viên, Lớp học theo năm học/học kỳ,
                    Chấm bài Hybrid AI + Thầy duyệt, Báo cáo Phụ huynh qua Email/Zalo/Messenger và
                    Mạng lưới Trợ giúp đồng đẳng.
                  </p>
                  <div className="flex flex-wrap gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab("arena")}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Trophy className="h-4 w-4" />
                      <span>Vào Đấu Trường &amp; Kho Đề</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("studio")}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <Wand2 className="h-4 w-4 text-indigo-700" />
                      <span>Xưởng Biên Soạn GV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("classrooms")}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <Users className="h-4 w-4 text-blue-700" />
                      <span>Lớp Học &amp; Chấm Bài</span>
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Ví Sao thưởng</div>
                    <div className="mt-1 text-2xl font-extrabold text-amber-600 font-mono">
                      {summaryStars}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Điểm kinh nghiệm</div>
                    <div className="mt-1 text-2xl font-extrabold text-indigo-700 font-mono">
                      {summaryXp} XP
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Đáp án chuẩn Cloud</div>
                    <div className="mt-1 text-xl font-extrabold text-emerald-700 font-mono">
                      {canonicalQuestions.filter((q) => q.approvalStatus === "approved").length} câu
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Phiếu trợ giúp</div>
                    <div className="mt-1 text-xl font-extrabold text-blue-700 font-mono">
                      {helpTickets.length} phiếu
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <Wand2 className="h-5 w-5 text-indigo-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Biên Soạn Đề &amp; Kho Đáp Án Chuẩn
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Biến đổi tham số, phối trộn liên chủ đề, chuyển đổi định dạng 3 phần và phê duyệt
                  đáp án chuẩn để AI chấm bài bám sát phương pháp của thầy cô.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <BookOpen className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Lớp Học 2 Chiều &amp; Báo Cáo Phụ Huynh
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Tổ chức lớp theo Năm học / Học kỳ, phân luồng bài giao cá nhân hóa và xuất phiếu
                  báo cáo kết quả học tập gửi qua Email, Zalo, Messenger chỉ với 1 chạm.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <HeartHandshake className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Thư Viện Riêng &amp; Kèm Cặp Đồng Đẳng
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Học sinh tự tạo bộ đề ôn lỗi sai, mở phiếu hỏi bài khó và được ghép cặp với bạn
                  học giỏi, tình nguyện viên hoặc thầy cô hướng dẫn từng bước.
                </p>
              </div>
            </section>
          </div>
        )}

        {activeTab === "arena" && (
          <div className="pt-3">
            <VinaTestArenaModule
              currentUser={{
                uid: activeUid,
                displayName,
                email: firebaseUser?.email,
              }}
              currentUserName={displayName}
              initialDatabase={mergedInitialDb}
              onDatabaseChange={handleDatabaseChange}
              onAskAiTutor={handleAskAiTutor}
              externalCustomExam={externalCustomExam}
              onSaveQuestionToVault={handleQuickSaveToVault}
              onRequestPeerHelp={handleQuickRequestPeerHelp}
            />
          </div>
        )}

        {activeTab === "studio" && (
          <TeacherStudioPanel
            uid={firebaseUser?.uid || null}
            displayName={displayName}
            canonicalQuestions={canonicalQuestions}
            seedQuestions={seedLibrary.questions}
            teacherClassrooms={teacherClassrooms}
            onRequireSignIn={handleGoogleSignIn}
            onNavigateToClassrooms={() => setActiveTab("classrooms")}
          />
        )}

        {activeTab === "classrooms" && (
          <ClassroomEcosystemPanel
            uid={firebaseUser?.uid || null}
            displayName={displayName}
            personaMode={activePersona}
            teacherClassrooms={teacherClassrooms}
            enrolledClassRefs={enrolledClassRefs}
            submissions={submissions}
            canonicalQuestions={canonicalQuestions}
            seedQuestions={seedLibrary.questions}
            onRequireSignIn={handleGoogleSignIn}
            onPreviewReport={(id) => setReportIdParam(id)}
          />
        )}

        {activeTab === "vault_help" && (
          <PersonalVaultAndPeerHelpPanel
            uid={firebaseUser?.uid || null}
            displayName={displayName}
            personaMode={activePersona}
            vaultItems={vaultItems}
            helpTickets={helpTickets}
            communityHelpers={communityHelpers}
            canonicalQuestions={canonicalQuestions}
            seedQuestions={seedLibrary.questions}
            onRequireSignIn={handleGoogleSignIn}
            onPracticeQuestions={(title, questions) => {
              setExternalCustomExam({ title, questions, nonce: Date.now() });
              setActiveTab("arena");
            }}
          />
        )}
      </main>
    </div>
  );
}
