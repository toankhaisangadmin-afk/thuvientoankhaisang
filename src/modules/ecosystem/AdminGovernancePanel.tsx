import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BookCheck,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Code2,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  Users,
} from "lucide-react";
import {
  createQrInviteToken,
  fetchEdgeSnapshot,
  generateSignedEmbedConfig,
  previewOrCommitLibraryImportEdge,
  triggerAdminMirrorMediaR2,
  triggerAdminSeedD1,
} from "../../adapters/cloudflareEdgeClient";
import { LiveWorkspaceClassroomHub } from "../../components/LiveWorkspaceClassroomHub";
import { buildEmbedSnippetHtml } from "../../core/embed-sdk";
import type {
  CloudflareEdgeSnapshot,
  EmbedWidgetConfig,
  QrInviteTokenPayload,
} from "../../core/edu-types";
import { MathRenderer } from "../vinatest/MathRenderer";
import type {
  AdminAuditLogDoc,
  AdminRecordDoc,
  CanonicalQuestionDoc,
  ClassroomDoc,
  ExamSubmissionDoc,
  MultipleChoiceQuestion,
  ParentReportDoc,
  PeerHelpTicketDoc,
  PersonaMode,
  UserProfileDoc,
} from "../vinatest/vinatest-types";
import {
  adminDeleteQuestionFromBank,
  adminSetAdminRole,
  adminTriageHelpTicket,
  adminUpdateQuestionApproval,
  adminUpdateUserGovernance,
  isRootAdminEmail,
  logAdminAction,
  subscribeAdminAuditLogs,
  subscribeAllAdminsForAdmin,
  subscribeAllCanonicalQuestionsForAdmin,
  subscribeAllClassroomsForAdmin,
  subscribeAllParentReportsForAdmin,
  subscribeAllSubmissionsForAdmin,
  subscribeAllUsersForAdmin,
  type AdminActorContext,
} from "../../services/firestoreEcosystem";

export interface AdminGovernancePanelProps {
  uid: string | null;
  displayName: string;
  email: string | null;
  isAdmin: boolean;
  seedQuestions: MultipleChoiceQuestion[];
  helpTickets: PeerHelpTicketDoc[];
  onRequireSignIn: () => void;
}

type AdminWorkspaceTab = "executive" | "rbac" | "triage" | "analytics" | "reports" | "cloudflare";

const SUBJECT_NAMES: Record<string, string> = {
  math: "Toán học",
  physics: "Vật Lý",
  chemistry: "Hóa Học",
  biology: "Sinh Học",
  english: "Tiếng Anh",
};

