import React, { useMemo } from "react";
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Layers,
  Lock,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Wand2,
} from "lucide-react";
import {
  evaluateFeatureAccess,
  STUDENT_FEATURE_CATALOG,
  TEACHER_FEATURE_CATALOG,
  type FeatureEntitlementConfig,
  type FeatureKey,
} from "../core/feature-entitlements";
import type {
  CanonicalQuestionDoc,
  ClassroomDoc,
  ExamSubmissionDoc,
  PersistedUserDatabase,
  PersonaMode,
  PersonalVaultItemDoc,
  UserProfileDoc,
} from "../modules/vinatest/vinatest-types";

export interface PersonalizedProgressDashboardProps {
  uid: string | null;
  displayName: string;
  email: string | null;
  isAdmin: boolean;
  activePersona: PersonaMode;
  userProfile: UserProfileDoc | null;
  featureConfig: FeatureEntitlementConfig;
  userDb: Partial<PersistedUserDatabase> | null;
  submissions: ExamSubmissionDoc[];
  vaultItems: PersonalVaultItemDoc[];
  canonicalQuestions: CanonicalQuestionDoc[];
  teacherClassrooms: ClassroomDoc[];
  onLaunchPractice5: () => void;
  onNavigateTab: (
    tab: "arena" | "studio" | "classrooms" | "vault_help" | "eureka_lms" | "vnedu_parent" | "admin",
  ) => void;
  onOpenRegistration: () => void;
}

const IDENTITY_STATUS_TEXT: Record<string, string> = {
  verified: "Danh tính đã xác minh",
  pending_review: "Đang chờ xác minh danh tính",
  rejected: "Cần bổ sung minh chứng",
  unverified: "Chưa gửi hồ sơ danh tính",
};

