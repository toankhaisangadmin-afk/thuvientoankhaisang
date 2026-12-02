import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lazyWithRetry } from "./utils/lazyWithRetry";
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HeartHandshake,
  Layers,
  LogIn,
  LogOut,
  Repeat,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  Users,
  Video,
  Wand2,
  X,
} from "lucide-react";
import {
  OfflineIndicator,
  PWAInstallButton,
  ThemeSwitcher,
  useThemeMode,
  type ThemeMode,
} from "./components/ThemeAndPwaControls";
import { TeacherStudentHandbookModal } from "./components/TeacherStudentHandbookModal";
import { SharedResourceViewerModal } from "./components/SharedResourceViewerModal";
import { EdgeAdminWarehouseModal } from "./components/EdgeAdminWarehouseModal";
import { ParentReportViewer } from "./modules/ecosystem/ParentReportViewer";
import { reconcileLibraryWithSeed } from "./modules/vinatest/vinatest-importer";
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
  clearWorkspaceAccessToken,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from "./lib/firebase";
import {
  createHelpTicket,
  ensureUserProfile,
  generateShortId,
  isRootAdminEmail,
  savePersonalVaultItem,
  saveQuestionToCanonicalBank,
  subscribeAdminRecord,
  subscribeCanonicalQuestions,
  subscribeCommunityHelpers,
  subscribeEnrolledClasses,
  subscribeHelpTickets,
  subscribePersonalVault,
  subscribeSubmissionsForRole,
  subscribeTeacherClassrooms,
  updateUserProfileFields,
} from "./services/firestoreEcosystem";
import {
  flushPendingOfflineDataUseCase,
  hydrateOfflineKnowledgeUseCase,
  loadSharedResourceUseCase,
  remixSharedResourceUseCase,
} from "./application/use-cases/examAndClassroomUseCases";
import type { LessonPlan5512, SharedResourceRecord } from "./domain/ports";
import { geminiEdgeAiGateway } from "./infrastructure/cloudflare/CloudflareEdgeAdapter";

const TeacherStudioPanel = lazyWithRetry(() =>
  import("./modules/ecosystem/TeacherStudioPanel").then((m) => ({
    default: m.TeacherStudioPanel,
  })),
);
const ClassroomEcosystemPanel = lazyWithRetry(() =>
  import("./modules/ecosystem/ClassroomEcosystemPanel").then((m) => ({
    default: m.ClassroomEcosystemPanel,
  })),
);
const PersonalVaultAndPeerHelpPanel = lazyWithRetry(() =>
  import("./modules/ecosystem/PersonalVaultAndPeerHelpPanel").then((m) => ({
    default: m.PersonalVaultAndPeerHelpPanel,
  })),
);
const AdminGovernancePanel = lazyWithRetry(() =>
  import("./modules/ecosystem/AdminGovernancePanel").then((m) => ({
    default: m.AdminGovernancePanel,
  })),
);
const VnEduParentConnectPortal = lazyWithRetry(() =>
  import("./modules/vnedu-parent/VnEduParentConnectPortal").then((m) => ({
    default: m.VnEduParentConnectPortal,
  })),
);
const LiveWorkspaceClassroomHub = lazyWithRetry(() =>
  import("./components/LiveWorkspaceClassroomHub").then((m) => ({
    default: m.LiveWorkspaceClassroomHub,
  })),
);
const ToanKhaiSangArenaModule = lazyWithRetry(
  () => import("./modules/toankhaisang/ToanKhaiSangArenaModule"),
);
const EurekaTeacherClassroomLMS = lazyWithRetry(() =>
  import("./modules/eureka-lms/EurekaTeacherClassroomLMS").then((m) => ({
    default: m.EurekaTeacherClassroomLMS,
  })),
);

const seedLibrary = seedDataRaw as unknown as VinaTestDataLibrary;

type MainTab =
  | "overview"
  | "arena"
  | "studio"
  | "classrooms"
  | "vault_help"
  | "admin"
  | "eureka_lms"
  | "vnedu_parent";

const STORAGE_KEY_PREFIX = "toankhaisang_db_v6_";
const LEGACY_STORAGE_KEY_PREFIX = "toankhaisang_vinatest_db_v5_";