const PERSONA_LABELS: Record<PersonaMode, string> = {
  student: "Học sinh",
  teacher: "Giáo viên",
  volunteer: "Tình nguyện viên",
};

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "number") return ts;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts) {
    const fn = (ts as { toMillis?: () => number }).toMillis;
    if (typeof fn === "function") return fn.call(ts);
  }
  if (typeof ts === "object" && ts !== null && "seconds" in ts) {
    return Number((ts as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

function formatTimestampVi(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return "Vừa xong";
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? "");
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join(
    "\n",
  );
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AdminGovernancePanel: React.FC<AdminGovernancePanelProps> = ({
  uid,
  displayName,
  email,
  isAdmin,
  seedQuestions,
  helpTickets,
  onRequireSignIn,
}) => {
  const [workspace, setWorkspace] = useState<AdminWorkspaceTab>("executive");
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Live system-wide collections for Admin
  const [allUsers, setAllUsers] = useState<UserProfileDoc[]>([]);
  const [allAdmins, setAllAdmins] = useState<AdminRecordDoc[]>([]);
  const [allClassrooms, setAllClassrooms] = useState<ClassroomDoc[]>([]);
  const [allSubmissions, setAllSubmissions] = useState<ExamSubmissionDoc[]>([]);
  const [allQuestions, setAllQuestions] = useState<CanonicalQuestionDoc[]>([]);
  const [allReports, setAllReports] = useState<ParentReportDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogDoc[]>([]);

  // RBAC filters
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | PersonaMode | "admin">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");

  // Triage filters
  const [triageSubTab, setTriageSubTab] = useState<"tickets" | "questions">("tickets");
  const [ticketStatusFilter, setTicketStatusFilter] = useState<"all" | "open" | "in_progress" | "resolved">("all");
  const [reassignHelperByTicket, setReassignHelperByTicket] = useState<Record<string, string>>({});
  const [questionStatusFilter, setQuestionStatusFilter] = useState<"all" | "draft" | "approved">("all");
  const [questionSearch, setQuestionSearch] = useState("");
  const [confirmDeleteQId, setConfirmDeleteQId] = useState<string | null>(null);

  // Analytics filters
  const [yearFilter, setYearFilter] = useState<string>("all");

  // Printable Executive Report React Modal
  const [showExecPrintModal, setShowExecPrintModal] = useState(false);

  // Cloudflare Edge, Media Mirror, QR Invite & Embed SDK state
  const [edgeSnapshot, setEdgeSnapshot] = useState<CloudflareEdgeSnapshot | null>(null);
  const [edgeBusy, setEdgeBusy] = useState<string | null>(null);
  const [mirroredSampleAssets, setMirroredSampleAssets] = useState<
    Array<{ sourceUrl: string; r2Url: string; objectKey: string }>
  >([]);
  const [qrStudentCode, setQrStudentCode] = useState("");
  const [qrClassHash, setQrClassHash] = useState("");
  const [qrStudentName, setQrStudentName] = useState("");
  const [qrTenantId, setQrTenantId] = useState("tks-national");
  const [generatedQrInvite, setGeneratedQrInvite] = useState<QrInviteTokenPayload | null>(null);
  const [embedTenantId, setEmbedTenantId] = useState("tks-national");
  const [embedModule, setEmbedModule] = useState<EmbedWidgetConfig["module"]>("vnedu_parent");
  const [embedTargetOrigin, setEmbedTargetOrigin] = useState("https://portal.truonghoc.edu.vn");
  const [generatedEmbed, setGeneratedEmbed] = useState<EmbedWidgetConfig | null>(null);

  const actor: AdminActorContext | null = useMemo(() => {
    if (!uid || !isAdmin) return null;
    return {
      uid,
      displayName: displayName || "Quản trị viên",
      email: email || "",
    };
  }, [uid, isAdmin, displayName, email]);

  useEffect(() => {
    if (!uid || !isAdmin) return;
    const unsubs = [
      subscribeAllUsersForAdmin(setAllUsers),
      subscribeAllAdminsForAdmin(setAllAdmins),
      subscribeAllClassroomsForAdmin(setAllClassrooms),
      subscribeAllSubmissionsForAdmin(setAllSubmissions),
      subscribeAllCanonicalQuestionsForAdmin(setAllQuestions),
      subscribeAllParentReportsForAdmin(setAllReports),
      subscribeAdminAuditLogs(setAuditLogs),
    ];
    fetchEdgeSnapshot().then(setEdgeSnapshot).catch(() => {});
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [uid, isAdmin]);

  const adminUidSet = useMemo(() => new Set(allAdmins.map((a) => a.uid)), [allAdmins]);
  const adminEmailByUid = useMemo(() => {
    const map = new Map<string, string>();
    allAdmins.forEach((a) => map.set(a.uid, a.email));
    return map;
  }, [allAdmins]);

  // Helper mentors pool for ticket reassignment
  const mentorCandidates = useMemo(() => {
    return allUsers
      .filter(
        (u) =>
          (u.accountStatus || "active") === "active" &&
          (u.personaMode === "teacher" || u.personaMode === "volunteer" || (u.mentorXp || 0) > 0),
      )
      .sort((a, b) => (b.mentorXp || 0) - (a.mentorXp || 0));
  }, [allUsers]);

  // Executive KPIs
  const metrics = useMemo(() => {
    const totalUsers = allUsers.length;
    const studentCount = allUsers.filter((u) => u.personaMode === "student").length;
    const teacherCount = allUsers.filter((u) => u.personaMode === "teacher").length;
    const volunteerCount = allUsers.filter((u) => u.personaMode === "volunteer").length;
    const suspendedCount = allUsers.filter((u) => u.accountStatus === "suspended").length;

    const streakActive = allUsers.filter((u) => u.todayStreakStatus === "STREAK").length;
    const streakFreeze = allUsers.filter((u) => u.todayStreakStatus === "FREEZE").length;
    const streakIdle = Math.max(0, totalUsers - streakActive - streakFreeze);

    const cloudApproved = allQuestions.filter((q) => q.approvalStatus === "approved").length;
    const cloudDraft = allQuestions.filter((q) => q.approvalStatus === "draft").length;
    const totalBankQuestions = seedQuestions.length + allQuestions.length;

    const totalSubs = allSubmissions.length;
    const gradedSubs = allSubmissions.filter((s) => s.teacherReviewStatus === "graded").length;
    const requestedSubs = allSubmissions.filter((s) => s.teacherReviewStatus === "requested").length;
    const aiGradedSubs = allSubmissions.filter((s) => s.aiGradingStatus === "completed").length;
    const avgPlatformScore =
      totalSubs > 0
        ? Number(
            (allSubmissions.reduce((acc, s) => acc + (s.finalScore10 || 0), 0) / totalSubs).toFixed(2),
          )
        : 0;

    const openTickets = helpTickets.filter((t) => t.status === "open").length;
    const inProgressTickets = helpTickets.filter((t) => t.status === "in_progress").length;
    const resolvedTickets = helpTickets.filter((t) => t.status === "resolved").length;
    const ticketResolutionRate =
      helpTickets.length > 0 ? Math.round((resolvedTickets / helpTickets.length) * 100) : 100;

    const ratedTickets = helpTickets.filter((t) => (t.helpfulRating || 0) > 0);
    const avgHelperRating =
      ratedTickets.length > 0
        ? Number(
            (
              ratedTickets.reduce((acc, t) => acc + (t.helpfulRating || 0), 0) /
              ratedTickets.length
            ).toFixed(1),
          )
        : 5.0;

    return {
      totalUsers,
      studentCount,
      teacherCount,
      volunteerCount,
      suspendedCount,
      streakActive,
      streakFreeze,
      streakIdle,
      cloudApproved,
      cloudDraft,
      totalBankQuestions,
      totalSubs,
      gradedSubs,
      requestedSubs,
      aiGradedSubs,
      avgPlatformScore,
      openTickets,
      inProgressTickets,
      resolvedTickets,
      ticketResolutionRate,
      avgHelperRating,
    };
  }, [allUsers, allQuestions, seedQuestions.length, allSubmissions, helpTickets]);

  // At-risk students diagnostics (no active streak or low average score < 6.0)
  const atRiskLearners = useMemo(() => {
    const scoreByStudent = new Map<string, { sum: number; count: number }>();
    for (const s of allSubmissions) {
      const prev = scoreByStudent.get(s.studentId) || { sum: 0, count: 0 };
      prev.sum += s.finalScore10 || 0;
      prev.count += 1;
      scoreByStudent.set(s.studentId, prev);
    }

    return allUsers
      .filter((u) => u.personaMode === "student")
      .map((u) => {
        const sc = scoreByStudent.get(u.uid);
        const avg = sc && sc.count > 0 ? Number((sc.sum / sc.count).toFixed(2)) : null;
        const streakBroken = u.todayStreakStatus === "NOT_STREAK" && (u.streakDays || 0) <= 1;
        const lowScore = avg !== null && avg < 6.0;
        const riskReasons: string[] = [];
        if (lowScore) riskReasons.push(`Điểm TB ${avg}/10 (< 6.0)`);
        if (streakBroken) riskReasons.push("Nhịp học gián đoạn");
        return {
          user: u,
          avgScore: avg,
          submissionCount: sc?.count || 0,
          riskReasons,
        };
      })
      .filter((item) => item.riskReasons.length > 0)
      .slice(0, 12);
  }, [allUsers, allSubmissions]);

  // Question Bank Coverage Matrix (Subject × Format × Bloom)
  const coverageMatrix = useMemo(() => {
    const combined: MultipleChoiceQuestion[] = [...allQuestions, ...seedQuestions];
    const bySubject = new Map<
      string,
      {
        subjectId: string;
        total: number;
        mcq: number;
        tf: number;
        sa: number;
        nb: number;
        th: number;
        vd: number;
        vdc: number;
      }
    >();

    for (const q of combined) {
      const sid = q.subjectId || "math";
      const cur = bySubject.get(sid) || {
        subjectId: sid,
        total: 0,
        mcq: 0,
        tf: 0,
        sa: 0,
        nb: 0,
        th: 0,
        vd: 0,
        vdc: 0,
      };
      cur.total += 1;
      const fmt = q.format || "mcq";
      if (fmt === "true_false") cur.tf += 1;
      else if (fmt === "short_answer") cur.sa += 1;
      else cur.mcq += 1;

      if (q.difficulty === "nhan_biet") cur.nb += 1;
      else if (q.difficulty === "van_dung") cur.vd += 1;
      else if (q.difficulty === "van_dung_cao") cur.vdc += 1;
      else cur.th += 1;

      bySubject.set(sid, cur);
    }

    return Array.from(bySubject.values()).sort((a, b) => b.total - a.total);
  }, [allQuestions, seedQuestions]);

  // Classroom operational metrics
  const classroomRows = useMemo(() => {
    return allClassrooms
      .filter((c) => yearFilter === "all" || c.academicYear === yearFilter)
      .map((c) => {
        const subs = allSubmissions.filter((s) => s.classroomId === c.id);
        const graded = subs.filter((s) => s.teacherReviewStatus === "graded").length;
        const pending = subs.filter((s) => s.teacherReviewStatus === "requested").length;
        const reports = allReports.filter((r) => r.classroomId === c.id).length;
        const avg =
          subs.length > 0
            ? Number((subs.reduce((a, b) => a + (b.finalScore10 || 0), 0) / subs.length).toFixed(2))
            : null;
        return {
          classroom: c,
          submissionsCount: subs.length,
          gradedCount: graded,
          pendingCount: pending,
          reportsCount: reports,
          avgScore: avg,
        };
      });
  }, [allClassrooms, allSubmissions, allReports, yearFilter]);

  const academicYears = useMemo(() => {
    const s = new Set<string>();
    allClassrooms.forEach((c) => {
      if (c.academicYear) s.add(c.academicYear);
    });
    return Array.from(s).sort().reverse();
  }, [allClassrooms]);

  // Filtered users for RBAC table
  const filteredUsers = useMemo(() => {
    const kw = userSearch.trim().toLowerCase();
    return allUsers.filter((u) => {
      const isUserAdmin =
        adminUidSet.has(u.uid) || (u.uid === uid && isRootAdminEmail(email));
      if (roleFilter === "admin" && !isUserAdmin) return false;
      if (roleFilter !== "all" && roleFilter !== "admin" && u.personaMode !== roleFilter) return false;
      const st = u.accountStatus || "active";
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (kw) {
        const hay = `${u.displayName} ${u.uid} ${adminEmailByUid.get(u.uid) || ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [allUsers, adminUidSet, adminEmailByUid, uid, email, userSearch, roleFilter, statusFilter]);

  // Filtered tickets
  const filteredTickets = useMemo(() => {
    return helpTickets
      .filter((t) => ticketStatusFilter === "all" || t.status === ticketStatusFilter)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  }, [helpTickets, ticketStatusFilter]);

  // Filtered cloud questions
  const filteredQuestions = useMemo(() => {
    const kw = questionSearch.trim().toLowerCase();
    return allQuestions
      .filter((q) => questionStatusFilter === "all" || q.approvalStatus === questionStatusFilter)
      .filter((q) => {
        if (!kw) return true;
        return `${q.content} ${q.topic || ""} ${q.questionCategory || ""} ${q.authorName}`
          .toLowerCase()
          .includes(kw);
      })
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  }, [allQuestions, questionStatusFilter, questionSearch]);

  // Sorted audit logs
  const sortedAuditLogs = useMemo(
    () => [...auditLogs].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
    [auditLogs],
  );

  // =========================================================================
  // ADMIN MUTATION HANDLERS
  // =========================================================================
  const handleRoleChange = async (user: UserProfileDoc, nextRole: PersonaMode) => {
    if (!actor || user.personaMode === nextRole) return;
    setBusyId(user.uid);
    setNotice(null);
    try {
      await adminUpdateUserGovernance({
        targetUid: user.uid,
        targetName: user.displayName,
        personaMode: nextRole,
        actor,
      });
      setNotice({
        type: "ok",
        text: `Đã chuyển vai trò "${user.displayName}" sang ${PERSONA_LABELS[nextRole]}.`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi phân quyền." });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAccountStatus = async (user: UserProfileDoc) => {
    if (!actor) return;
    const isSelf = user.uid === uid;
    if (isSelf) {
      setNotice({ type: "err", text: "Không thể tự tạm khóa tài khoản đang đăng nhập." });
      return;
    }
    const nextStatus = (user.accountStatus || "active") === "active" ? "suspended" : "active";
    setBusyId(user.uid);
    setNotice(null);
    try {
      await adminUpdateUserGovernance({
        targetUid: user.uid,
        targetName: user.displayName,
        accountStatus: nextStatus,
        actor,
      });
      setNotice({
        type: "ok",
        text:
          nextStatus === "suspended"
            ? `Đã tạm khóa quyền thao tác của "${user.displayName}".`
            : `Đã kích hoạt lại tài khoản "${user.displayName}".`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể cập nhật trạng thái." });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAdminGrant = async (user: UserProfileDoc, currentlyAdmin: boolean) => {
    if (!actor) return;
    const targetEmail =
      adminEmailByUid.get(user.uid) ||
      (user.uid === uid && email ? email : `${user.uid}@toankhaisang.app`);
    setBusyId(`adm-${user.uid}`);
    setNotice(null);
    try {
      await adminSetAdminRole({
        targetUid: user.uid,
        targetDisplayName: user.displayName,
        targetEmail,
        grant: !currentlyAdmin,
        actor,
      });
      setNotice({
        type: "ok",
        text: !currentlyAdmin
          ? `Đã cấp quyền Quản trị viên cho "${user.displayName}".`
          : `Đã thu hồi quyền Quản trị viên của "${user.displayName}".`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể thay đổi quyền Admin." });
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewQuestion = async (q: CanonicalQuestionDoc, nextStatus: "approved" | "draft") => {
    if (!actor) return;
    setBusyId(q.id);
    setNotice(null);
    try {
      await adminUpdateQuestionApproval({
        questionId: q.id,
        approvalStatus: nextStatus,
        actor,
      });
      setNotice({
        type: "ok",
        text:
          nextStatus === "approved"
            ? `Đã phê duyệt câu hỏi #${q.id} vào Kho Chuẩn.`
            : `Đã đưa câu hỏi #${q.id} về trạng thái Bản nháp.`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Lỗi kiểm định câu hỏi." });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteQuestion = async (q: CanonicalQuestionDoc) => {
    if (!actor) return;
    setBusyId(q.id);
    setNotice(null);
    try {
      await adminDeleteQuestionFromBank({ questionId: q.id, actor });
      setConfirmDeleteQId(null);
      setNotice({ type: "ok", text: `Đã xóa câu hỏi #${q.id} khỏi Kho Cloud.` });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể xóa câu hỏi." });
    } finally {
      setBusyId(null);
    }
  };

  const handleTriageTicket = async (
    ticket: PeerHelpTicketDoc,
    nextStatus: "open" | "in_progress" | "resolved",
  ) => {
    if (!actor) return;
    const chosenHelperId = reassignHelperByTicket[ticket.id];
    const chosenHelper = mentorCandidates.find((m) => m.uid === chosenHelperId);

    setBusyId(ticket.id);
    setNotice(null);
    try {
      await adminTriageHelpTicket({
        ticketId: ticket.id,
        status: nextStatus,
        assignedHelperId:
          chosenHelper?.uid ?? (nextStatus === "open" ? "" : ticket.assignedHelperId),
        assignedHelperName:
          chosenHelper?.displayName ?? (nextStatus === "open" ? "" : ticket.assignedHelperName),
        helpfulRating: nextStatus === "resolved" ? ticket.helpfulRating || 5 : undefined,
        actor,
      });
      setNotice({
        type: "ok",
        text: `Đã điều phối phiếu #${ticket.id} sang trạng thái "${nextStatus}".`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Không thể điều phối phiếu." });
    } finally {
      setBusyId(null);
    }
  };

  // =========================================================================
  // EXECUTIVE REPORT EXPORTS (REACT PRINTABLE A4 MODAL + CSV)
  // =========================================================================
  const handlePrintExecutiveReport = async () => {
    setShowExecPrintModal(true);
    if (actor) {
      await logAdminAction({
        actor,
        actionType: "report_export",
        targetType: "system",
        targetId: "executive-pdf",
        summary: `Mở Báo cáo Điều hành PDF tổng hợp (${metrics.totalUsers} users, ${classroomRows.length} lớp)`,
      }).catch(() => {});
    }
  };

  const handleRefreshEdgeSnapshot = async () => {
    setEdgeBusy("snapshot");
    try {
      const snap = await fetchEdgeSnapshot();
      setEdgeSnapshot(snap);
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tải trạng thái Edge.",
      });
    } finally {
      setEdgeBusy(null);
    }
  };

  const handleSeedD1 = async () => {
    setEdgeBusy("seed");
    setNotice({
      type: "ok",
      text: "Đang đọc & chuẩn hóa dữ liệu từ Eureka LMS, Toán Khai Sáng và Danh mục 2.067 đề...",
    });
    try {
      const [azotaMod, vinatestMod, catalogMod] = await Promise.all([
        import("../azota-lms/azota-seed-data.json"),
        import("../vinatest/vinatest-seed-data.json"),
        import("../vinatest/exam-catalog-2067.json"),
      ]);
      const azotaData = (azotaMod.default || azotaMod) as Record<string, unknown>;
      const tksQuestionBankData = (vinatestMod.default || vinatestMod) as Record<string, unknown>;
      const catalogData = (catalogMod.default || catalogMod) as {
        thptExams?: Array<Record<string, unknown>>;
        dgnlExams?: Array<Record<string, unknown>>;
      };

      const urlSet = new Set<string>();
      const collectUrls = (val: unknown) => {
        if (!val) return;
        if (typeof val === "string") {
          const matches = val.match(/https:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp|gif|mp3|wav|ogg|m4a)(?:\?[^\s"'<>)]*)?/gi);
          if (matches) {
            matches.forEach((u) => urlSet.add(u));
          }
          return;
        }
        if (Array.isArray(val)) {
          val.forEach(collectUrls);
          return;
        }
        if (typeof val === "object") {
          Object.values(val as Record<string, unknown>).forEach(collectUrls);
        }
      };
      collectUrls(azotaData.examLibrary);
      collectUrls(tksQuestionBankData.questions);

      let addedExams = 0;
      let addedQuestions = 0;
      let skippedExams = 0;

      // 1. Nạp gói Eureka LMS & Toán Khai Sáng vào D1 + R2
      try {
        const [azRes, vtRes] = await Promise.all([
          previewOrCommitLibraryImportEdge({
            format: "azota_json",
            rawPayload: azotaData,
            defaults: {
              grade: 12,
              subjectId: "math",
              purposeCode: "THPT_QG",
              year: 2026,
              examTitle: "Kho Đề Toán THPT Chuẩn Hóa",
              sourceName: "Kho Đề Toán Khai Sáng (Eureka LMS)",
              visibilityScope: "federated_global",
              authorName: displayName || "Ban Quản trị Toán Khai Sáng",
            },
            mode: "commit",
            archiveToR2: true,
          }),
          previewOrCommitLibraryImportEdge({
            format: "vinatest_json",
            rawPayload: tksQuestionBankData,
            defaults: {
              grade: 12,
              subjectId: "math",
              purposeCode: "THPT_QG",
              year: 2026,
              examTitle: "Ngân Hàng Câu Hỏi Chuẩn Toán Khai Sáng",
              sourceName: "Kho Học Liệu Toán Khai Sáng",
              visibilityScope: "federated_global",
              authorName: displayName || "Ban Quản trị Toán Khai Sáng",
            },
            mode: "commit",
            archiveToR2: true,
          }),
        ]);
        addedExams += (azRes.examsAdded || 0) + (vtRes.examsAdded || 0);
        skippedExams += (azRes.examsSkipped || 0) + (vtRes.examsSkipped || 0);
        addedQuestions += (azRes.questionsAdded || 0) + (vtRes.questionsAdded || 0);
      } catch {
        // Continue with catalog sync if base seed already partially exists
      }

      // 2. Nạp toàn bộ 2.067 đề từ exam-catalog-2067.json theo từng lô 400 đề vào D1 + R2
      const catalogEntries = [
        ...(Array.isArray(catalogData.thptExams) ? catalogData.thptExams : []),
        ...(Array.isArray(catalogData.dgnlExams) ? catalogData.dgnlExams : []),
      ];
      const CHUNK_SIZE = 400;
      const totalChunks = Math.ceil(catalogEntries.length / CHUNK_SIZE);
      for (let i = 0; i < catalogEntries.length; i += CHUNK_SIZE) {
        const batchIdx = Math.floor(i / CHUNK_SIZE) + 1;
        const slice = catalogEntries.slice(i, i + CHUNK_SIZE);
        setNotice({
          type: "ok",
          text: `Đang đồng bộ danh mục 2.067 đề lên Cloudflare D1 & R2 (lô ${batchIdx}/${totalChunks})...`,
        });
        const catRes = await previewOrCommitLibraryImportEdge({
          format: "catalog_2067_json",
          rawPayload: slice,
          defaults: {
            grade: 12,
            subjectId: "math",
            visibilityScope: "federated_global",
            authorName: displayName || "Thư viện Toán Khai Sáng",
            sourceName: `Danh mục đề Toán Khai Sáng (${batchIdx}/${totalChunks})`,
          },
          mode: "commit",
          archiveToR2: true,
        });
        addedExams += catRes.examsAdded || 0;
        skippedExams += catRes.examsSkipped || 0;
      }

      const res = await triggerAdminSeedD1(Array.from(urlSet));
      const snap = await fetchEdgeSnapshot().catch(() => null);
      if (snap) setEdgeSnapshot(snap);
      setNotice({
        type: "ok",
        text: `${res.message} · Đã nạp mới ${addedExams} đề, ${addedQuestions} câu hỏi (bỏ qua ${skippedExams} đề đã tồn tại).`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi đồng bộ dữ liệu thư viện lên đám mây.",
      });
    } finally {
      setEdgeBusy(null);
    }
  };

  const handleMirrorMediaR2 = async () => {
    setEdgeBusy("mirror");
    setNotice(null);
    try {
      let totalMirrored = 0;
      let totalSkipped = 0;
      let totalFailed = 0;
      let remaining = 0;
      const collectedSamples: Array<{ sourceUrl: string; r2Url: string; objectKey: string }> = [];

      for (let round = 0; round < 10; round++) {
        const res = await triggerAdminMirrorMediaR2();
        totalMirrored += res.mirroredCount || 0;
        totalSkipped += res.skippedCount || 0;
        totalFailed += res.failedCount || 0;
        remaining = res.remainingPending ?? 0;
        for (const s of res.sampleAssets || []) {
          if (collectedSamples.length < 8) collectedSamples.push(s);
        }
        setNotice({
          type: "ok",
          text: `Đang đồng bộ Media vào R2 (đợt ${round + 1}): đã lưu ${totalMirrored} tệp, còn ${remaining} URL chờ...`,
        });
        if (remaining <= 0 || (res.mirroredCount === 0 && res.skippedCount === 0)) {
          break;
        }
      }

      setMirroredSampleAssets(collectedSamples);
      const snap = await fetchEdgeSnapshot().catch(() => null);
      if (snap) setEdgeSnapshot(snap);
      setNotice({
        type: "ok",
        text: `Hoàn tất đồng bộ R2: đã lưu ${totalMirrored} tệp mới (bỏ qua ${totalSkipped}, lỗi ${totalFailed}${remaining > 0 ? `, còn ${remaining} URL cần kiểm tra lại` : ""}).`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi đồng bộ tệp đa phương tiện.",
      });
    } finally {
      setEdgeBusy(null);
    }
  };

  const handleCreateQrInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdgeBusy("qr");
    setNotice(null);
    try {
      const invite = await createQrInviteToken({
        tenantId: qrTenantId.trim() || "tks-national",
        studentCode: qrStudentCode.trim().toUpperCase(),
        classCodeHash: qrClassHash.trim().toLowerCase(),
        studentName: qrStudentName.trim(),
      });
      setGeneratedQrInvite(invite);
      setNotice({
        type: "ok",
        text: `Đã phát hành mã mời Zero-OTP cho học sinh ${invite.studentName} (${invite.studentCode}).`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo mã mời QR.",
      });
    } finally {
      setEdgeBusy(null);
    }
  };

  const handleGenerateEmbed = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdgeBusy("embed");
    setNotice(null);
    try {
      const cfg = await generateSignedEmbedConfig({
        tenantId: embedTenantId.trim() || "tks-national",
        module: embedModule,
        targetOrigin: embedTargetOrigin.trim(),
      });
      setGeneratedEmbed(cfg);
      setNotice({ type: "ok", text: "Đã ký token nhúng Embed SDK an toàn (hạn 7 ngày)." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo cấu hình nhúng.",
      });
    } finally {
      setEdgeBusy(null);
    }
  };

  const handleExportUsersCsv = async () => {
    downloadCsvFile(
      `toankhaisang-nhan-su-${new Date().toISOString().slice(0, 10)}.csv`,
      ["UID", "Họ tên", "Vai trò", "Quản trị viên", "Trạng thái", "Sao", "XP", "Mentor XP", "Lượt hỗ trợ", "Streak"],
      allUsers.map((u) => [
        u.uid,
        u.displayName,
        PERSONA_LABELS[u.personaMode] || u.personaMode,
        adminUidSet.has(u.uid) || (u.uid === uid && isRootAdminEmail(email)) ? "Admin" : "Không",
        u.accountStatus || "active",
        u.stars || 0,
        u.xp || 0,
        u.mentorXp || 0,
        u.helpedCount || 0,
        u.streakDays || 0,
      ]),
    );
    if (actor) {
      await logAdminAction({
        actor,
        actionType: "report_export",
        targetType: "system",
        targetId: "users-csv",
        summary: `Xuất CSV danh sách nhân sự & phân quyền (${allUsers.length} hồ sơ)`,
      }).catch(() => {});
    }
  };

  const handleExportClassroomsCsv = async () => {
    downloadCsvFile(
      `toankhaisang-lop-hoc-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Mã lớp", "Tên lớp", "Năm học", "Học kỳ", "Khối", "Giáo viên", "Sĩ số", "Bài nộp", "Đã chấm", "Chờ chấm", "Điểm TB", "Báo cáo PH"],
      classroomRows.map((r) => [
        r.classroom.code,
        r.classroom.name,
        r.classroom.academicYear,
        r.classroom.semester,
        r.classroom.grade,
        r.classroom.teacherName,
        r.classroom.memberCount,
        r.submissionsCount,
        r.gradedCount,
        r.pendingCount,
        r.avgScore ?? "",
        r.reportsCount,
      ]),
    );
    if (actor) {
      await logAdminAction({
        actor,
        actionType: "report_export",
        targetType: "system",
        targetId: "classrooms-csv",
        summary: `Xuất CSV hiệu suất lớp học (${classroomRows.length} lớp)`,
      }).catch(() => {});
    }
  };

  // =========================================================================
  // ACCESS GUARDS
  // =========================================================================
  if (!uid) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-900 dark:bg-blue-700 text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
            Cổng Điều Hành &amp; Quản Trị Hệ Thống Toán Khai Sáng
          </h2>
          <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Vui lòng đăng nhập bằng tài khoản Quản trị viên được ủy quyền để truy cập bảng phân
            quyền, điều phối hỗ trợ, kiểm định kho đề và báo cáo điều hành.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            Đăng nhập tài khoản Quản trị
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <div className="rounded-3xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Không đủ quyền truy cập Phân hệ Quản trị
          </h2>
          <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Tài khoản <strong>{email || displayName}</strong> chưa được cấp quyền Quản trị viên trong
            hệ thống bảo mật Firestore. Hãy liên hệ Quản trị viên Gốc để được phân quyền.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pb-20">
      <div className={showExecPrintModal ? "print:hidden space-y-5" : "space-y-5"}>
        {/* Executive Header & Sub-Navigation */}
        <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-slate-900 dark:bg-blue-700 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                Trung tâm Điều hành Giáo dục · Toán Khai Sáng
              </div>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                Quản Trị Vận Hành, Phân Quyền &amp; Phân Tích Học Thuật
              </h1>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Điều hành viên: <strong className="text-slate-800 dark:text-slate-200">{displayName}</strong> ·{" "}
                <span className="font-mono">{email}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintExecutiveReport}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Printer className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>In Báo cáo A4</span>
            </button>
            <button
              type="button"
              onClick={handleExportUsersCsv}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-600 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Xuất CSV Nhân sự</span>
            </button>
          </div>
        </div>

        {/* Workspace Switcher Tabs */}
        <div className="flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 pt-3">
          {[
            { id: "executive" as AdminWorkspaceTab, label: "Tổng quan Điều hành", icon: Activity },
            {
              id: "rbac" as AdminWorkspaceTab,
              label: `Phân quyền & Nhân sự (${metrics.totalUsers})`,
              icon: UserCheck,
            },
            {
              id: "triage" as AdminWorkspaceTab,
              label: `Điều phối & Kiểm định (${metrics.openTickets + metrics.cloudDraft})`,
              icon: HeartHandshake,
            },
            { id: "analytics" as AdminWorkspaceTab, label: "Phân tích Học thuật", icon: BarChart3 },
            {
              id: "reports" as AdminWorkspaceTab,
              label: `Báo cáo & Nhật ký (${sortedAuditLogs.length})`,
              icon: ClipboardList,
            },
            {
              id: "cloudflare" as AdminWorkspaceTab,
              label: "Dữ liệu & Live",
              icon: Cloud,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = workspace === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setWorkspace(tab.id)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                  active
                    ? "bg-blue-700 text-white"
                    : "border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-bold ${
              notice.type === "ok"
                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200"
                : "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200"
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
              Đóng
            </button>
          </div>
        )}
      </section>

      {/* ===================================================================
          1. WORKSPACE: TỔNG QUAN ĐIỀU HÀNH (EXECUTIVE KPI & RISK HEALTH)
      =================================================================== */}
      {workspace === "executive" && (
        <div className="space-y-5">
          {/* Top 4 Executive KPI Cards */}
          <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Hệ sinh thái Người dùng</span>
                <Users className="h-4 w-4 text-blue-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {metrics.totalUsers.toLocaleString("vi-VN")}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {metrics.studentCount} HS · {metrics.teacherCount} GV · {metrics.volunteerCount} TNV
                {metrics.suspendedCount > 0 ? ` · ${metrics.suspendedCount} khóa` : ""}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Ngân hàng Đáp án Chuẩn</span>
                <BookCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {metrics.totalBankQuestions.toLocaleString("vi-VN")} câu
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                Cloud duyệt: {metrics.cloudApproved} · Chờ duyệt: {metrics.cloudDraft}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>Thông lượng Lớp &amp; Chấm bài</span>
                <GraduationCap className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {allClassrooms.length} lớp · {metrics.avgPlatformScore}/10
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {metrics.totalSubs} bài nộp · {metrics.gradedSubs} chốt · {metrics.requestedSubs} chờ chấm
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>SLA Hỗ trợ Đồng đẳng</span>
                <HeartHandshake className="h-4 w-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {metrics.ticketResolutionRate}% xử lý
              </div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {metrics.openTickets} mở · {metrics.inProgressTickets} đang kèm · ★ {metrics.avgHelperRating}/5
              </div>
            </div>
          </section>

          {/* Operational Diagnostics Grid: Streak Health + Top Mentors */}
          <section className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <span>Cảnh báo Học sinh Cần Quan tâm (At-Risk Diagnostics)</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Phát hiện sớm học sinh có điểm TB dưới 6.0 hoặc chuỗi học tập bị gián đoạn.
                  </p>
                </div>
                <span className="font-mono text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                  {atRiskLearners.length} học sinh
                </span>
              </div>

              {atRiskLearners.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  Hiện chưa ghi nhận học sinh nào nằm trong nhóm cảnh báo rủi ro.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-bold">Học sinh</th>
                        <th className="py-2 px-3 font-bold">Streak</th>
                        <th className="py-2 px-3 font-bold">Bài nộp / TB</th>
                        <th className="py-2 pl-3 font-bold">Dấu hiệu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {atRiskLearners.map(({ user, avgScore, submissionCount, riskReasons }) => (
                        <tr key={user.uid}>
                          <td className="py-2.5 pr-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {user.displayName}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">{user.uid}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {user.streakDays || 0}d · {user.todayStreakStatus || "NOT_STREAK"}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {submissionCount} bài · {avgScore !== null ? `${avgScore}/10` : "—"}
                          </td>
                          <td className="py-2.5 pl-3 text-amber-700 dark:text-amber-300 font-semibold">
                            {riskReasons.join(" · ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              {/* Streak Health Bar */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Sức khỏe Nhịp học Toàn hệ thống (Streak 3 trạng thái)
                </h2>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5">
                    <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      STREAK
                    </div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                      {metrics.streakActive}
                    </div>
                  </div>
                  <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30 p-2.5">
                    <div className="text-[11px] font-bold text-sky-800 dark:text-sky-300">
                      FREEZE
                    </div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-sky-700 dark:text-sky-300">
                      {metrics.streakFreeze}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      NOT_STREAK
                    </div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {metrics.streakIdle}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mentor Impact Leaderboard */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    <Award className="h-4 w-4 text-amber-600" />
                    <span>Bảng Vinh Danh Cố Vấn &amp; Tình Nguyện Viên</span>
                  </h2>
                  <span className="font-mono text-[11px] font-bold text-slate-500">Top Mentor</span>
                </div>
                {mentorCandidates.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có cố vấn nào ghi nhận Mentor XP.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {mentorCandidates.slice(0, 5).map((m, idx) => (
                      <div key={m.uid} className="flex items-center justify-between py-2 text-xs">
                        <div>
                          <span className="font-mono font-bold text-slate-400 mr-2">#{idx + 1}</span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {m.displayName}
                          </span>{" "}
                          <span className="text-[11px] text-slate-500">
                            · {PERSONA_LABELS[m.personaMode]}
                          </span>
                        </div>
                        <div className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                          {m.mentorXp || 0} XP · {m.helpedCount || 0} lượt
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================
          2. WORKSPACE: PHÂN QUYỀN & NHÂN SỰ (RBAC GOVERNANCE)
      =================================================================== */}
      {workspace === "rbac" && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Quản Trị Phân Quyền (RBAC) &amp; Trạng Thái Tài Khoản
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chuyển đổi vai trò Học sinh / Giáo viên / Tình nguyện viên, cấp quyền Quản trị viên
                và khóa/mở khóa tài khoản theo chuẩn bảo mật Firestore.
              </p>
            </div>
            <div className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {filteredUsers.length} / {allUsers.length} tài khoản · {allAdmins.length + 1} Admin
            </div>
          </div>

          {/* Search & Filters */}
          <div className="grid gap-2.5 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Tìm theo tên hiển thị, UID hoặc email Admin..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="md:col-span-3">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as "all" | PersonaMode | "admin")}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="all">Tất cả vai trò</option>
                <option value="student">Học sinh</option>
                <option value="teacher">Giáo viên</option>
                <option value="volunteer">Tình nguyện viên</option>
                <option value="admin">Có quyền Admin</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "suspended")}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="all">Mọi trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="suspended">Đang tạm khóa</option>
              </select>
            </div>
          </div>

          {/* User Governance Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-bold">Thành viên</th>
                  <th className="py-2.5 px-3 font-bold">Chỉ số học tập</th>
                  <th className="py-2.5 px-3 font-bold">Vai trò hệ sinh thái</th>
                  <th className="py-2.5 px-3 font-bold">Quyền Admin</th>
                  <th className="py-2.5 pl-3 font-bold text-right">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((user) => {
                  const isRoot = user.uid === uid && isRootAdminEmail(email);
                  const isUserAdmin = isRoot || adminUidSet.has(user.uid);
                  const isSuspended = user.accountStatus === "suspended";
                  return (
                    <tr key={user.uid} className={isSuspended ? "opacity-65" : ""}>
                      <td className="py-3 pr-3">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {user.displayName}
                          {user.uid === uid && (
                            <span className="ml-1.5 text-[10px] font-extrabold text-blue-700 dark:text-blue-400">
                              (Bạn)
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {user.uid}
                          {adminEmailByUid.get(user.uid) ? ` · ${adminEmailByUid.get(user.uid)}` : ""}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {user.xp || 0} XP · {user.stars || 0}★ · M-XP {user.mentorXp || 0}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          aria-label={`Vai trò của ${user.displayName}`}
                          disabled={busyId === user.uid}
                          value={user.personaMode}
                          onChange={(e) => handleRoleChange(user, e.target.value as PersonaMode)}
                          className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
                        >
                          <option value="student">Học sinh</option>
                          <option value="teacher">Giáo viên</option>
                          <option value="volunteer">Tình nguyện viên</option>
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        {isRoot || isRootAdminEmail(adminEmailByUid.get(user.uid)) ? (
                          <span className="font-mono text-[11px] font-extrabold text-blue-700 dark:text-blue-400">
                            Admin Gốc (Cố định)
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === `adm-${user.uid}`}
                            onClick={() => handleToggleAdminGrant(user, isUserAdmin)}
                            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition cursor-pointer ${
                              isUserAdmin
                                ? "border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 hover:bg-blue-100"
                                : "border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            {isUserAdmin ? "Thu hồi Admin" : "Cấp quyền Admin"}
                          </button>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          disabled={busyId === user.uid || user.uid === uid}
                          onClick={() => handleToggleAccountStatus(user)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold disabled:opacity-40 cursor-pointer ${
                            isSuspended
                              ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                              : "border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100"
                          }`}
                        >
                          {isSuspended ? (
                            <>
                              <Unlock className="h-3 w-3" />
                              <span>Mở khóa</span>
                            </>
                          ) : (
                            <>
                              <Lock className="h-3 w-3" />
                              <span>Tạm khóa</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===================================================================
          3. WORKSPACE: ĐIỀU PHỐI HỖ TRỢ & KIỂM ĐỊNH KHO ĐỀ (TRIAGE)
      =================================================================== */}
      {workspace === "triage" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTriageSubTab("tickets")}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer ${
                triageSubTab === "tickets"
                  ? "bg-blue-700 text-white"
                  : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              }`}
            >
              Điều phối Phiếu Trợ giúp ({helpTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTriageSubTab("questions")}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer ${
                triageSubTab === "questions"
                  ? "bg-blue-700 text-white"
                  : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              }`}
            >
              Kiểm định Kho Câu hỏi Cloud ({allQuestions.length})
            </button>
          </div>

          {triageSubTab === "tickets" && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                    Điều phối Hàng đợi Hỗ trợ Học sinh 1-1
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Phân công giáo viên / tình nguyện viên vào các phiếu chưa có người nhận hoặc đóng
                    phiếu đã hoàn tất.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    value={ticketStatusFilter}
                    onChange={(e) =>
                      setTicketStatusFilter(
                        e.target.value as "all" | "open" | "in_progress" | "resolved",
                      )
                    }
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <option value="all">Tất cả ({helpTickets.length})</option>
                    <option value="open">Đang chờ ({metrics.openTickets})</option>
                    <option value="in_progress">Đang kèm ({metrics.inProgressTickets})</option>
                    <option value="resolved">Đã xong ({metrics.resolvedTickets})</option>
                  </select>
                </div>
              </div>

              {filteredTickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  Không có phiếu trợ giúp nào trong bộ lọc này.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-800 dark:text-slate-200">
                          <span>{ticket.requesterName}</span>
                          <span className="text-slate-400"> · </span>
                          <span>{SUBJECT_NAMES[ticket.subjectId] || ticket.subjectId}</span>
                          <span className="text-slate-400"> · </span>
                          <span
                            className={`font-extrabold ${
                              ticket.status === "open"
                                ? "text-amber-700 dark:text-amber-400"
                                : ticket.status === "in_progress"
                                  ? "text-blue-700 dark:text-blue-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                            }`}
                          >
                            {ticket.status === "open"
                              ? "Chờ điều phối"
                              : ticket.status === "in_progress"
                                ? `Đang kèm: ${ticket.assignedHelperName || "Cố vấn"}`
                                : "Đã hoàn tất"}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatTimestampVi(ticket.updatedAt || ticket.createdAt)}
                        </span>
                      </div>

                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-slate-800 dark:text-slate-200">
                        <MathRenderer text={ticket.questionContent} />
                        {ticket.studentAttemptNote && (
                          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Ghi chú HS: {ticket.studentAttemptNote}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={reassignHelperByTicket[ticket.id] || ""}
                            onChange={(e) =>
                              setReassignHelperByTicket((prev) => ({
                                ...prev,
                                [ticket.id]: e.target.value,
                              }))
                            }
                            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            <option value="">-- Chọn GV / TNV điều phối --</option>
                            {mentorCandidates.map((m) => (
                              <option key={m.uid} value={m.uid}>
                                {m.displayName} ({PERSONA_LABELS[m.personaMode]} · {m.mentorXp || 0} M-XP)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busyId === ticket.id || !reassignHelperByTicket[ticket.id]}
                            onClick={() => handleTriageTicket(ticket, "in_progress")}
                            className="rounded-lg bg-blue-700 px-3 py-1.5 font-extrabold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
                          >
                            Phân công kèm
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          {ticket.status !== "resolved" ? (
                            <button
                              type="button"
                              disabled={busyId === ticket.id}
                              onClick={() => handleTriageTicket(ticket, "resolved")}
                              className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 font-extrabold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                            >
                              Đóng phiếu hoàn tất
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === ticket.id}
                              onClick={() => handleTriageTicket(ticket, "open")}
                              className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              Mở lại phiếu
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {triageSubTab === "questions" && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                    Kiểm định Chất lượng Kho Câu hỏi Chuẩn Hóa
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Phê duyệt câu hỏi từ giáo viên trước khi đưa vào Kho Đáp Án Chuẩn dùng cho AI
                    chấm bài.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={questionSearch}
                    onChange={(e) => setQuestionSearch(e.target.value)}
                    placeholder="Lọc nội dung, tác giả, chuyên đề..."
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={questionStatusFilter}
                    onChange={(e) =>
                      setQuestionStatusFilter(e.target.value as "all" | "draft" | "approved")
                    }
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <option value="all">Tất cả ({allQuestions.length})</option>
                    <option value="draft">Bản nháp chờ duyệt ({metrics.cloudDraft})</option>
                    <option value="approved">Đã duyệt chuẩn ({metrics.cloudApproved})</option>
                  </select>
                </div>
              </div>

              {filteredQuestions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  Chưa có câu hỏi Cloud nào phù hợp bộ lọc.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQuestions.slice(0, 40).map((q) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-700 dark:text-slate-300">
                          <span className="text-slate-900 dark:text-slate-100">{q.authorName}</span>
                          {" · "}
                          <span>{SUBJECT_NAMES[q.subjectId] || q.subjectId}</span>
                          {" · "}
                          <span>{q.format || "mcq"}</span>
                          {" · "}
                          <span
                            className={
                              q.approvalStatus === "approved"
                                ? "text-emerald-700 dark:text-emerald-400 font-extrabold"
                                : "text-amber-700 dark:text-amber-400 font-extrabold"
                            }
                          >
                            {q.approvalStatus === "approved"
                              ? `Đã duyệt (${q.approvedBy || "GV"})`
                              : "Bản nháp"}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">{q.id}</span>
                      </div>

                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-slate-900 dark:text-slate-100">
                        <MathRenderer text={q.content} />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500">
                          Chuyên đề: {q.questionCategory || q.topic || "Tổng hợp"} · Độ khó:{" "}
                          {q.difficulty}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {q.approvalStatus === "draft" ? (
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() => handleReviewQuestion(q, "approved")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Phê duyệt chuẩn</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() => handleReviewQuestion(q, "draft")}
                              className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
                            >
                              Thu hồi về Nháp
                            </button>
                          )}

                          {confirmDeleteQId === q.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === q.id}
                                onClick={() => handleDeleteQuestion(q)}
                                className="rounded-lg bg-red-600 px-2.5 py-1.5 font-extrabold text-white cursor-pointer"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteQId(null)}
                                className="rounded-lg border border-slate-300 px-2 py-1.5 font-bold text-slate-600 cursor-pointer"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQId(q.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-800 px-2.5 py-1.5 font-bold text-red-700 dark:text-red-300 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Xóa</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ===================================================================
          4. WORKSPACE: PHÂN TÍCH HỌC THUẬT & LỚP HỌC (ANALYTICS)
      =================================================================== */}
      {workspace === "analytics" && (
        <div className="space-y-5">
          {/* Curriculum Coverage Matrix */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Ma trận Phủ sóng Kho Câu hỏi theo Môn, Cấu trúc 3 Phần &amp; Thang Bloom
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Phân tích độ cân bằng học liệu (Kho chuẩn gốc + Ngân hàng Cloud) để định hướng
                giáo viên bổ sung câu hỏi ở các vùng còn mỏng.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-bold">Môn học</th>
                    <th className="py-2 px-2 font-bold text-right">Tổng</th>
                    <th className="py-2 px-2 font-bold text-right">Phần I (MCQ)</th>
                    <th className="py-2 px-2 font-bold text-right">Phần II (Đ/S)</th>
                    <th className="py-2 px-2 font-bold text-right">Phần III (Ngắn)</th>
                    <th className="py-2 px-2 font-bold text-right">Nhận biết</th>
                    <th className="py-2 px-2 font-bold text-right">Thông hiểu</th>
                    <th className="py-2 px-2 font-bold text-right">Vận dụng</th>
                    <th className="py-2 pl-2 font-bold text-right">VDC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {coverageMatrix.map((row) => (
                    <tr key={row.subjectId}>
                      <td className="py-2.5 pr-3 font-sans font-bold text-slate-900 dark:text-slate-100">
                        {SUBJECT_NAMES[row.subjectId] || row.subjectId}
                      </td>
                      <td className="py-2.5 px-2 text-right font-extrabold text-blue-700 dark:text-blue-400">
                        {row.total}
                      </td>
                      <td className="py-2.5 px-2 text-right">{row.mcq}</td>
                      <td className="py-2.5 px-2 text-right">{row.tf}</td>
                      <td className="py-2.5 px-2 text-right">{row.sa}</td>
                      <td className="py-2.5 px-2 text-right">{row.nb}</td>
                      <td className="py-2.5 px-2 text-right">{row.th}</td>
                      <td className="py-2.5 px-2 text-right">{row.vd}</td>
                      <td className="py-2.5 pl-2 text-right font-bold text-indigo-700 dark:text-indigo-300">
                        {row.vdc}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Classrooms Performance Table */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Hiệu suất Vận hành Lớp học &amp; Tương tác Phụ huynh
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Theo dõi sĩ số, tiến độ chấm bài của giáo viên và số phiếu báo cáo phụ huynh đã
                  gửi theo từng năm học.
                </p>
              </div>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                <option value="all">Mọi năm học ({allClassrooms.length} lớp)</option>
                {academicYears.map((y) => (
                  <option key={y} value={y}>
                    Năm học {y}
                  </option>
                ))}
              </select>
            </div>

            {classroomRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                Chưa có lớp học Cloud nào được khởi tạo.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-bold">Lớp học</th>
                      <th className="py-2 px-3 font-bold">Năm học · HK</th>
                      <th className="py-2 px-3 font-bold">Giáo viên</th>
                      <th className="py-2 px-2 font-bold text-right">Sĩ số</th>
                      <th className="py-2 px-2 font-bold text-right">Bài nộp</th>
                      <th className="py-2 px-2 font-bold text-right">Đã chấm / Chờ</th>
                      <th className="py-2 px-2 font-bold text-right">Điểm TB</th>
                      <th className="py-2 pl-2 font-bold text-right">Phiếu PH</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {classroomRows.map((r) => (
                      <tr key={r.classroom.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {r.classroom.name}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            Mã: {r.classroom.code} · Khối {r.classroom.grade}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                          {r.classroom.academicYear} · {r.classroom.semester}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200">
                          {r.classroom.teacherName}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                          {r.classroom.memberCount}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                          {r.submissionsCount}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                            {r.gradedCount}
                          </span>
                          {" / "}
                          <span className="text-amber-700 dark:text-amber-400 font-bold">
                            {r.pendingCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-extrabold tabular-nums text-blue-700 dark:text-blue-400">
                          {r.avgScore !== null ? `${r.avgScore}/10` : "—"}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                          {r.reportsCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================
          5. WORKSPACE: BÁO CÁO HIỆU QUẢ & NHẬT KÝ QUẢN TRỊ (REPORTS & AUDIT)
      =================================================================== */}
      {workspace === "reports" && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Xuất Báo Cáo Hiệu Quả Định Kỳ Cho Ban Giám Hiệu / Giám Đốc Trung Tâm
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mọi thao tác xuất báo cáo đều được ghi nhận tự động vào Nhật ký Quản trị Bất biến.
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <button
                type="button"
                onClick={handlePrintExecutiveReport}
                className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-4 text-left hover:border-blue-400 transition space-y-2 cursor-pointer"
              >
                <FileText className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Báo cáo Tổng hợp Ban Điều hành (In / PDF A4)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Gồm 4 chỉ số KPI cốt lõi, Ma trận phủ sóng Bloom và Bảng tổng kết lớp học.
                </p>
              </button>

              <button
                type="button"
                onClick={handleExportUsersCsv}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 text-left hover:border-slate-400 transition space-y-2 cursor-pointer"
              >
                <FileSpreadsheet className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Xuất CSV Nhân sự &amp; Phân quyền ({allUsers.length})
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Bảng dữ liệu đầy đủ UID, vai trò, quyền Admin, trạng thái, XP, Sao và Mentor XP.
                </p>
              </button>

              <button
                type="button"
                onClick={handleExportClassroomsCsv}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 text-left hover:border-slate-400 transition space-y-2 cursor-pointer"
              >
                <FileSpreadsheet className="h-5 w-5 text-indigo-700 dark:text-indigo-400" />
                <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Xuất CSV Hiệu suất Lớp học ({classroomRows.length})
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tổng hợp năm học, học kỳ, sĩ số, thông lượng chấm bài và số báo cáo phụ huynh.
                </p>
              </button>
            </div>
          </section>

          {/* Immutable Admin Audit Trail */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Nhật Ký Quản Trị Bất Biến (Admin Audit Trail)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mọi quyết định phân quyền, khóa tài khoản, kiểm định đề và điều phối hỗ trợ đều
                  được lưu vĩnh viễn để truy xuất minh bạch.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                {sortedAuditLogs.length} bản ghi
              </span>
            </div>

            {sortedAuditLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                Chưa có nhật ký quản trị nào được ghi nhận.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-bold">Thời gian</th>
                      <th className="py-2 px-3 font-bold">Người thực hiện</th>
                      <th className="py-2 px-3 font-bold">Loại tác vụ</th>
                      <th className="py-2 pl-3 font-bold">Nội dung chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedAuditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatTimestampVi(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {log.actorName}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {log.actorEmail || log.actorId}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] font-bold text-blue-700 dark:text-blue-400">
                          {log.actionType}
                        </td>
                        <td className="py-2.5 pl-3 text-slate-800 dark:text-slate-200">
                          {log.summary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================
          6. WORKSPACE: QUẢN TRỊ DỮ LIỆU ĐÁM MÂY, MEDIA, QR INVITE & LIVE
      =================================================================== */}
      {workspace === "cloudflare" && (
        <div className="space-y-5">
          {/* Snapshot KPIs */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Đồng bộ Dữ liệu Chính thức &amp; Tệp Đa phương tiện Đám mây
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Môi trường vận hành:{" "}
                  <strong className="font-mono text-blue-700 dark:text-blue-400">
                    {edgeSnapshot?.mode === "cloudflare_worker"
                      ? "Hệ thống Đám mây (Production)"
                      : "Máy chủ Nội bộ (Local)"}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={edgeBusy !== null}
                  onClick={handleRefreshEdgeSnapshot}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Làm mới</span>
                </button>
                <button
                  type="button"
                  disabled={edgeBusy !== null}
                  onClick={handleSeedD1}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Database className="h-3.5 w-3.5" />
                  <span>{edgeBusy === "seed" ? "Đang đồng bộ..." : "Đồng bộ Thư viện lên Đám mây"}</span>
                </button>
                <button
                  type="button"
                  disabled={edgeBusy !== null}
                  onClick={handleMirrorMediaR2}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  <span>
                    {edgeBusy === "mirror" ? "Đang tải tệp..." : "Đồng bộ Ảnh/Audio lên Kho Media"}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 space-y-1">
                <div className="text-slate-500 dark:text-slate-400 font-bold">
                  Kho Thư viện Đám mây
                </div>
                <div className="text-xl font-black font-mono tabular-nums">
                  {edgeSnapshot?.examsCount ?? 0} đề · {edgeSnapshot?.questionsCount ?? 0} câu
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  {edgeSnapshot?.tenantsCount ?? 1} đơn vị · {edgeSnapshot?.learnersCount ?? 0} hồ sơ HS
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 space-y-1">
                <div className="text-slate-500 dark:text-slate-400 font-bold">
                  Kho Tệp Đa phương tiện
                </div>
                <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  {edgeSnapshot?.mediaMirroredCount ?? 0} tệp đã lưu
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  Chờ đồng bộ từ nguồn ngoài: {edgeSnapshot?.mediaExternalPendingCount ?? 0} URL
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 space-y-1">
                <div className="text-slate-500 dark:text-slate-400 font-bold">
                  Bộ nhớ Tối ưu Phản hồi AI
                </div>
                <div className="text-xl font-black text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                  {edgeSnapshot?.aiCache.totalHits ?? 0} lượt tái sử dụng
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  Tiết kiệm ~{(edgeSnapshot?.aiCache.estimatedTokensSaved ?? 0).toLocaleString("vi-VN")} tokens
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 space-y-1">
                <div className="text-slate-500 dark:text-slate-400 font-bold">
                  Lớp học Meet / Zoom Live
                </div>
                <div className="text-xl font-black text-blue-700 dark:text-blue-400 font-mono tabular-nums">
                  {edgeSnapshot?.liveSessionsCount ?? 0} phòng học
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  Google Workspace + Zoom URL
                </div>
              </div>
            </div>

            {mirroredSampleAssets.length > 0 && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 p-3 text-xs space-y-1.5">
                <div className="font-extrabold text-emerald-900 dark:text-emerald-300">
                  Các tài nguyên vừa đồng bộ thành công vào kho lưu trữ:
                </div>
                {mirroredSampleAssets.map((a, i) => (
                  <div key={i} className="font-mono text-[11px] truncate">
                    {a.r2Url} ← {a.sourceUrl}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Zero-OTP QR Invite & 3rd-party Embed SDK Generators */}
          <section className="grid gap-5 lg:grid-cols-2">
            <form
              onSubmit={handleCreateQrInvite}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <QrCode className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-extrabold">
                  Phát hành Mã mời Phụ huynh Zero-OTP (Miễn phí SMS)
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Mã Học Sinh</label>
                  <input
                    required
                    value={qrStudentCode}
                    onChange={(e) => setQrStudentCode(e.target.value)}
                    placeholder="VD: HS12A01"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Mã Lớp (hashId)</label>
                  <input
                    required
                    value={qrClassHash}
                    onChange={(e) => setQrClassHash(e.target.value)}
                    placeholder="VD: 12a1"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Họ tên học sinh</label>
                  <input
                    required
                    value={qrStudentName}
                    onChange={(e) => setQrStudentName(e.target.value)}
                    placeholder="Nhập họ tên học sinh..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Tenant (Trường / Trung tâm)</label>
                  <input
                    value={qrTenantId}
                    onChange={(e) => setQrTenantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={edgeBusy === "qr"}
                className="w-full min-h-[40px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold cursor-pointer"
              >
                Tạo Mã mời Zero-OTP (Hiệu lực 72 giờ)
              </button>

              {generatedQrInvite && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/40 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-900 dark:text-emerald-300">
                      Mã mời sẵn sàng gửi Zalo/Email cho Phụ huynh:
                    </span>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(generatedQrInvite.token)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Sao chép</span>
                    </button>
                  </div>
                  <div className="font-mono text-[11px] break-all bg-white dark:bg-slate-950 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                    {generatedQrInvite.token}
                  </div>
                </div>
              )}
            </form>

            <form
              onSubmit={handleGenerateEmbed}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <Code2 className="h-4 w-4 text-indigo-700" />
                <h3 className="text-sm font-extrabold">
                  Sinh Mã Nhúng Webapp Bên Thứ 3 (Multi-Tenant Embed SDK)
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Tenant ID</label>
                  <input
                    required
                    value={embedTenantId}
                    onChange={(e) => setEmbedTenantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Module nhúng</label>
                  <select
                    value={embedModule}
                    onChange={(e) =>
                      setEmbedModule(e.target.value as EmbedWidgetConfig["module"])
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-bold"
                  >
                    <option value="vnedu_parent">Sổ Liên Lạc Phụ huynh</option>
                    <option value="eureka_exam">Kho Đề &amp; Thi Eureka LMS</option>
                    <option value="live_classroom">Lớp học Trực tuyến</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Origin cho phép nhúng (HTTPS)</label>
                <input
                  value={embedTargetOrigin}
                  onChange={(e) => setEmbedTargetOrigin(e.target.value)}
                  placeholder="https://portal.truonghoc.edu.vn"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={edgeBusy === "embed"}
                className="w-full min-h-[40px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold cursor-pointer"
              >
                Ký HMAC Token &amp; Tạo Mã iframe Nhúng
              </button>

              {generatedEmbed && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-indigo-900 dark:text-indigo-200">
                      Đoạn mã HTML nhúng trực tiếp:
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        navigator.clipboard?.writeText(
                          buildEmbedSnippetHtml(generatedEmbed, window.location.origin),
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Sao chép HTML</span>
                    </button>
                  </div>
                  <pre className="font-mono text-[10px] overflow-x-auto bg-white dark:bg-slate-950 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                    {buildEmbedSnippetHtml(generatedEmbed, window.location.origin)}
                  </pre>
                </div>
              )}
            </form>
          </section>

          {/* System-wide Google Meet / Calendar / Zoom / Sheets / Drive */}
          <LiveWorkspaceClassroomHub
            tenantId="tks-national"
            classroomId="cls-global-live"
            classroomName="Hệ thống Lớp học Trực tuyến & Livestream Toàn trường"
            canManage={true}
            currentUser={{
              uid,
              displayName,
            }}
            sheetsExportData={{
              spreadsheetTitle: `Toán Khai Sáng — Báo cáo Điều hành ${new Date().toLocaleDateString("vi-VN")}`,
              sheetTitle: "LopHoc",
              headers: [
                "Mã lớp",
                "Tên lớp",
                "Năm học",
                "Học kỳ",
                "Giáo viên",
                "Sĩ số",
                "Bài nộp",
                "Điểm TB",
              ],
              rows: classroomRows.map((r) => [
                r.classroom.code,
                r.classroom.name,
                r.classroom.academicYear,
                r.classroom.semester,
                r.classroom.teacherName,
                r.classroom.memberCount,
                r.submissionsCount,
                r.avgScore ?? 0,
              ]),
            }}
            driveBackupData={{
              filename: `toankhaisang-executive-snapshot-${new Date().toISOString().slice(0, 10)}.json`,
              mimeType: "application/json",
              content: JSON.stringify(
                {
                  exportedAt: new Date().toISOString(),
                  metrics,
                  edgeSnapshot,
                },
                null,
                2,
              ),
            }}
          />
        </div>
      )}
      </div>

      {/* Safe In-App React Printable Executive Report Modal */}
      {showExecPrintModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 p-6 shadow-2xl space-y-5 print:max-h-none print:overflow-visible print:border-none print:shadow-none">
            <div className="flex items-start justify-between border-b-2 border-blue-800 pb-3">
              <div>
                <h2 className="text-lg font-black uppercase text-blue-900">
                  BÁO CÁO HIỆU QUẢ VẬN HÀNH &amp; HỌC THUẬT — TOÁN KHAI SÁNG
                </h2>
                <p className="text-xs text-slate-600">
                  Ngày lập: {new Date().toLocaleDateString("vi-VN")} · Người lập: {displayName} (
                  {email || "Admin"})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExecPrintModal(false)}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer print:hidden"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-slate-300 p-3">
                <div className="text-slate-500">Tổng tài khoản</div>
                <div className="text-lg font-black font-mono tabular-nums">{metrics.totalUsers}</div>
              </div>
              <div className="rounded-xl border border-slate-300 p-3">
                <div className="text-slate-500">Kho câu hỏi</div>
                <div className="text-lg font-black font-mono tabular-nums">
                  {metrics.totalBankQuestions}
                </div>
              </div>
              <div className="rounded-xl border border-slate-300 p-3">
                <div className="text-slate-500">Bài nộp / Điểm TB</div>
                <div className="text-lg font-black font-mono tabular-nums">
                  {metrics.totalSubs} ({metrics.avgPlatformScore}/10)
                </div>
              </div>
              <div className="rounded-xl border border-slate-300 p-3">
                <div className="text-slate-500">SLA Hỗ trợ</div>
                <div className="text-lg font-black font-mono tabular-nums">
                  {metrics.ticketResolutionRate}%
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 print:hidden">
              <button
                type="button"
                onClick={() => setShowExecPrintModal(false)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Printer className="h-4 w-4" />
                <span>In / Lưu PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