export const PersonalizedProgressDashboard: React.FC<PersonalizedProgressDashboardProps> = ({
  uid,
  displayName,
  email,
  isAdmin,
  activePersona,
  userProfile,
  featureConfig,
  userDb,
  submissions,
  vaultItems,
  canonicalQuestions,
  teacherClassrooms,
  onLaunchPractice5,
  onNavigateTab,
  onOpenRegistration,
}) => {
  const isTeacherView = activePersona === "teacher";
  const planTier = isAdmin ? "paid" : userProfile?.planTier === "paid" ? "paid" : "free";
  const accessStatus = isAdmin ? "approved" : userProfile?.accessStatus || "approved";
  const identityStatus = isAdmin ? "verified" : userProfile?.identityStatus || "unverified";

  // Student analytics computed strictly from real records
  const studentStats = useMemo(() => {
    const history = Array.isArray(userDb?.history) ? userDb.history : [];
    const totalAttempts = history.length;

    const teacherScores = history.map((h) => h.teacherScore10 ?? h.score10 ?? 0);
    const aiEntries = history.filter((h) => typeof h.aiScore10 === "number");

    const avgTeacherScore =
      teacherScores.length > 0
        ? Number((teacherScores.reduce((a, b) => a + b, 0) / teacherScores.length).toFixed(2))
        : null;

    const avgAiScore =
      aiEntries.length > 0
        ? Number(
            (
              aiEntries.reduce((a, b) => a + (b.aiScore10 || 0), 0) / aiEntries.length
            ).toFixed(2),
          )
        : null;

    const bestScore =
      teacherScores.length > 0 ? Number(Math.max(...teacherScores).toFixed(1)) : null;

    const totalQuestionsAnswered = history.reduce((acc, h) => acc + (h.totalQuestions || 0), 0);
    const totalCorrect = history.reduce((acc, h) => acc + (h.correctCount || 0), 0);
    const accuracyPct =
      totalQuestionsAnswered > 0
        ? Math.round((totalCorrect / totalQuestionsAnswered) * 100)
        : null;

    const recentAttempts = [...history].slice(-6).reverse();

    const now = Date.now();
    const masteredVault = vaultItems.filter((v) => v.mastered).length;
    const dueVault = vaultItems.filter((v) => !v.mastered && (v.nextReviewAt ?? 0) <= now).length;

    // Topic strength / weakness breakdown from real classroom submissions & local history titles
    const topicBuckets = new Map<string, { sum: number; count: number }>();
    for (const h of history) {
      const label = (h.title || "Chuyên đề tổng hợp").split("(")[0].trim().slice(0, 48);
      const cur = topicBuckets.get(label) || { sum: 0, count: 0 };
      cur.sum += h.teacherScore10 ?? h.score10 ?? 0;
      cur.count += 1;
      topicBuckets.set(label, cur);
    }
    const topicPerformance = Array.from(topicBuckets.entries())
      .map(([topic, data]) => ({
        topic,
        avg: Number((data.sum / data.count).toFixed(2)),
        count: data.count,
      }))
      .sort((a, b) => b.avg - a.avg);

    return {
      totalAttempts,
      avgTeacherScore,
      avgAiScore,
      aiGradedCount: aiEntries.length,
      bestScore,
      totalQuestionsAnswered,
      accuracyPct,
      recentAttempts,
      masteredVault,
      dueVault,
      totalVault: vaultItems.length,
      topicPerformance,
    };
  }, [userDb, vaultItems]);

  // Teacher analytics computed strictly from real records
  const teacherStats = useMemo(() => {
    const myQuestions = uid
      ? canonicalQuestions.filter((q) => q.authorId === uid)
      : [];
    const approvedCount = myQuestions.filter((q) => q.approvalStatus === "approved").length;
    const draftCount = myQuestions.filter((q) => q.approvalStatus !== "approved").length;

    const mcqCount = myQuestions.filter((q) => (q.format || "mcq") === "mcq").length;
    const tfCount = myQuestions.filter((q) => q.format === "true_false").length;
    const saCount = myQuestions.filter((q) => q.format === "short_answer").length;

    const bloomCounts = {
      nhan_biet: myQuestions.filter((q) => q.difficulty === "nhan_biet").length,
      thong_hieu: myQuestions.filter((q) => q.difficulty === "thong_hieu").length,
      van_dung: myQuestions.filter((q) => q.difficulty === "van_dung").length,
      van_dung_cao: myQuestions.filter((q) => q.difficulty === "van_dung_cao").length,
    };

    const totalStudents = teacherClassrooms.reduce((acc, c) => acc + (c.memberCount || 0), 0);
    const pendingSubmissions = submissions.filter((s) => s.teacherReviewStatus !== "graded").length;
    const gradedSubmissions = submissions.filter((s) => s.teacherReviewStatus === "graded").length;
    const avgClassScore =
      submissions.length > 0
        ? Number(
            (
              submissions.reduce((acc, s) => acc + (s.finalScore10 || 0), 0) / submissions.length
            ).toFixed(2),
          )
        : null;

    return {
      totalAuthored: myQuestions.length,
      approvedCount,
      draftCount,
      mcqCount,
      tfCount,
      saCount,
      bloomCounts,
      classroomCount: teacherClassrooms.length,
      totalStudents,
      totalSubmissions: submissions.length,
      pendingSubmissions,
      gradedSubmissions,
      avgClassScore,
    };
  }, [uid, canonicalQuestions, teacherClassrooms, submissions]);

  const featureCatalog = isTeacherView ? TEACHER_FEATURE_CATALOG : STUDENT_FEATURE_CATALOG;

  const featureEvaluations = useMemo(() => {
    return featureCatalog.map((entry) => ({
      entry,
      access: evaluateFeatureAccess({
        featureKey: entry.key,
        profile: userProfile,
        isAdmin,
        config: featureConfig,
      }),
    }));
  }, [featureCatalog, userProfile, isAdmin, featureConfig]);

  const unlockedCount = featureEvaluations.filter((item) => item.access.allowed).length;

  const resolveFeatureTargetTab = (
    key: FeatureKey,
  ): "arena" | "studio" | "classrooms" | "vault_help" | "eureka_lms" | "vnedu_parent" => {
    if (key === "teacher_classroom_basic") return "eureka_lms";
    if (
      key === "teacher_ai_grading" ||
      key === "teacher_ai_admin_report" ||
      key === "teacher_workspace_sync" ||
      key === "student_classroom_join"
    ) {
      return "classrooms";
    }
    if (key.startsWith("teacher_")) return "studio";
    if (key === "student_spaced_vault" || key === "student_peer_help") return "vault_help";
    return "arena";
  };

  return (
    <section className="space-y-5">
      {/* Identity, Verification & Plan Tier Summary Strip */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-blue-700 dark:text-blue-400">
              <UserCheck className="h-4 w-4" />
              <span>Không gian cá nhân hóa · {isTeacherView ? "Giáo viên" : "Học sinh"}</span>
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Hồ sơ &amp; Tiến trình của {displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              {email && <span className="font-mono">{email}</span>}
              {userProfile?.schoolName && <span>· {userProfile.schoolName}</span>}
              {userProfile?.gradeOrSubject && <span>· {userProfile.gradeOrSubject}</span>}
              <span
                className={
                  identityStatus === "verified"
                    ? "font-bold text-emerald-700 dark:text-emerald-400"
                    : "font-bold text-amber-700 dark:text-amber-400"
                }
              >
                · {IDENTITY_STATUS_TEXT[identityStatus] || "Chưa xác minh"}
              </span>
              <span
                className={
                  planTier === "paid"
                    ? "font-extrabold text-indigo-700 dark:text-indigo-300"
                    : "font-bold text-slate-700 dark:text-slate-200"
                }
              >
                · Gói {planTier === "paid" ? "Đóng phí (Pro)" : "Miễn phí"}
              </span>
              {accessStatus === "approved" && (
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  · Đã cấp quyền truy cập
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(!uid || !userProfile?.registrationCompleted) && (
              <button
                type="button"
                onClick={onOpenRegistration}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {uid ? "Hoàn tất hồ sơ xác thực danh tính" : "Đăng ký thành viên qua Gmail"}
                </span>
              </button>
            )}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 font-mono tabular-nums">
              Mở khóa {unlockedCount}/{featureEvaluations.length} tính năng
            </div>
          </div>
        </div>

        {/* Personalized Progress Metrics (Teacher vs Student) */}
        {isTeacherView ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Câu hỏi đã biên soạn</span>
                <Wand2 className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {teacherStats.totalAuthored}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {teacherStats.approvedCount} đã duyệt · {teacherStats.draftCount} bản nháp
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Lớp học &amp; Sĩ số</span>
                <Users className="h-4 w-4 text-blue-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {teacherStats.classroomCount} lớp
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {teacherStats.totalStudents} học sinh đang theo học
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Tiến độ Chấm bài</span>
                <ClipboardCheck className="h-4 w-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {teacherStats.gradedSubmissions}/{teacherStats.totalSubmissions}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {teacherStats.pendingSubmissions} bài đang chờ duyệt điểm
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Điểm TB lớp phụ trách</span>
                <BarChart3 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {teacherStats.avgClassScore !== null ? `${teacherStats.avgClassScore}/10` : "—"}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Tính từ bài nộp thực tế của học sinh
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Số đề đã hoàn thành</span>
                <Trophy className="h-4 w-4 text-blue-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {studentStats.totalAttempts} bài
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {studentStats.totalQuestionsAnswered} câu ·{" "}
                {studentStats.accuracyPct !== null ? `${studentStats.accuracyPct}% chính xác` : "Chưa có dữ liệu"}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>TB Chuẩn Thầy/Cô vs AI</span>
                <TrendingUp className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {studentStats.avgTeacherScore !== null ? `${studentStats.avgTeacherScore}/10` : "—"}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                AI đối chiếu:{" "}
                {studentStats.avgAiScore !== null
                  ? `${studentStats.avgAiScore}/10 (${studentStats.aiGradedCount} bài)`
                  : "Chưa chấm AI"}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Điểm cao nhất</span>
                <Award className="h-4 w-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {studentStats.bestScore !== null ? `${studentStats.bestScore}/10` : "—"}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                Chuỗi tốt nhất: {userProfile?.bestStreakDays || userDb?.streak?.bestStreakDays || 0} ngày
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Thư viện Ôn tập</span>
                <Repeat className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {studentStats.masteredVault}/{studentStats.totalVault}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {studentStats.dueVault} câu đến hạn ôn giãn cách
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Detailed Progress Trends / Content Distribution */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-6 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          {isTeacherView ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    Thống kê Kho Câu Hỏi Cá Nhân
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Phân bổ theo định dạng đề 2025–2026 và 4 mức độ Bloom.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab("studio")}
                  className="text-xs font-extrabold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Mở Xưởng Đề →
                </button>
              </div>

              {teacherStats.totalAuthored === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Thầy/Cô chưa biên soạn câu hỏi nào trong Kho cá nhân. Hãy tạo câu hỏi đầu tiên hoặc
                    biến đổi từ Kho 2.067 đề.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab("studio")}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Bắt đầu biên soạn</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                      <div className="text-slate-500 dark:text-slate-400">Phần I (MCQ)</div>
                      <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {teacherStats.mcqCount}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                      <div className="text-slate-500 dark:text-slate-400">Phần II (Đúng/Sai)</div>
                      <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {teacherStats.tfCount}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                      <div className="text-slate-500 dark:text-slate-400">Phần III (Trả lời ngắn)</div>
                      <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {teacherStats.saCount}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {[
                      { label: "Nhận biết", count: teacherStats.bloomCounts.nhan_biet, color: "bg-emerald-600" },
                      { label: "Thông hiểu", count: teacherStats.bloomCounts.thong_hieu, color: "bg-blue-600" },
                      { label: "Vận dụng", count: teacherStats.bloomCounts.van_dung, color: "bg-indigo-600" },
                      { label: "Vận dụng cao", count: teacherStats.bloomCounts.van_dung_cao, color: "bg-amber-600" },
                    ].map((b) => {
                      const pct = Math.round((b.count / Math.max(1, teacherStats.totalAuthored)) * 100);
                      return (
                        <div key={b.label} className="space-y-1">
                          <div className="flex justify-between font-semibold text-slate-700 dark:text-slate-300">
                            <span>{b.label}</span>
                            <span className="font-mono tabular-nums">
                              {b.count} câu ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div className={`h-full rounded-full ${b.color}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    Biểu Đồ Tiến Bộ Điểm Số (Thầy/Cô vs AI)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    6 bài luyện tập gần nhất giúp bạn theo dõi sự tiến bộ qua từng ngày.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab("arena")}
                  className="text-xs font-extrabold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Vào Kho Đề →
                </button>
              </div>

              {studentStats.recentAttempts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Bạn chưa có lượt nộp bài luyện tập nào. Hoàn thành 5 câu đầu tiên để bắt đầu vẽ biểu
                    đồ tiến bộ cá nhân.
                  </p>
                  <button
                    type="button"
                    onClick={onLaunchPractice5}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Luyện 5 câu ngay</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  {studentStats.recentAttempts.map((item) => {
                    const tScore = item.teacherScore10 ?? item.score10 ?? 0;
                    const aScore = typeof item.aiScore10 === "number" ? item.aiScore10 : null;
                    return (
                      <div key={item.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-bold text-slate-800 dark:text-slate-200">
                            {item.title}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            Thầy/Cô: {tScore.toFixed(1)}
                            {aScore !== null ? ` · AI: ${aScore.toFixed(1)}` : ""}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-blue-600"
                              style={{ width: `${Math.min(100, Math.max(4, tScore * 10))}%` }}
                            />
                          </div>
                          {aScore !== null && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${Math.min(100, Math.max(4, aScore * 10))}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {studentStats.topicPerformance.length > 0 && (
                    <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>
                        Chủ đề nổi bật:{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {studentStats.topicPerformance[0].topic} ({studentStats.topicPerformance[0].avg}/10)
                        </strong>
                      </span>
                      {studentStats.topicPerformance.length > 1 && (
                        <span>
                          Cần củng cố:{" "}
                          <strong className="text-amber-700 dark:text-amber-400">
                            {studentStats.topicPerformance[studentStats.topicPerformance.length - 1].topic} (
                            {studentStats.topicPerformance[studentStats.topicPerformance.length - 1].avg}/10)
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Personalized Free vs Paid Feature Entitlement Matrix */}
        <div className="lg:col-span-6 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                <Sparkles className="h-4 w-4 text-blue-600" />
                <span>
                  Quyền Lợi Tính Năng ({isTeacherView ? "Giáo viên" : "Học sinh"} ·{" "}
                  {planTier === "paid" ? "Đóng phí" : "Miễn phí"})
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Cấu hình trực tiếp bởi Quản trị viên hệ thống theo gói Miễn phí / Đóng phí.
              </p>
            </div>
            <span className="font-mono text-xs font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
              {unlockedCount}/{featureEvaluations.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto pr-1">
            {featureEvaluations.map(({ entry, access }) => {
              const targetTab = resolveFeatureTargetTab(entry.key);
              return (
                <div
                  key={entry.key}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                      {access.allowed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      )}
                      <span className="truncate">{entry.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.category} ·{" "}
                      <span
                        className={
                          access.tierRequired === "disabled"
                            ? "text-slate-500 font-semibold"
                            : access.tierRequired === "paid"
                              ? "text-indigo-700 dark:text-indigo-300 font-bold"
                              : "text-emerald-700 dark:text-emerald-400 font-bold"
                        }
                      >
                        {access.tierRequired === "disabled"
                          ? "Admin đang tạm tắt"
                          : access.tierRequired === "paid"
                            ? "Gói Đóng phí (Pro)"
                            : "Gói Miễn phí"}
                      </span>
                    </div>
                  </div>

                  {access.allowed ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(targetTab)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                    >
                      <span>Mở</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  ) : (
                    <span className="shrink-0 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      {access.tierRequired === "disabled" ? "Tạm tắt" : "Cần nâng cấp Pro"}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