function loadUserDatabase(uid: string): Partial<PersistedUserDatabase> | null {
  try {
    const raw =
      localStorage.getItem(`${STORAGE_KEY_PREFIX}${uid}`) ||
      localStorage.getItem(`${LEGACY_STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedUserDatabase>;
  } catch {
    return null;
  }
}

export default function App() {
  // Handle public parent report deep-link (?report=<reportId>) and 3rd-party embed (?embed=...)
  const [reportIdParam, setReportIdParam] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("report");
    } catch {
      return null;
    }
  });
  const [embedParams] = useState<{ module: string | null; tenant: string }>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return {
        module: sp.get("embed"),
        tenant: sp.get("tenant") || "tks-national",
      };
    } catch {
      return { module: null, tenant: "tks-national" };
    }
  });

  const { theme, setTheme } = useThemeMode();

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [hasAdminRecord, setHasAdminRecord] = useState(false);
  const [guestPersona, setGuestPersona] = useState<PersonaMode>("student");
  const syncedThemeUidRef = useRef<string | null>(null);

  // Real-time Firestore collections
  const [canonicalQuestions, setCanonicalQuestions] = useState<CanonicalQuestionDoc[]>([]);
  const [teacherClassrooms, setTeacherClassrooms] = useState<ClassroomDoc[]>([]);
  const [enrolledClassRefs, setEnrolledClassRefs] = useState<EnrolledClassRefDoc[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmissionDoc[]>([]);
  const [vaultItems, setVaultItems] = useState<PersonalVaultItemDoc[]>([]);
  const [helpTickets, setHelpTickets] = useState<PeerHelpTicketDoc[]>([]);
  const [communityHelpers, setCommunityHelpers] = useState<UserProfileDoc[]>([]);

  const [activeTab, setActiveTab] = useState<MainTab>("overview");
  const [inArenaExam, setInArenaExam] = useState<boolean>(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showHandbookModal, setShowHandbookModal] = useState(false);
  const [showEdgeAdminModal, setShowEdgeAdminModal] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);

  // Viral Colleague Share Deep-Link (?share=<slug>) & Direct Cockpit Routing
  const [shareSlugParam, setShareSlugParam] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("share");
    } catch {
      return null;
    }
  });
  const [sharedResource, setSharedResource] = useState<SharedResourceRecord | null>(null);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [studioInitialMode, setStudioInitialMode] = useState<
    "exam_bank" | "lesson_5512" | "standard_library"
  >("exam_bank");
  const [remixedLessonPlan, setRemixedLessonPlan] = useState<LessonPlan5512 | null>(null);
  const [remixedExamSeed, setRemixedExamSeed] = useState<{
    title: string;
    questionIds: string[];
    nonce: number;
  } | null>(null);
  const [classroomInitialSubTab, setClassroomInitialSubTab] = useState<
    | "assignments"
    | "roster"
    | "submissions"
    | "discussions"
    | "live_workspace"
    | "gradebook_reports"
  >("assignments");
  const [classroomSubTabNonce, setClassroomSubTabNonce] = useState<number>(0);
  const [teacherQuickQuery, setTeacherQuickQuery] = useState("");
  const teacherQuickSearchRef = useRef<HTMLInputElement | null>(null);

  const [externalCustomExam, setExternalCustomExam] = useState<{
    title: string;
    questions: MultipleChoiceQuestion[];
    nonce: number;
  } | null>(null);

  const activeUid = firebaseUser?.uid || "guest-ks-student";
  const displayName =
    userProfile?.displayName || firebaseUser?.displayName || "Học viên Khai Sáng";
  const activePersona: PersonaMode = userProfile?.personaMode || guestPersona;
  const isAdmin = Boolean(
    firebaseUser?.emailVerified &&
      (isRootAdminEmail(firebaseUser?.email) || hasAdminRecord),
  );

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
        setHasAdminRecord(false);
        syncedThemeUidRef.current = null;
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

  // Sync user's saved themePreference once when profile arrives
  useEffect(() => {
    if (
      firebaseUser &&
      userProfile?.themePreference &&
      syncedThemeUidRef.current !== firebaseUser.uid
    ) {
      syncedThemeUidRef.current = firebaseUser.uid;
      setTheme(userProfile.themePreference);
    }
  }, [firebaseUser, userProfile?.themePreference, setTheme]);

  // Hydrate 338+ Applied Math library from IndexedDB & auto-flush Offline Outbox when online
  useEffect(() => {
    void hydrateOfflineKnowledgeUseCase();
    const handleOnline = () => {
      void flushPendingOfflineDataUseCase();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  // Load Shared Resource if URL contains ?share=<slug>
  useEffect(() => {
    if (!shareSlugParam) {
      setSharedResource(null);
      setSharedLoading(false);
      return;
    }
    let active = true;
    setSharedLoading(true);
    void loadSharedResourceUseCase(shareSlugParam)
      .then((res) => {
        if (active) setSharedResource(res);
      })
      .catch(() => {
        if (active) setSharedResource(null);
      })
      .finally(() => {
        if (active) setSharedLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareSlugParam]);

  // Always-on lightweight identity & admin check (~2 docs total)
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    void flushPendingOfflineDataUseCase();

    const unsubProfile = onSnapshot(
      doc(db, "users", uid),
      (snap) => {
        if (snap.exists()) setUserProfile(snap.data() as UserProfileDoc);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );
    const unsubAdmin = subscribeAdminRecord(uid, setHasAdminRecord);

    return () => {
      unsubProfile();
      unsubAdmin();
    };
  }, [firebaseUser]);

  // Lazy Firestore subscription: Canonical Question Bank (only when Arena / Studio / Classrooms / Vault / Teacher Home active)
  useEffect(() => {
    if (!firebaseUser) return;
    const needsBank =
      activeTab === "studio" ||
      activeTab === "classrooms" ||
      activeTab === "arena" ||
      activeTab === "vault_help" ||
      (activePersona === "teacher" && activeTab === "overview");
    if (!needsBank) return;
    return subscribeCanonicalQuestions(firebaseUser.uid, setCanonicalQuestions);
  }, [firebaseUser, activeTab, activePersona]);

  // Lazy Firestore subscription: Teacher Classrooms
  useEffect(() => {
    if (!firebaseUser) return;
    const needsTeacherClasses =
      activePersona === "teacher" || activeTab === "classrooms" || activeTab === "studio";
    if (!needsTeacherClasses) return;
    return subscribeTeacherClassrooms(firebaseUser.uid, setTeacherClassrooms);
  }, [firebaseUser, activeTab, activePersona]);

  // Lazy Firestore subscription: Enrolled Student Classrooms
  useEffect(() => {
    if (!firebaseUser) return;
    const needsEnrolled = activePersona === "student" || activeTab === "classrooms";
    if (!needsEnrolled) return;
    return subscribeEnrolledClasses(firebaseUser.uid, setEnrolledClassRefs);
  }, [firebaseUser, activeTab, activePersona]);

  // Lazy Firestore subscription: Personal Spaced-Repetition Vault
  useEffect(() => {
    if (!firebaseUser) return;
    const needsVault =
      activeTab === "vault_help" || (activePersona === "student" && activeTab === "overview");
    if (!needsVault) return;
    return subscribePersonalVault(firebaseUser.uid, setVaultItems);
  }, [firebaseUser, activeTab, activePersona]);

  // Lazy Firestore subscription: Peer Help Realtime Tickets & Helpers
  useEffect(() => {
    if (!firebaseUser) return;
    const needsHelp =
      activeTab === "vault_help" ||
      activeTab === "admin" ||
      ((activePersona === "volunteer" || activePersona === "teacher") && activeTab === "overview");
    if (!needsHelp) return;
    const unsubTickets = subscribeHelpTickets(setHelpTickets);
    const unsubHelpers = subscribeCommunityHelpers(setCommunityHelpers);
    return () => {
      unsubTickets();
      unsubHelpers();
    };
  }, [firebaseUser, activeTab, activePersona]);

  // Lazy Firestore subscription: Submissions based on active persona & view
  useEffect(() => {
    if (!firebaseUser) return;
    const needsSubs =
      activeTab === "classrooms" || (activePersona === "teacher" && activeTab === "overview");
    if (!needsSubs) return;
    return subscribeSubmissionsForRole(firebaseUser.uid, activePersona, setSubmissions);
  }, [firebaseUser, activePersona, activeTab]);

  // Sync local CBT state when user changes
  useEffect(() => {
    setUserDb(loadUserDatabase(activeUid));
  }, [activeUid]);

  const handleThemeChange = (next: ThemeMode) => {
    setTheme(next);
    if (firebaseUser) {
      updateUserProfileFields(firebaseUser.uid, { themePreference: next }).catch(() => {
        // Non-fatal preference sync
      });
    }
  };

  const handleDatabaseChange = useCallback(
    (nextDb: PersistedUserDatabase) => {
      setUserDb(nextDb);
      try {
        localStorage.setItem(`${STORAGE_KEY_PREFIX}${activeUid}`, JSON.stringify(nextDb));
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
      const cred = await signInWithPopup(auth, googleProvider);
      if (isRootAdminEmail(cred.user?.email)) {
        if (!cred.user.emailVerified) {
          setAuthError(
            "Tài khoản Google chưa được xác minh email (emailVerified). Vui lòng xác minh email Google trước khi truy cập quyền Quản trị viên.",
          );
          setShowAccountModal(true);
          return;
        }
        showToast(
          `Xác thực Google Auth thành công: Quyền Quản trị viên Gốc (${cred.user.email}) đã được kích hoạt.`,
        );
      }
      setShowAccountModal(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Đăng nhập Google chưa thành công.";
      setAuthError(msg);
      setShowAccountModal(true);
    }
  };

  const handleSignOut = async () => {
    clearWorkspaceAccessToken();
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
      onChunk?: (partialText: string) => void,
    ): Promise<string> => {
      const res = await geminiEdgeAiGateway.askSocraticHint({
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
        onChunk,
      });
      return res.reply;
    },
    [],
  );

  // Global keyboard shortcuts: Escape closes account modal, Ctrl/Cmd+K focuses teacher quick command search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && showAccountModal) {
        setShowAccountModal(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (teacherQuickSearchRef.current) {
          e.preventDefault();
          teacherQuickSearchRef.current.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAccountModal]);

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
      showToast("Đã lưu câu hỏi vào Thư viện riêng (tự xếp lịch ôn tập giãn cách)!");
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

  const clearShareSlugParam = () => {
    setShareSlugParam(null);
    setSharedResource(null);
    try {
      window.history.replaceState({}, "", "/");
    } catch {
      // ignore history errors
    }
  };

  const handleRemixSharedResource = async (resource: SharedResourceRecord) => {
    if (!firebaseUser) {
      showToast("Đăng nhập Google để nhân bản tài nguyên về Studio của Thầy/Cô!");
      setShowAccountModal(true);
      throw new Error("Cần đăng nhập Google trước khi nhân bản về Studio.");
    }
    await remixSharedResourceUseCase(resource.shareSlug).catch(() => {});
    if (activePersona !== "teacher") {
      await handleSwitchPersona("teacher").catch(() => {});
    }
    if (resource.resourceType === "lesson_plan") {
      const lpPayload = resource.payload as Partial<LessonPlan5512>;
      const nowIso = new Date().toISOString();
      const emptyStage = (title: string, durationMin: number) => ({
        title,
        durationMin,
        goal: "",
        content: "",
        expectedProduct: "",
        organization: "",
      });
      const clonedLesson: LessonPlan5512 = {
        id: `lp_remix_${Date.now().toString(36)}`,
        authorUid: firebaseUser.uid,
        authorName: displayName,
        lessonTitle: lpPayload.lessonTitle
          ? `${lpPayload.lessonTitle} (Bản nhân bản)`
          : resource.title,
        subjectName: lpPayload.subjectName || resource.subjectName,
        gradeLevel: lpPayload.gradeLevel || resource.gradeLevel,
        textbookSeries: lpPayload.textbookSeries || "Kết nối tri thức với cuộc sống",
        durationPeriods: lpPayload.durationPeriods || 1,
        objectives: lpPayload.objectives || {
          knowledge: "",
          competencies: "",
          qualities: "",
        },
        equipment: lpPayload.equipment || "",
        activities: lpPayload.activities || {
          khoiDong: emptyStage("Hoạt động 1: Khởi động", 5),
          hinhThanhKienThuc: emptyStage("Hoạt động 2: Hình thành kiến thức", 20),
          luyenTap: emptyStage("Hoạt động 3: Luyện tập", 12),
          vanDung: emptyStage("Hoạt động 4: Vận dụng", 8),
        },
        homework: lpPayload.homework || "",
        quickQuizSeeds: lpPayload.quickQuizSeeds || [],
        googleDocUrl: "",
        googleSlidesUrl: "",
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setRemixedLessonPlan(clonedLesson);
      setStudioInitialMode("lesson_5512");
      setActiveTab("studio");
      clearShareSlugParam();
      showToast(`Đã nhân bản Giáo án "${clonedLesson.lessonTitle}" về Xưởng Giáo Án CV 5512!`);
      return;
    }

    const questionsList = Array.isArray(resource.payload?.questions)
      ? (resource.payload.questions as Array<Partial<MultipleChoiceQuestion>>)
      : [];
    const savedIds: string[] = [];
    for (const q of questionsList.slice(0, 30)) {
      if (!q.content) continue;
      const savedId = await saveQuestionToCanonicalBank({
        id: generateShortId("qrmx"),
        authorId: firebaseUser.uid,
        authorName: displayName,
        subjectId: q.subjectId || "math",
        topicId: q.topicId || "general",
        trackIds: q.trackIds || ["track-thpt-qg"],
        format: q.format || "mcq",
        questionType: q.questionType || "calculation",
        difficulty: q.difficulty || "thong_hieu",
        grade: q.grade || "GRADE_12",
        chapter: q.chapter || resource.title,
        topic: q.topic || resource.subjectName,
        questionCategory: q.questionCategory || "Nhân bản từ đồng nghiệp",
        crossTopics: [],
        parentQuestionId: q.id || "",
        content: q.content,
        options: q.options || [
          { id: "A", text: "Phương án A" },
          { id: "B", text: "Phương án B" },
          { id: "C", text: "Phương án C" },
          { id: "D", text: "Phương án D" },
        ],
        correctOptionId: q.correctOptionId || "A",
        statements: q.statements || [],
        shortAnswerValue: q.shortAnswerValue || "",
        explanation: q.explanation || "",
        structuredExplanation: q.structuredExplanation || {
          givenInfo: "",
          conceptHint: "",
          stepByStep: q.explanation || "",
          commonTrap: "",
        },
        approvalStatus: "draft",
        approvedBy: "",
      });
      savedIds.push(savedId);
    }
    setRemixedExamSeed({
      title: `${resource.title} (Bản nhân bản)`,
      questionIds: savedIds,
      nonce: Date.now(),
    });
    setStudioInitialMode("exam_bank");
    setActiveTab("studio");
    clearShareSlugParam();
    showToast(`Đã nhân bản Đề thi (${savedIds.length} câu) vào Xưởng Đề của Thầy/Cô!`);
  };

  const mergedInitialDb = useMemo(() => {
    const base = userDb ? { ...userDb } : {};
    const currentLib = reconcileLibraryWithSeed(base.library, seedLibrary);
    if (canonicalQuestions.length === 0) {
      return {
        ...base,
        library: currentLib,
      };
    }
    const seen = new Set(currentLib.questions.map((q) => q.id));
    const approvedCloud = canonicalQuestions.filter(
      (q) => q.approvalStatus === "approved" && !seen.has(q.id),
    );
    return {
      ...base,
      library: {
        ...currentLib,
        questions:
          approvedCloud.length > 0
            ? [...approvedCloud, ...currentLib.questions]
            : currentLib.questions,
      },
    };
  }, [userDb, canonicalQuestions]);

  // Pool for launching 5-question micro-goal & spaced repetition sessions from Overview
  const allQuestionPool = useMemo(() => {
    const map = new Map<string, MultipleChoiceQuestion>();
    for (const q of canonicalQuestions) map.set(q.id, q);
    for (const q of seedLibrary.questions) {
      if (!map.has(q.id)) map.set(q.id, q);
    }
    return Array.from(map.values());
  }, [canonicalQuestions]);

  const dueVaultItems = useMemo(() => {
    const now = Date.now();
    return vaultItems.filter((item) => !item.mastered && (item.nextReviewAt ?? 0) <= now);
  }, [vaultItems]);

  const launchQuick5Questions = () => {
    const qs = allQuestionPool.filter((q) => q.content && q.content.length > 15).slice(0, 5);
    if (qs.length === 0) {
      setActiveTab("arena");
      return;
    }
    setExternalCustomExam({
      title: "Mục tiêu 10 phút hôm nay (5 câu trọng tâm)",
      questions: qs,
      nonce: Date.now(),
    });
    setActiveTab("arena");
  };

  const launchDueSpacedRepetition = () => {
    const ids = new Set(dueVaultItems.map((i) => i.questionId).filter(Boolean));
    const qs = allQuestionPool.filter((q) => ids.has(q.id));
    if (qs.length === 0) {
      setActiveTab("vault_help");
      return;
    }
    setExternalCustomExam({
      title: `Ôn tập giãn cách đến hạn (${qs.length} câu)`,
      questions: qs,
      nonce: Date.now(),
    });
    setActiveTab("arena");
  };

  // Role-adapted desktop navigation (compact 1 row)
  const navItems = useMemo(() => {
    const adminItem = {
      id: "admin" as MainTab,
      label: "Quản trị",
      shortLabel: "Quản trị",
      icon: ShieldCheck,
    };
    const eurekaItem = {
      id: "eureka_lms" as MainTab,
      label: "Eureka LMS",
      shortLabel: "Eureka LMS",
      icon: GraduationCap,
    };
    const vnEduItem = {
      id: "vnedu_parent" as MainTab,
      label: "Sổ Liên Lạc",
      shortLabel: "Liên lạc",
      icon: BookOpen,
    };
    if (activePersona === "teacher") {
      const items = [
        { id: "overview" as MainTab, label: "Bảng điều khiển", shortLabel: "Trang chủ", icon: Compass },
        eurekaItem,
        vnEduItem,
        { id: "studio" as MainTab, label: "Xưởng Đề", shortLabel: "Xưởng Đề", icon: Wand2 },
        { id: "classrooms" as MainTab, label: "Lớp & Chấm bài", shortLabel: "Lớp học", icon: Users },
        { id: "arena" as MainTab, label: "Kho Đề 2.067", shortLabel: "Kho Đề", icon: Trophy },
        ...(isAdmin ? [adminItem] : []),
      ];
      return items;
    }
    if (activePersona === "volunteer") {
      const items = [
        { id: "overview" as MainTab, label: "Trực chiến", shortLabel: "Trang chủ", icon: Compass },
        eurekaItem,
        vnEduItem,
        { id: "vault_help" as MainTab, label: "Hàng đợi Trợ giúp", shortLabel: "Trợ giúp", icon: HeartHandshake },
        { id: "arena" as MainTab, label: "Kho Đề 2.067", shortLabel: "Kho Đề", icon: Trophy },
        ...(isAdmin ? [adminItem] : []),
      ];
      return items;
    }
    return [
      { id: "overview" as MainTab, label: "Trang chủ", shortLabel: "Trang chủ", icon: Compass },
      eurekaItem,
      vnEduItem,
      { id: "arena" as MainTab, label: "Phòng thi & Kho Đề", shortLabel: "Phòng thi", icon: Trophy },
      { id: "classrooms" as MainTab, label: "Lớp học", shortLabel: "Lớp học", icon: Users },
      { id: "vault_help" as MainTab, label: "Thư viện & Hỏi bài", shortLabel: "Thư viện", icon: HeartHandshake },
      ...(isAdmin ? [adminItem] : []),
    ];
  }, [activePersona, isAdmin]);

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

  // If URL has ?embed=<module>&tenant=<tenantId>, render clean 3rd-party embed widget
  if (
    embedParams.module === "vnedu_parent" ||
    embedParams.module === "eureka_exam" ||
    embedParams.module === "azota_exam" ||
    embedParams.module === "live_classroom"
  ) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2 md:p-4">
        <Suspense
          fallback={
            <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs font-bold text-slate-500">
              Đang tải module nhúng...
            </div>
          }
        >
          {embedParams.module === "vnedu_parent" && (
            <VnEduParentConnectPortal
              compactEmbed={true}
              tenantId={embedParams.tenant}
              currentUser={
                firebaseUser
                  ? {
                      uid: firebaseUser.uid,
                      displayName,
                      email: firebaseUser.email,
                    }
                  : null
              }
            />
          )}
          {(embedParams.module === "eureka_exam" || embedParams.module === "azota_exam") && (
            <EurekaTeacherClassroomLMS
              currentUser={{
                uid: activeUid,
                displayName,
                email: firebaseUser?.email,
                role: activePersona === "teacher" ? "teacher" : "student",
              }}
              onOpenStandardLibrary={() => setActiveTab("studio")}
            />
          )}
          {embedParams.module === "live_classroom" && (
            <div className="mx-auto max-w-5xl">
              <LiveWorkspaceClassroomHub
                tenantId={embedParams.tenant}
                classroomId={`embed-${embedParams.tenant}`}
                classroomName={`Lớp học Trực tuyến (${embedParams.tenant})`}
                canManage={activePersona === "teacher" || isAdmin}
                currentUser={{
                  uid: activeUid,
                  displayName,
                }}
              />
            </div>
          )}
        </Suspense>
      </div>
    );
  }

  const summaryStars = userDb?.stars ?? userProfile?.stars ?? 0;
  const summaryXp = userDb?.xp ?? userProfile?.xp ?? 0;
  const summaryStreak =
    userDb?.streak?.currentStreakDays ??
    userProfile?.streakDays ??
    userDb?.studyGoal?.currentStreakDays ??
    0;
  const summaryStreakStatus =
    userDb?.streak?.todayStatus ?? userProfile?.todayStreakStatus ?? "NOT_STREAK";
  const summaryGoalScore = userDb?.studyGoal?.targetScore ?? 9.0;

  const dailyGoalTarget = userProfile?.dailyMicroGoalCount ?? 5;
  const todayStr = new Date().toLocaleDateString("vi-VN");
  const todayQuestionsDone = (userDb?.history || [])
    .filter((h) => h.completedAt?.includes(todayStr))
    .reduce((acc, h) => acc + (h.totalQuestions || 0), 0);
  const dailyProgressPct = Math.min(
    100,
    Math.round((todayQuestionsDone / Math.max(1, dailyGoalTarget)) * 100),
  );

  const openHelpTickets = helpTickets.filter((t) => t.status === "open");
  const myClaimedTickets = helpTickets.filter(
    (t) => t.status === "in_progress" && t.assignedHelperId === firebaseUser?.uid,
  );
  const pendingSubmissions = submissions.filter((s) => s.teacherReviewStatus !== "graded");
  const approvedBankCount = canonicalQuestions.filter(
    (q) => q.approvalStatus === "approved",
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Strict 1-Row 3-Zone Top Navigation Bar */}
      <header className="print:hidden sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 md:px-5">
          {/* Zone 1: Brand Identity */}
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className="flex shrink-0 items-center gap-2 text-left cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-blue-700 text-white">
              <GraduationCap className="h-4.5 w-4.5" />
            </div>
            <div className="leading-tight whitespace-nowrap">
              <div className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Toán Khai Sáng
              </div>
              <div className="hidden sm:block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                toankhaisang.app
              </div>
            </div>
          </button>

          {/* Zone 2: Desktop Single-Row Navigation */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? "bg-blue-700 text-white shadow-xs"
                      : "text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Compact Utility Cluster (Handbook, Admin, Theme, PWA, Account) */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHandbookModal(true)}
              title="Cẩm nang hướng dẫn Giáo viên & Học sinh"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <BookOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden lg:inline">Cẩm nang</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowEdgeAdminModal(true)}
                title="Quản trị Kho học liệu & Tài nguyên đa phương tiện"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden lg:inline">Quản trị Kho</span>
              </button>
            )}
            <ThemeSwitcher theme={theme} onChange={handleThemeChange} />
            <PWAInstallButton />

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setShowAccountModal(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1.5 text-xs font-bold text-emerald-950 dark:text-emerald-100 hover:border-emerald-500 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <User className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                <span className="hidden sm:inline max-w-24 truncate">{displayName}</span>
                <span className="rounded bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-800 dark:text-blue-300">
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
                onClick={() => setShowAccountModal(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-600 disabled:opacity-50 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Đăng nhập</span>
                <span className="sm:hidden">Vào</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <OfflineIndicator />

      {toastNotice && (
        <div
          role="status"
          aria-live="polite"
          className="print:hidden fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm"
        >
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-4 py-3 text-xs font-bold text-emerald-900 dark:text-emerald-100 shadow-lg">
            <span>{toastNotice}</span>
            <button
              type="button"
              onClick={() => setToastNotice(null)}
              className="shrink-0 text-emerald-700 dark:text-emerald-300 underline cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Account & Role Mode Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Tài khoản &amp; Vai trò Hệ sinh thái
              </h3>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                {authError}
              </div>
            )}

            <div className="space-y-4 text-xs">
              {firebaseUser ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 space-y-1">
                  <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                    {displayName}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                    <span>{firebaseUser.email}</span>
                    {firebaseUser.emailVerified && (
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        · Đã xác thực Google Auth
                      </span>
                    )}
                    {isAdmin && (
                      <span className="font-extrabold text-blue-700 dark:text-blue-400">
                        · Quản trị viên{isRootAdminEmail(firebaseUser.email) ? " Gốc" : ""}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    Mentor XP: {userProfile?.mentorXp || 0} · Đã giúp: {userProfile?.helpedCount || 0} · Sao:{" "}
                    {summaryStars} · XP: {summaryXp}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    Đăng nhập Google để đồng bộ Kho Đáp án Chuẩn, Lớp học theo năm học, Bài chấm
                    AI/Thầy, Thư viện riêng và Mạng lưới Trợ giúp.
                  </p>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 py-2.5 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Đăng nhập bằng Google</span>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="font-extrabold text-slate-800 dark:text-slate-200">
                  Chọn giao diện theo vai trò của bạn:
                </div>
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
                      className={`min-h-[44px] rounded-xl border py-2 font-extrabold cursor-pointer ${
                        activePersona === roleOpt.id
                          ? "border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200"
                          : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                      }`}
                    >
                      {roleOpt.label}
                    </button>
                  ))}
                </div>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("admin");
                    setShowAccountModal(false);
                  }}
                  className="inline-flex w-full min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 py-2.5 font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-600 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Mở Trung tâm Điều hành Quản trị</span>
                </button>
              )}

              {firebaseUser && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex w-full min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 py-2.5 font-extrabold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Đăng xuất tài khoản</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className={showHandbookModal ? "print:hidden pb-20 md:pb-12" : "pb-20 md:pb-12"}>
        {userProfile?.accountStatus === "suspended" && !isAdmin ? (
          <div className="mx-auto max-w-3xl p-6">
            <div className="rounded-3xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <h2 className="text-lg font-extrabold text-red-700 dark:text-red-300">
                Tài khoản hiện đang tạm khóa bởi Quản trị viên
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Tài khoản <strong>{displayName}</strong> đang tạm thời bị hạn chế quyền truy cập.
                Vui lòng liên hệ Ban Điều hành Toán Khai Sáng để được hỗ trợ mở khóa.
              </p>
            </div>
          </div>
        ) : (
          <>
            {activeTab === "overview" && (
          <div className="mx-auto max-w-6xl space-y-6 p-4 pt-6">
            {/* PERSONA 1: STUDENT HOME ("Hôm nay em làm gì?" + Spaced Repetition) */}
            {activePersona === "student" && (
              <>
                <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 md:p-7">
                  <div className="grid gap-6 md:grid-cols-12 items-center">
                    <div className="md:col-span-7 space-y-3">
                      <div className="text-xs font-extrabold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                        Hôm nay em làm gì? · Mục tiêu {summaryGoalScore}/10
                      </div>
                      <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-slate-100 leading-tight text-balance">
                        Chào {displayName}, chỉ 10 phút mỗi ngày để giữ nhịp học
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        Hoàn thành {dailyGoalTarget} câu trọng tâm hôm nay để giữ chuỗi{" "}
                        <strong>{summaryStreak} ngày</strong> và củng cố chắc các dạng toán thường
                        gặp.
                      </p>

                      {/* Daily Micro-goal Progress Bar */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-slate-700 dark:text-slate-300">
                            Tiến độ hôm nay
                          </span>
                          <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                            {todayQuestionsDone}/{dailyGoalTarget} câu ({dailyProgressPct}%)
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-blue-600 transition-all"
                            style={{ width: `${Math.max(8, dailyProgressPct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2.5 pt-2">
                        <button
                          type="button"
                          onClick={launchQuick5Questions}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <Trophy className="h-4 w-4" />
                          <span>Luyện 5 câu ngay</span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("arena")}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <BookOpen className="h-4 w-4 text-blue-600" />
                          <span>Mở Kho 2.067 Đề</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("classrooms")}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Users className="h-4 w-4 text-emerald-600" />
                          <span>Lớp học ({enrolledClassRefs.length})</span>
                        </button>
                      </div>
                    </div>

                    {/* Right: Spaced Repetition Queue + Companion Stats */}
                    <div className="md:col-span-5 space-y-3">
                      <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/40 p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
                            <Repeat className="h-4 w-4 text-indigo-600" />
                            <span>Ôn tập giãn cách đến hạn</span>
                          </span>
                          <span className="font-mono text-xs font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                            {dueVaultItems.length} câu
                          </span>
                        </div>
                        {dueVaultItems.length === 0 ? (
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            Chưa có câu lỗi sai đến hạn hôm nay. Khi làm bài, bấm{" "}
                            <strong>Lưu vào Thư viện</strong> để hệ thống nhắc ôn theo chu kỳ 1 · 3 · 7 · 14 · 30 ngày.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {dueVaultItems.slice(0, 2).map((it) => (
                              <div
                                key={it.id}
                                className="truncate rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                              >
                                • {it.title}
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={launchDueSpacedRepetition}
                              className="w-full min-h-[40px] rounded-xl bg-indigo-700 py-2 text-xs font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
                            >
                              Ôn ngay {dueVaultItems.length} câu đến hạn →
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            Ví Sao
                          </div>
                          <div className="mt-0.5 text-lg font-extrabold text-amber-600 font-mono tabular-nums">
                            {summaryStars}
                          </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            Kinh nghiệm
                          </div>
                          <div className="mt-0.5 text-lg font-extrabold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                            {summaryXp}
                          </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            Chuỗi ngày
                          </div>
                          <div className="mt-0.5 text-lg font-extrabold text-orange-600 font-mono tabular-nums">
                            {summaryStreak}d
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* PERSONA 2: VOLUNTEER / STUDENT MENTOR HOME */}
            {activePersona === "volunteer" && (
              <section className="rounded-3xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 p-6 md:p-7 space-y-5">
                <div className="grid gap-6 md:grid-cols-12 items-center">
                  <div className="md:col-span-7 space-y-3">
                    <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      Trực chiến Hỗ trợ Đồng đẳng · Chế độ Tình nguyện viên
                    </div>
                    <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-slate-100 leading-tight text-balance">
                      Chào {displayName}, đang có {openHelpTickets.length} câu hỏi cần bạn gỡ rối
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Sử dụng gợi ý Socratic 3 bước và bộ gõ LaTeX nhanh để dẫn dắt các bạn học
                      sinh tự tìm ra đáp án thay vì chép lời giải sẵn.
                    </p>
                    <div className="flex flex-wrap gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab("vault_help")}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <HeartHandshake className="h-4 w-4" />
                        <span>Mở Hàng đợi Trợ giúp ({openHelpTickets.length})</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("arena")}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <BookOpen className="h-4 w-4 text-blue-600" />
                        <span>Tra cứu Kho 2.067 Đề</span>
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-5 grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/40 p-4">
                      <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        Đang chờ nhận
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                        {openHelpTickets.length} phiếu
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        Bạn đang kèm
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-blue-700 dark:text-blue-400 font-mono tabular-nums">
                        {myClaimedTickets.length} phiếu
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        Học sinh đã giúp
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                        {userProfile?.helpedCount || 0} lượt
                      </div>
                    </div>
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/40 p-4">
                      <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                        Mentor XP
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-2xl font-extrabold text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                        <Award className="h-5 w-5" />
                        {userProfile?.mentorXp || 0}
                      </div>
                    </div>
                  </div>
                </div>

                {openHelpTickets.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-2">
                    <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      Phiếu mới nhất đang chờ hỗ trợ:
                    </div>
                    <div className="grid gap-2 md:grid-cols-3">
                      {openHelpTickets.slice(0, 3).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setActiveTab("vault_help")}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-left hover:border-emerald-400 cursor-pointer space-y-1"
                        >
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {t.requesterName} · {t.subjectId}
                          </div>
                          <div className="line-clamp-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {t.questionContent}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* PERSONA 3: TEACHER DAILY HABIT COCKPIT ("Nhịp Dạy Hôm Nay") */}
            {activePersona === "teacher" && (() => {
              const quickCommands = [
                {
                  id: "cmd_lp",
                  label: "Soạn Giáo Án CV 5512 (30 giây)",
                  keywords: "giao an 5512 phu luc iv slide",
                  icon: FileText,
                  action: () => {
                    setStudioInitialMode("lesson_5512");
                    setActiveTab("studio");
                  },
                },
                {
                  id: "cmd_exam",
                  label: "Đóng gói Đề 12–4–6 / CBT (TT 89)",
                  keywords: "de thi ma tran 12 4 6 cbt tt89 kho de",
                  icon: Wand2,
                  action: () => {
                    setStudioInitialMode("exam_bank");
                    setActiveTab("studio");
                  },
                },
                {
                  id: "cmd_grade",
                  label: `Chấm liên hoàn (${pendingSubmissions.length} bài chờ)`,
                  keywords: "cham bai lien hoan diem bai nop",
                  icon: ClipboardCheck,
                  action: () => {
                    setClassroomInitialSubTab("submissions");
                    setClassroomSubTabNonce((n) => n + 1);
                    setActiveTab("classrooms");
                  },
                },
                {
                  id: "cmd_report",
                  label: "Báo cáo BGH / Tổ CM & Học bạ số TT 70",
                  keywords: "bao cao bgh to chuyen mon hoc ba so tt70 iep tt89",
                  icon: FileSpreadsheet,
                  action: () => {
                    setClassroomInitialSubTab("gradebook_reports");
                    setClassroomSubTabNonce((n) => n + 1);
                    setActiveTab("classrooms");
                  },
                },
                {
                  id: "cmd_std_lib",
                  label: "Kho Chuẩn v2 & Nạp Đề Cũ Đa Định Dạng",
                  keywords: "kho chuan v2 nap de cu import json csv word d1 chuan hoa",
                  icon: Layers,
                  action: () => {
                    setStudioInitialMode("standard_library");
                    setActiveTab("studio");
                  },
                },
                {
                  id: "cmd_live",
                  label: "Mở lớp Google Meet / Zoom Live",
                  keywords: "meet zoom live truc tuyen lich day",
                  icon: Video,
                  action: () => {
                    setClassroomInitialSubTab("live_workspace");
                    setClassroomSubTabNonce((n) => n + 1);
                    setActiveTab("classrooms");
                  },
                },
              ];
              const qKw = teacherQuickQuery.trim().toLowerCase();
              const filteredCmds = qKw
                ? quickCommands.filter(
                    (c) =>
                      c.label.toLowerCase().includes(qKw) ||
                      c.keywords.toLowerCase().includes(qKw),
                  )
                : quickCommands;

              return (
                <section className="rounded-3xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 p-6 md:p-7 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-700 dark:text-indigo-400">
                        Nhịp Dạy Hôm Nay · Bảng Điều Khiển Zero-Paperwork
                      </div>
                      <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-slate-100 leading-tight text-balance">
                        Chào thầy/cô {displayName}
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Tự động hóa trọn quy trình: Kho Chuẩn v2 → Giáo án 5512 → Đề 12–4–6 / CBT → Chấm liên hoàn.
                      </p>
                    </div>

                    {/* Quick Command Bar */}
                    <div className="w-full md:w-80 space-y-1.5">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <input
                          ref={teacherQuickSearchRef}
                          value={teacherQuickQuery}
                          onChange={(e) => setTeacherQuickQuery(e.target.value)}
                          placeholder="Tìm nhanh (Ctrl+K): 5512, nạp đề cũ, CBT..."
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-2 text-xs font-semibold focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      {teacherQuickQuery.trim() && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 shadow-md space-y-1">
                          {filteredCmds.length === 0 ? (
                            <div className="px-2.5 py-1.5 text-[11px] text-slate-500">
                              Không khớp lệnh nào.
                            </div>
                          ) : (
                            filteredCmds.map((cmd) => {
                              const CmdIcon = cmd.icon;
                              return (
                                <button
                                  key={cmd.id}
                                  type="button"
                                  onClick={() => {
                                    cmd.action();
                                    setTeacherQuickQuery("");
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-700 cursor-pointer"
                                >
                                  <CmdIcon className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                                  <span>{cmd.label}</span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3 Daily Priorities */}
                  <div className="grid gap-3.5 md:grid-cols-3">
                    {/* Priority 1: Live Class & Schedule */}
                    <div className="rounded-2xl border border-cyan-200 dark:border-cyan-800 bg-cyan-50/40 dark:bg-cyan-950/30 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-extrabold text-cyan-900 dark:text-cyan-200">
                          <span className="inline-flex items-center gap-1.5">
                            <Video className="h-4 w-4 text-cyan-700" />
                            <span>1. Lớp Live &amp; Lịch Dạy</span>
                          </span>
                          <span className="font-mono tabular-nums">
                            {teacherClassrooms.length} lớp
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          Mở phòng Google Meet / Zoom điểm danh &amp; đồng bộ Sổ liên lạc K-12.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setClassroomInitialSubTab("live_workspace");
                            setClassroomSubTabNonce((n) => n + 1);
                            setActiveTab("classrooms");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-cyan-800 cursor-pointer"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Mở Lớp Live</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("vnedu_parent")}
                          className="inline-flex items-center gap-1 rounded-xl border border-cyan-300 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-cyan-900 dark:text-cyan-200 cursor-pointer"
                        >
                          <span>Sổ Liên Lạc</span>
                        </button>
                      </div>
                    </div>

                    {/* Priority 2: Batch Grading & TT70/TT89 Gradebook */}
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/30 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-extrabold text-amber-900 dark:text-amber-200">
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardCheck className="h-4 w-4 text-amber-700" />
                            <span>2. Chấm Bài &amp; Học Bạ Số</span>
                          </span>
                          <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300">
                            {pendingSubmissions.length} bài chờ
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          Chấm liên hoàn Hybrid AI và xuất Sổ điểm chuẩn TT 22 / 27 / 70 / 89.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setClassroomInitialSubTab("submissions");
                            setClassroomSubTabNonce((n) => n + 1);
                            setActiveTab("classrooms");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          <span>Chấm liên hoàn ({pendingSubmissions.length})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setClassroomInitialSubTab("gradebook_reports");
                            setClassroomSubTabNonce((n) => n + 1);
                            setActiveTab("classrooms");
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-amber-950 dark:text-amber-200 cursor-pointer"
                        >
                          <span>Sổ Điểm Số</span>
                        </button>
                      </div>
                    </div>

                    {/* Priority 3: Weekly Paperwork Automation */}
                    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
                          <span className="inline-flex items-center gap-1.5">
                            <Sparkles className="h-4 w-4 text-indigo-700" />
                            <span>3. Tác Nghiệp Trong Tuần</span>
                          </span>
                          <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                            {approvedBankCount} câu chuẩn
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          Tạo giáo án CV 5512, đóng gói đề CBT &amp; lập báo cáo BGH gửi Zalo.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setStudioInitialMode("lesson_5512");
                            setActiveTab("studio");
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-2 text-[11px] font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Giáo Án 5512 (30s)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStudioInitialMode("exam_bank");
                            setActiveTab("studio");
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-white dark:bg-slate-800 px-3 py-2 text-[11px] font-bold text-indigo-900 dark:text-indigo-200 cursor-pointer"
                        >
                          <span>Đề 12–4–6 / CBT</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStudioInitialMode("standard_library");
                            setActiveTab("studio");
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-[11px] font-bold text-emerald-900 dark:text-emerald-200 cursor-pointer"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span>Kho Chuẩn v2 &amp; Nạp Đề Cũ</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              );
            })()}

            {/* Shared 4-Pillar Ecosystem Quick Access */}
            <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setActiveTab("vnedu_parent")}
                className="rounded-2xl border border-cyan-200 dark:border-cyan-800 bg-white dark:bg-slate-900 p-5 text-left hover:border-cyan-500 transition space-y-2 cursor-pointer"
              >
                <BookOpen className="h-5 w-5 text-cyan-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Sổ Liên Lạc K-12 &amp; Lớp Live
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Bảng điểm TT27/TT22, Mầm non, Google Meet / Zoom Live, Zero-OTP QR và VietQR.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("studio")}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-left hover:border-indigo-400 transition space-y-2 cursor-pointer"
              >
                <Wand2 className="h-5 w-5 text-indigo-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Biên Soạn Đề &amp; Kho Đáp Án Chuẩn
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Biến đổi tham số, phối trộn liên chủ đề, xem trước đề 3 phần chuẩn BGD và phê
                  duyệt đáp án chuẩn cho AI chấm bài.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("classrooms")}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-left hover:border-blue-400 transition space-y-2 cursor-pointer"
              >
                <CheckCircle2 className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Lớp Học 2 Chiều &amp; Báo Cáo Phụ Huynh
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Tổ chức lớp theo Năm học / Học kỳ, chấm bài liên hoàn và gửi báo cáo kèm phản
                  hồi 1 chạm từ Phụ huynh.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("vault_help")}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-left hover:border-emerald-400 transition space-y-2 cursor-pointer"
              >
                <HeartHandshake className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Thư Viện Ôn Tập &amp; Kèm Cặp Đồng Đẳng
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Tự lưu câu hỏi ôn theo chu kỳ giãn cách 1·3·7·14·30 ngày và nhận gợi ý từng bước
                  từ bạn giỏi, TNV hoặc thầy cô.
                </p>
              </button>
            </section>
          </div>
        )}

        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl p-4 pt-6 space-y-4">
              <div className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
              <div className="grid gap-4 md:grid-cols-3">
                <div className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                <div className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                <div className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
              </div>
            </div>
          }
        >
          {activeTab === "eureka_lms" && (
            <div className="pt-3">
              <EurekaTeacherClassroomLMS
                currentUser={{
                  uid: activeUid,
                  displayName,
                  email: firebaseUser?.email,
                  role: activePersona === "teacher" ? "teacher" : "student",
                }}
                onSyncExamToGlobalArena={(exam) => {
                  showToast(`Đã đồng bộ đề "${exam.title}" sang Thư Viện Toán Khai Sáng!`);
                }}
                onOpenStandardLibrary={() => setActiveTab("studio")}
              />
            </div>
          )}

          {activeTab === "arena" && (
            <div className="pt-3">
              <ToanKhaiSangArenaModule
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
                onOpenTeacherStudio={() => setActiveTab("studio")}
                onOpenClassrooms={() => setActiveTab("classrooms")}
                onExamStateChange={setInArenaExam}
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
              onOpenHandbook={() => setShowHandbookModal(true)}
              onPracticeQuestions={(title, questions) => {
                setExternalCustomExam({ title, questions, nonce: Date.now() });
                setActiveTab("arena");
              }}
              initialStudioMode={studioInitialMode}
              remixedLessonPlan={remixedLessonPlan}
              remixedExamSeed={remixedExamSeed}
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
              onOpenHandbook={() => setShowHandbookModal(true)}
              initialSubTab={classroomInitialSubTab}
              subTabNonce={classroomSubTabNonce}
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

          {activeTab === "admin" && (
            <AdminGovernancePanel
              uid={firebaseUser?.uid || null}
              displayName={displayName}
              email={firebaseUser?.email || null}
              isAdmin={isAdmin}
              seedQuestions={seedLibrary.questions}
              helpTickets={helpTickets}
              onRequireSignIn={handleGoogleSignIn}
            />
          )}

          {activeTab === "vnedu_parent" && (
            <VnEduParentConnectPortal
              tenantId="tks-national"
              currentUser={
                firebaseUser
                  ? {
                      uid: firebaseUser.uid,
                      displayName,
                      email: firebaseUser.email,
                    }
                  : null
              }
              onOpenPracticeExamForChild={({ child, weakSkill }) => {
                const keyword = (weakSkill || "").toLowerCase().trim();
                const matched = allQuestionPool.filter((q) => {
                  const hay = `${q.topic || ""} ${q.chapter || ""} ${q.questionCategory || ""} ${q.content || ""}`.toLowerCase();
                  return keyword ? hay.includes(keyword.slice(0, 8)) : true;
                });
                const selected = (matched.length >= 3 ? matched : allQuestionPool).slice(0, 5);
                if (selected.length > 0) {
                  setExternalCustomExam({
                    title: `Luyện bù cho ${child.fullName}: ${weakSkill || "Trọng tâm"}`,
                    questions: selected,
                    nonce: Date.now(),
                  });
                }
                setActiveTab("arena");
              }}
            />
          )}
        </Suspense>
          </>
        )}
      </main>

      {/* Mobile Sticky Bottom Thumb Bar (Hidden inside active Zen CBT Exam Room & Print) */}
      {!inArenaExam && (
        <nav
          aria-label="Điều hướng di động"
          className="print:hidden md:hidden fixed bottom-0 inset-x-0 z-40 grid h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs"
          style={{ gridTemplateColumns: `repeat(${Math.min(5, navItems.length)}, minmax(0, 1fr))` }}
        >
          {navItems.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-extrabold transition cursor-pointer ${
                  isActive
                    ? "text-blue-700 dark:text-blue-400"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span className="truncate max-w-full">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      )}
      {/* Detailed Teacher & Student/Parent Handbook Modal */}
      <TeacherStudentHandbookModal
        open={showHandbookModal}
        initialRole={activePersona === "teacher" ? "teacher" : "student"}
        onClose={() => setShowHandbookModal(false)}
        onJumpToTab={(tab) => setActiveTab(tab)}
      />

      {/* Shared Colleague Resource Viewer (?share=<slug>) with 1-Click Remix */}
      <SharedResourceViewerModal
        resource={sharedResource}
        loading={sharedLoading}
        onClose={clearShareSlugParam}
        onRemixToStudio={handleRemixSharedResource}
      />

      {/* Edge Admin Token Login + D1/KV/R2 CRUD Modal */}
      <EdgeAdminWarehouseModal
        open={showEdgeAdminModal}
        onClose={() => setShowEdgeAdminModal(false)}
      />
    </div>
  );
}
