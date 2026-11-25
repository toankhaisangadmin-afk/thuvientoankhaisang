import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  GraduationCap,
  LogIn,
  Mail,
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  Share2,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { MathToolbar } from "../../components/MathToolbar";
import { MathRenderer } from "../vinatest/MathRenderer";
import type {
  AcademicSemester,
  CanonicalQuestionDoc,
  ClassAssignmentDoc,
  ClassDiscussionDoc,
  ClassDiscussionReplyDoc,
  ClassroomDoc,
  ClassRosterMemberDoc,
  EnrolledClassRefDoc,
  ExamSubmissionDoc,
  MultipleChoiceQuestion,
  ParentReportDoc,
  ParentReportReplyDoc,
  PersonaMode,
  TargetStudentGroup,
} from "../vinatest/vinatest-types";
import {
  acknowledgeParentReportReply,
  createClassAssignment,
  createExamSubmission,
  createParentReport,
  createTeacherClassroom,
  fetchClassroomById,
  fetchDiscussionReplies,
  gradeSubmissionByTeacher,
  joinClassroomByCode,
  markReportChannelSent,
  postClassroomDiscussion,
  postDiscussionReply,
  savePrivateContact,
  subscribeClassroomAssignments,
  subscribeClassroomDiscussions,
  subscribeClassroomRoster,
  subscribeParentReportReplies,
  subscribeTeacherParentReports,
  updateRosterMemberByTeacher,
  updateSubmissionByStudent,
} from "../../services/firestoreEcosystem";

export interface ClassroomEcosystemPanelProps {
  uid: string | null;
  displayName: string;
  personaMode: PersonaMode;
  teacherClassrooms: ClassroomDoc[];
  enrolledClassRefs: EnrolledClassRefDoc[];
  submissions: ExamSubmissionDoc[];
  canonicalQuestions: CanonicalQuestionDoc[];
  seedQuestions: MultipleChoiceQuestion[];
  onRequireSignIn: () => void;
  onPreviewReport: (reportId: string) => void;
}

function calcTrueFalsePoints(correctCount: number): number {
  if (correctCount >= 4) return 1.0;
  if (correctCount === 3) return 0.5;
  if (correctCount === 2) return 0.25;
  if (correctCount === 1) return 0.1;
  return 0;
}

function normalizeShortAns(val?: string): string {
  return (val || "").trim().replace(",", ".").toLowerCase();
}

export const ClassroomEcosystemPanel: React.FC<ClassroomEcosystemPanelProps> = ({
  uid,
  displayName,
  personaMode,
  teacherClassrooms,
  enrolledClassRefs,
  submissions,
  canonicalQuestions,
  seedQuestions,
  onRequireSignIn,
  onPreviewReport,
}) => {
  const [filterYear, setFilterYear] = useState<string>("all");
  const [filterSemester, setFilterSemester] = useState<string>("all");
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedClassroomObj, setSelectedClassroomObj] = useState<ClassroomDoc | null>(null);
  const [subTab, setSubTab] = useState<"assignments" | "roster" | "submissions" | "discussions">(
    "assignments",
  );

  // Classroom Live Subcollections
  const [roster, setRoster] = useState<ClassRosterMemberDoc[]>([]);
  const [assignments, setAssignments] = useState<ClassAssignmentDoc[]>([]);
  const [discussions, setDiscussions] = useState<ClassDiscussionDoc[]>([]);
  const [repliesMap, setRepliesMap] = useState<Record<string, ClassDiscussionReplyDoc[]>>({});

  // Create Classroom Form (Teacher)
  const [showCreateClass, setShowCreateClass] = useState(false);
  const [newClassName, setNewClassName] = useState("");
  const [newClassYear, setNewClassYear] = useState("2025-2026");
  const [newClassSemester, setNewClassSemester] = useState<AcademicSemester>("HK2");
  const [newClassGrade, setNewClassGrade] = useState<number>(12);

  // Join Classroom Form (Student)
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [myParentEmail, setMyParentEmail] = useState("");
  const [myParentZalo, setMyParentZalo] = useState("");
  const [myParentMessenger, setMyParentMessenger] = useState("");

  // Quick Create Assignment inside class
  const [showQuickAssign, setShowQuickAssign] = useState(false);
  const [quickAssignTitle, setQuickAssignTitle] = useState("Đề rèn luyện trọng tâm tuần");
  const [quickAssignTarget, setQuickAssignTarget] = useState<"all" | TargetStudentGroup>("all");
  const [quickAssignCount, setQuickAssignCount] = useState(5);

  // Student Active Exam Runner
  const [activeAssignment, setActiveAssignment] = useState<ClassAssignmentDoc | null>(null);
  const [answersMap, setAnswersMap] = useState<Record<string, string>>({});
  const [tfAnswersMap, setTfAnswersMap] = useState<Record<string, Record<string, boolean>>>({});
  const [shortAnswersMap, setShortAnswersMap] = useState<Record<string, string>>({});
  const [essayExplanation, setEssayExplanation] = useState("");

  // Grading State & Batch Queue ("Chấm liên hoàn")
  const [teacherScoreDraft, setTeacherScoreDraft] = useState<Record<string, string>>({});
  const [teacherFeedbackDraft, setTeacherFeedbackDraft] = useState<Record<string, string>>({});
  const [aiGradingId, setAiGradingId] = useState<string | null>(null);
  const [batchGradingMode, setBatchGradingMode] = useState<boolean>(false);

  // Discussion Form
  const [discussionInput, setDiscussionInput] = useState("");
  const [discussionAnonymous, setDiscussionAnonymous] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Parent Report Modal & Teacher Inbox State
  const [reportTargetMember, setReportTargetMember] = useState<ClassRosterMemberDoc | null>(null);
  const [reportStrengths, setReportStrengths] = useState("");
  const [reportWeaknesses, setReportWeaknesses] = useState("");
  const [reportComment, setReportComment] = useState("");
  const [dispatchResult, setDispatchResult] = useState<{
    reportId: string;
    reportUrl: string;
    emailDispatched: boolean;
    mailtoUrl: string;
    zaloMessage: string;
    messengerMessage: string;
  } | null>(null);
  const [copiedChannel, setCopiedChannel] = useState<string | null>(null);
  const [teacherReports, setTeacherReports] = useState<ParentReportDoc[]>([]);
  const [reportRepliesMap, setReportRepliesMap] = useState<Record<string, ParentReportReplyDoc[]>>({});
  const [batchReportBusy, setBatchReportBusy] = useState(false);

  // Roster inline edit
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberDraft, setMemberDraft] = useState<{
    targetGroup: TargetStudentGroup;
    parentEmail: string;
    parentZalo: string;
    parentMessenger: string;
  }>({
    targetGroup: "Chính khóa",
    parentEmail: "",
    parentZalo: "",
    parentMessenger: "",
  });

  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Combined question lookup (canonical teacher-approved prioritized)
  const questionLookup = useMemo(() => {
    const map = new Map<string, MultipleChoiceQuestion | CanonicalQuestionDoc>();
    for (const q of seedQuestions) map.set(q.id, q);
    for (const q of canonicalQuestions) map.set(q.id, q);
    return map;
  }, [seedQuestions, canonicalQuestions]);

  // Visible Class List depending on persona or unified list
  const visibleClasses = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      code: string;
      academicYear: string;
      semester: string;
      teacherName: string;
      isTeacherOwner: boolean;
      memberCount?: number;
    }> = [];

    const seen = new Set<string>();
    for (const c of teacherClassrooms) {
      seen.add(c.id);
      list.push({
        id: c.id,
        name: c.name,
        code: c.code,
        academicYear: c.academicYear,
        semester: c.semester,
        teacherName: c.teacherName,
        isTeacherOwner: true,
        memberCount: c.memberCount,
      });
    }
    for (const ref of enrolledClassRefs) {
      if (seen.has(ref.classroomId)) continue;
      list.push({
        id: ref.classroomId,
        name: ref.className,
        code: ref.code || "",
        academicYear: ref.academicYear || "2025-2026",
        semester: ref.semester || "HK2",
        teacherName: ref.teacherName || "Giáo viên",
        isTeacherOwner: false,
      });
    }

    return list.filter((c) => {
      if (filterYear !== "all" && c.academicYear !== filterYear) return false;
      if (filterSemester !== "all" && c.semester !== filterSemester) return false;
      return true;
    });
  }, [teacherClassrooms, enrolledClassRefs, filterYear, filterSemester]);

  const activeClassId =
    selectedClassId && visibleClasses.some((c) => c.id === selectedClassId)
      ? selectedClassId
      : visibleClasses[0]?.id || "";

  const activeClassSummary = visibleClasses.find((c) => c.id === activeClassId) || null;
  const isClassTeacher = Boolean(
    activeClassSummary?.isTeacherOwner ||
      (selectedClassroomObj && uid && selectedClassroomObj.teacherId === uid),
  );

  // Subscribe to selected classroom subcollections
  useEffect(() => {
    if (!uid || !activeClassId) {
      setRoster([]);
      setAssignments([]);
      setDiscussions([]);
      setSelectedClassroomObj(null);
      return;
    }

    fetchClassroomById(activeClassId)
      .then((cls) => setSelectedClassroomObj(cls))
      .catch(() => setSelectedClassroomObj(null));

    const unsubRoster = subscribeClassroomRoster(activeClassId, setRoster);
    const unsubAssignments = subscribeClassroomAssignments(activeClassId, setAssignments);
    const unsubDiscussions = subscribeClassroomDiscussions(activeClassId, setDiscussions);

    return () => {
      unsubRoster();
      unsubAssignments();
      unsubDiscussions();
    };
  }, [uid, activeClassId]);

  useEffect(() => {
    if (!uid || !isClassTeacher) {
      setTeacherReports([]);
      return;
    }
    const unsub = subscribeTeacherParentReports(uid, setTeacherReports);
    return () => unsub();
  }, [uid, isClassTeacher]);

  const activeClassReports = useMemo(
    () => teacherReports.filter((r) => r.classroomId === activeClassId),
    [teacherReports, activeClassId],
  );

  useEffect(() => {
    if (!uid || !isClassTeacher || activeClassReports.length === 0) return;
    const unsubs = activeClassReports.slice(0, 12).map((rep) =>
      subscribeParentReportReplies(rep.id, (replies) => {
        setReportRepliesMap((prev) => ({ ...prev, [rep.id]: replies }));
      }),
    );
    return () => {
      for (const u of unsubs) u();
    };
  }, [uid, isClassTeacher, activeClassReports]);

  const myRosterEntry = useMemo(
    () => roster.find((m) => m.studentId === uid) || null,
    [roster, uid],
  );

  const visibleAssignments = useMemo(() => {
    if (isClassTeacher) return assignments;
    const myGroup = myRosterEntry?.targetGroup || "Chính khóa";
    return assignments.filter((a) => a.targetGroup === "all" || a.targetGroup === myGroup);
  }, [assignments, isClassTeacher, myRosterEntry]);

  const classSubmissions = useMemo(
    () => submissions.filter((s) => s.classroomId === activeClassId),
    [submissions, activeClassId],
  );

  const pendingGradingQueue = useMemo(() => {
    return [...classSubmissions]
      .filter((s) => s.teacherReviewStatus !== "graded")
      .sort((a, b) => {
        if (a.teacherReviewStatus === "requested" && b.teacherReviewStatus !== "requested") return -1;
        if (b.teacherReviewStatus === "requested" && a.teacherReviewStatus !== "requested") return 1;
        return 0;
      });
  }, [classSubmissions]);

  if (!uid) {
    return (
      <div className="mx-auto max-w-4xl p-4 pt-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-blue-50 text-blue-700">
            <Users className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Quản Lý Lớp Học Theo Năm Học · Chấm Bài &amp; Báo Cáo Phụ Huynh
          </h2>
          <p className="mx-auto max-w-xl text-sm text-slate-600 leading-relaxed">
            Đăng nhập bằng Google để tạo hoặc tham gia lớp học theo mã mời, làm bài tập phân luồng,
            yêu cầu AI/Thầy chấm bài và gửi phiếu báo cáo tiến độ qua Email, Zalo, Messenger.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Đăng nhập Google để vào Lớp Học</span>
          </button>
        </div>
      </div>
    );
  }

  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    setBanner(null);
    try {
      const created = await createTeacherClassroom({
        teacherId: uid,
        teacherName: displayName,
        name: newClassName.trim(),
        academicYear: newClassYear,
        semester: newClassSemester,
        grade: newClassGrade,
        subjects: ["math"],
      });
      setSelectedClassId(created.id);
      setNewClassName("");
      setShowCreateClass(false);
      setBanner({
        type: "ok",
        text: `Đã tạo lớp "${created.name}". Mã mời học sinh: ${created.code}`,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo lớp học.",
      });
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    setBanner(null);
    try {
      const res = await joinClassroomByCode({
        code: joinCodeInput.trim(),
        studentId: uid,
        studentName: displayName,
        parentEmail: myParentEmail,
        parentZalo: myParentZalo,
        parentMessenger: myParentMessenger,
      });
      if (myParentEmail || myParentZalo || myParentMessenger) {
        await savePrivateContact(uid, {
          parentEmail: myParentEmail,
          parentZalo: myParentZalo,
          parentMessenger: myParentMessenger,
        });
      }
      setSelectedClassId(res.classroomId);
      setJoinCodeInput("");
      setBanner({
        type: "ok",
        text: `Đã tham gia lớp "${res.className}" thành công!`,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Mã lớp không hợp lệ hoặc không thể tham gia.",
      });
    }
  };

  const handleQuickCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    const poolIds = [
      ...canonicalQuestions.filter((q) => q.approvalStatus === "approved").map((q) => q.id),
      ...seedQuestions.map((q) => q.id),
    ].slice(0, quickAssignCount);
    try {
      await createClassAssignment({
        classroomId: activeClassId,
        teacherId: uid,
        title: quickAssignTitle.trim() || "Bài tập luyện tập nhanh",
        subjectId: "math",
        targetGroup: quickAssignTarget,
        questionIds: poolIds,
        durationMinutes: 30,
        dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        gradingMode: "hybrid_ai_teacher",
      });
      setShowQuickAssign(false);
      setBanner({ type: "ok", text: "Đã phát hành bài giao mới cho lớp học." });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo bài giao.",
      });
    }
  };

  const handleSubmitAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment || !selectedClassroomObj) return;
    const questions = activeAssignment.questionIds
      .map((id) => questionLookup.get(id))
      .filter((x): x is MultipleChoiceQuestion => Boolean(x));

    let totalPoints = 0;
    let correctCount = 0;
    for (const q of questions) {
      const fmt = q.format || "mcq";
      if (fmt === "mcq") {
        if (answersMap[q.id] && answersMap[q.id] === q.correctOptionId) {
          totalPoints += 1;
          correctCount += 1;
        }
      } else if (fmt === "true_false") {
        const userTf = tfAnswersMap[q.id] || {};
        const rightStatements = (q.statements || []).filter(
          (st) => userTf[st.id] === st.isTrue,
        ).length;
        totalPoints += calcTrueFalsePoints(rightStatements);
        if (rightStatements === 4) correctCount += 1;
      } else if (fmt === "short_answer") {
        if (
          shortAnswersMap[q.id] &&
          normalizeShortAns(shortAnswersMap[q.id]) === normalizeShortAns(q.shortAnswerValue)
        ) {
          totalPoints += 1;
          correctCount += 1;
        }
      }
    }

    const totalQ = Math.max(1, questions.length);
    const autoScore10 = Number(((totalPoints / totalQ) * 10).toFixed(2));

    try {
      await createExamSubmission({
        classroomId: activeAssignment.classroomId,
        assignmentId: activeAssignment.id,
        studentId: uid,
        studentName: displayName,
        teacherId: selectedClassroomObj.teacherId,
        subjectId: activeAssignment.subjectId,
        title: activeAssignment.title,
        answersMap,
        tfAnswersMap,
        shortAnswersMap,
        essayExplanation,
        autoScore10,
        totalQuestions: totalQ,
        correctCount,
        aiGradingStatus: "none",
        teacherReviewStatus:
          activeAssignment.gradingMode === "teacher_official" ? "requested" : "none",
        finalScore10: autoScore10,
      });

      setActiveAssignment(null);
      setAnswersMap({});
      setTfAnswersMap({});
      setShortAnswersMap({});
      setEssayExplanation("");
      setSubTab("submissions");
      setBanner({
        type: "ok",
        text: `Đã nộp bài "${activeAssignment.title}" (Điểm tự động: ${autoScore10}/10). Bạn có thể bấm nhờ AI chấm hoặc gửi Thầy chấm chính thức!`,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể nộp bài làm.",
      });
    }
  };

  const handleRequestAiGrading = async (sub: ExamSubmissionDoc) => {
    const asg = assignments.find((a) => a.id === sub.assignmentId);
    const qIds = asg?.questionIds || Object.keys(sub.answersMap || {});
    const questions = qIds
      .map((id) => questionLookup.get(id))
      .filter((x): x is MultipleChoiceQuestion => Boolean(x));

    const summary = (questions.length > 0 ? questions : seedQuestions.slice(0, 3)).map(
      (q, idx) => {
        const fmt = q.format || "mcq";
        let studentAns: string = "Chưa trả lời";
        let canonicalAns: string = q.correctOptionId || "A";
        if (fmt === "mcq") {
          studentAns = sub.answersMap?.[q.id] || "Chưa chọn";
          canonicalAns = q.correctOptionId || "A";
        } else if (fmt === "short_answer") {
          studentAns = sub.shortAnswersMap?.[q.id] || "Chưa điền";
          canonicalAns = q.shortAnswerValue || "";
        } else if (fmt === "true_false") {
          const tf = sub.tfAnswersMap?.[q.id] || {};
          studentAns = (q.statements || [])
            .map((s) => `${s.id}:${tf[s.id] === undefined ? "?" : tf[s.id] ? "Đ" : "S"}`)
            .join(", ");
          canonicalAns = (q.statements || [])
            .map((s) => `${s.id}:${s.isTrue ? "Đ" : "S"}`)
            .join(", ");
        }
        return {
          index: idx + 1,
          content: q.content,
          studentAnswer: studentAns,
          canonicalAnswer: canonicalAns,
          canonicalExplanation:
            q.structuredExplanation?.stepByStep || q.explanation || "",
        };
      },
    );

    setAiGradingId(sub.id);
    setBanner(null);
    try {
      const resp = await fetch("/api/ai-grade-submission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentTitle: sub.title,
          studentName: sub.studentName,
          essayExplanation: sub.essayExplanation || "",
          autoScore10: sub.autoScore10,
          questionsSummary: summary,
        }),
      });
      const data = (await resp.json()) as {
        aiScore10?: number;
        feedbackMarkdown?: string;
        error?: string;
      };
      if (!resp.ok || data.feedbackMarkdown === undefined) {
        throw new Error(data.error || "AI chưa thể chấm bài này.");
      }
      await updateSubmissionByStudent(sub.id, {
        aiGradingStatus: "completed",
        aiScore10: Number((data.aiScore10 ?? sub.autoScore10).toFixed(2)),
        aiFeedback: data.feedbackMarkdown,
      });
      setBanner({
        type: "ok",
        text: "AI đã hoàn tất chấm bài & góp ý dựa trên Kho Đáp án Chuẩn Thầy duyệt!",
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi nhờ AI chấm bài.",
      });
    } finally {
      setAiGradingId(null);
    }
  };

  const handleRequestTeacherOfficialGrade = async (subId: string) => {
    try {
      await updateSubmissionByStudent(subId, { teacherReviewStatus: "requested" });
      setBanner({
        type: "ok",
        text: "Đã gửi yêu cầu chấm chính thức lên hàng đợi của Giáo viên!",
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể gửi yêu cầu chấm.",
      });
    }
  };

  const handleTeacherFinalizeGrade = async (sub: ExamSubmissionDoc) => {
    const rawScore = teacherScoreDraft[sub.id];
    const parsedScore = rawScore !== undefined ? Number(rawScore) : sub.aiScore10 ?? sub.autoScore10;
    const safeScore = Number.isFinite(parsedScore) ? parsedScore : sub.autoScore10;
    const fb =
      teacherFeedbackDraft[sub.id] ||
      "Thầy đã xem bài làm. Em chú ý đọc kỹ điều kiện và rèn thêm dạng câu vận dụng.";
    try {
      await gradeSubmissionByTeacher(sub.id, safeScore, fb);
      setBanner({
        type: "ok",
        text: `Đã chốt điểm chính thức (${safeScore}/10) cho em ${sub.studentName}.`,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể lưu điểm giáo viên.",
      });
    }
  };

  const handleOpenReportModal = (member: ClassRosterMemberDoc) => {
    const studentSubs = classSubmissions.filter((s) => s.studentId === member.studentId);
    const avg =
      studentSubs.length > 0
        ? Number(
            (
              studentSubs.reduce((acc, s) => acc + s.finalScore10, 0) / studentSubs.length
            ).toFixed(2),
          )
        : 0;
    setReportTargetMember(member);
    setReportStrengths(
      avg >= 8
        ? "Nắm vững kiến thức nền tảng và xử lý tốt các câu tính toán."
        : "Có tinh thần tham gia làm bài đầy đủ trong lớp.",
    );
    setReportWeaknesses(
      avg >= 8
        ? "Cần rèn thêm tốc độ ở các câu Vận dụng cao."
        : "Cần ôn lại công thức cơ bản và cẩn thận ở phần Đúng/Sai 4 ý.",
    );
    setReportComment(
      `Em ${member.studentName} thuộc nhóm ${member.targetGroup}, hiện đạt điểm trung bình ${avg}/10 qua ${studentSubs.length} bài kiểm tra. Gia đình phối hợp nhắc em duy trì luyện tập đều mỗi ngày trên Toán Khai Sáng.`,
    );
    setDispatchResult(null);
  };

  const handleCreateAndDispatchReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTargetMember || !activeClassSummary) return;
    const studentSubs = classSubmissions.filter(
      (s) => s.studentId === reportTargetMember.studentId,
    );
    const avg =
      studentSubs.length > 0
        ? Number(
            (
              studentSubs.reduce((acc, s) => acc + s.finalScore10, 0) / studentSubs.length
            ).toFixed(2),
          )
        : 0;

    try {
      const reportId = await createParentReport({
        teacherId: uid,
        teacherName: displayName,
        classroomId: activeClassSummary.id,
        classroomName: activeClassSummary.name,
        studentId: reportTargetMember.studentId,
        studentName: reportTargetMember.studentName,
        academicYear: activeClassSummary.academicYear,
        semester: activeClassSummary.semester,
        avgScore10: avg,
        completedCount: studentSubs.length,
        strengths: reportStrengths,
        weaknesses: reportWeaknesses,
        teacherComment: reportComment,
        sentChannels: ["web_link"],
      });

      const reportUrl = `${window.location.origin}/?report=${reportId}`;
      const resp = await fetch("/api/parent-report/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          studentName: reportTargetMember.studentName,
          classroomName: activeClassSummary.name,
          avgScore10: avg,
          teacherComment: reportComment,
          strengths: reportStrengths,
          weaknesses: reportWeaknesses,
          parentEmail: reportTargetMember.parentEmail,
          parentZalo: reportTargetMember.parentZalo,
          parentMessenger: reportTargetMember.parentMessenger,
          reportUrl,
        }),
      });
      const payload = (await resp.json()) as {
        emailDispatched: boolean;
        mailtoUrl: string;
        zaloMessage: string;
        messengerMessage: string;
      };
      if (payload.emailDispatched) {
        await markReportChannelSent(reportId, ["web_link", "email"]);
      }
      setDispatchResult({
        reportId,
        reportUrl,
        ...payload,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo phiếu báo cáo phụ huynh.",
      });
    }
  };

  const handleCopyChannelText = async (
    channel: "zalo" | "messenger" | "web_link",
    text: string,
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedChannel(channel);
      if (dispatchResult) {
        const nextChannels: Array<"email" | "zalo" | "messenger" | "web_link"> = [
          "web_link",
          channel,
        ];
        if (dispatchResult.emailDispatched) nextChannels.push("email");
        await markReportChannelSent(dispatchResult.reportId, [...new Set(nextChannels)]);
      }
      setTimeout(() => setCopiedChannel(null), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBatchWeeklyReports = async () => {
    if (!uid || !activeClassSummary || roster.length === 0) return;
    setBatchReportBusy(true);
    setBanner(null);
    try {
      let createdCount = 0;
      const summaryLines: string[] = [];
      for (const member of roster) {
        const studentSubs = classSubmissions.filter((s) => s.studentId === member.studentId);
        const avg =
          studentSubs.length > 0
            ? Number(
                (
                  studentSubs.reduce((acc, s) => acc + s.finalScore10, 0) / studentSubs.length
                ).toFixed(2),
              )
            : 0;
        const comment = `Em ${member.studentName} (${member.targetGroup}) đã hoàn thành ${studentSubs.length} bài kiểm tra, điểm TB ${avg}/10.`;
        const repId = await createParentReport({
          teacherId: uid,
          teacherName: displayName,
          classroomId: activeClassSummary.id,
          classroomName: activeClassSummary.name,
          studentId: member.studentId,
          studentName: member.studentName,
          academicYear: activeClassSummary.academicYear,
          semester: activeClassSummary.semester,
          avgScore10: avg,
          completedCount: studentSubs.length,
          strengths:
            avg >= 8
              ? "Nắm chắc kiến thức trọng tâm trong tuần."
              : "Có tinh thần tham gia làm bài đầy đủ.",
          weaknesses:
            avg >= 8
              ? "Luyện thêm các câu vận dụng cao để giữ phong độ."
              : "Cần ôn lại công thức cơ bản và đọc kỹ mệnh đề Đúng/Sai.",
          teacherComment: comment,
          sentChannels: ["web_link"],
        });
        createdCount += 1;
        summaryLines.push(
          `${member.studentName}: ${avg}/10 (${studentSubs.length} bài) -> ${window.location.origin}/?report=${repId}`,
        );
      }
      try {
        await navigator.clipboard.writeText(summaryLines.join("\n"));
      } catch {
        // clipboard optional
      }
      setBanner({
        type: "ok",
        text: `Đã tạo hàng loạt ${createdCount} Phiếu Báo Cáo Phụ Huynh cho lớp ${activeClassSummary.name} và chép danh sách link gửi Zalo vào bộ nhớ tạm!`,
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tạo báo cáo hàng loạt.",
      });
    } finally {
      setBatchReportBusy(false);
    }
  };

  const handlePostDiscussion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !discussionInput.trim()) return;
    try {
      await postClassroomDiscussion({
        classroomId: activeClassId,
        authorId: uid,
        authorAlias: discussionAnonymous ? "Học sinh Ẩn danh" : displayName,
        isAnonymous: discussionAnonymous,
        content: discussionInput.trim(),
      });
      setDiscussionInput("");
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể đăng thảo luận.",
      });
    }
  };

  const handleLoadReplies = async (discussionId: string) => {
    if (!activeClassId) return;
    try {
      const list = await fetchDiscussionReplies(activeClassId, discussionId);
      setRepliesMap((prev) => ({ ...prev, [discussionId]: list }));
    } catch {
      // handled by firestore service
    }
  };

  const handleSendReply = async (discussionId: string) => {
    const content = (replyDrafts[discussionId] || "").trim();
    if (!activeClassId || !content) return;
    try {
      await postDiscussionReply({
        classroomId: activeClassId,
        discussionId,
        authorId: uid,
        authorName: displayName,
        isTeacher: isClassTeacher,
        content,
      });
      setReplyDrafts((prev) => ({ ...prev, [discussionId]: "" }));
      await handleLoadReplies(discussionId);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể gửi phản hồi.",
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pt-5">
      {/* Header + Academic Year / Semester Filter */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-800">
              <GraduationCap className="h-3.5 w-3.5" />
              <span>TRỤ CỘT 2, 3, 4 · LỚP HỌC, CHẤM BÀI &amp; LIÊN LẠC PHỤ HUYNH</span>
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-slate-900">
              Quản lý Lớp học theo Năm học / Học kỳ &amp; Chấm điểm Hybrid
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700"
            >
              <option value="all">Tất cả năm học</option>
              <option value="2025-2026">Năm học 2025-2026</option>
              <option value="2026-2027">Năm học 2026-2027</option>
            </select>
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700"
            >
              <option value="all">Tất cả học kỳ</option>
              <option value="HK1">Học kỳ 1</option>
              <option value="HK2">Học kỳ 2</option>
              <option value="Ôn thi THPT">Ôn thi THPT</option>
            </select>

            {personaMode === "teacher" && (
              <button
                type="button"
                onClick={() => setShowCreateClass((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tạo lớp học mới</span>
              </button>
            )}
          </div>
        </div>

        {/* Create Classroom Form */}
        {showCreateClass && (
          <form
            onSubmit={handleCreateClassroom}
            className="grid gap-3 rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:grid-cols-12 text-xs items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Tên lớp học tùy biến
              </label>
              <input
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="VD: Lớp 12A1 Chuyên Toán · Bứt phá 9+"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Năm học</label>
              <select
                value={newClassYear}
                onChange={(e) => setNewClassYear(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
              >
                <option value="2025-2026">2025-2026</option>
                <option value="2026-2027">2026-2027</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Học kỳ</label>
              <select
                value={newClassSemester}
                onChange={(e) => setNewClassSemester(e.target.value as AcademicSemester)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
              >
                <option value="HK1">HK1</option>
                <option value="HK2">HK2</option>
                <option value="Ôn thi THPT">Ôn thi THPT</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Khối lớp</label>
              <select
                value={newClassGrade}
                onChange={(e) => setNewClassGrade(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
              >
                <option value={12}>Lớp 12</option>
                <option value={11}>Lớp 11</option>
                <option value={10}>Lớp 10</option>
                <option value={9}>Lớp 9</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full rounded-xl bg-blue-700 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                Lưu &amp; Tạo mã
              </button>
            </div>
          </form>
        )}

        {/* Join Class Form (always handy for Students / Volunteers) */}
        <form
          onSubmit={handleJoinByCode}
          className="grid gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-12 text-xs items-end"
        >
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Tham gia lớp bằng Mã mời
            </label>
            <input
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="VD: KS12A4B9"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono font-bold uppercase"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Email Phụ huynh (tùy chọn)
            </label>
            <input
              type="email"
              value={myParentEmail}
              onChange={(e) => setMyParentEmail(e.target.value)}
              placeholder="phuhuynh@gmail.com"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              SĐT / Zalo PH
            </label>
            <input
              value={myParentZalo}
              onChange={(e) => setMyParentZalo(e.target.value)}
              placeholder="09xxxxxxxx"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Facebook / m.me PH
            </label>
            <input
              value={myParentMessenger}
              onChange={(e) => setMyParentMessenger(e.target.value)}
              placeholder="ten.phuhuynh"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2 font-extrabold text-white hover:bg-slate-800 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Vào lớp</span>
            </button>
          </div>
        </form>
      </section>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 ${
            banner.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {/* Main Layout: Class List (Left 4 cols) + Active Class Workspace (Right 8 cols) */}
      <div className="grid gap-5 lg:grid-cols-12 items-start">
        <aside className="lg:col-span-4 space-y-2.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 px-1">
            Danh sách lớp học ({visibleClasses.length})
          </div>
          {visibleClasses.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-600 space-y-2">
              <p className="font-bold text-slate-800">Chưa có lớp học nào trong bộ lọc này.</p>
              <p>
                {personaMode === "teacher"
                  ? "Bấm 'Tạo lớp học mới' ở trên để mở lớp và lấy mã mời gửi học sinh."
                  : "Nhập mã mời lớp từ Thầy/Cô vào ô 'Tham gia lớp bằng Mã mời' phía trên."}
              </p>
            </div>
          ) : (
            visibleClasses.map((cls) => {
              const selected = cls.id === activeClassId;
              return (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => {
                    setSelectedClassId(cls.id);
                    setActiveAssignment(null);
                  }}
                  className={`w-full rounded-2xl border p-4 text-left transition space-y-2 cursor-pointer ${
                    selected
                      ? "border-blue-600 bg-blue-50/50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-extrabold text-sm text-slate-900">{cls.name}</div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-extrabold ${
                        cls.isTeacherOwner
                          ? "bg-indigo-100 text-indigo-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {cls.isTeacherOwner ? "Giáo viên" : "Học viên"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                    <span className="font-mono font-bold text-slate-800">{cls.academicYear}</span>
                    <span>·</span>
                    <span>{cls.semester}</span>
                    {cls.code && (
                      <>
                        <span>·</span>
                        <span className="font-mono font-bold text-blue-700">Mã: {cls.code}</span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    GV phụ trách: {cls.teacherName}
                    {cls.memberCount !== undefined ? ` · ${cls.memberCount} học sinh` : ""}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Active Class Workspace */}
        <section className="lg:col-span-8 space-y-4">
          {!activeClassSummary ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Hãy chọn hoặc tạo một lớp học ở cột bên trái để bắt đầu làm việc.
            </div>
          ) : activeAssignment ? (
            /* Interactive Student Assignment Runner */
            <form
              onSubmit={handleSubmitAssignment}
              className="rounded-2xl border border-blue-200 bg-white p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <div className="text-[11px] font-extrabold text-blue-700">
                    ĐANG LÀM BÀI ĐƯỢC GIAO · {activeClassSummary.name}
                  </div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {activeAssignment.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveAssignment(null)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Quay lại danh sách
                </button>
              </div>

              <div className="space-y-4">
                {activeAssignment.questionIds.map((qid, idx) => {
                  const q = questionLookup.get(qid);
                  if (!q) return null;
                  const fmt = q.format || "mcq";
                  return (
                    <div
                      key={qid}
                      className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-blue-800">
                          Câu {idx + 1} ({fmt === "mcq" ? "Phần I" : fmt === "true_false" ? "Phần II Đúng/Sai" : "Phần III Trả lời ngắn"})
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {q.questionCategory || q.topic}
                        </span>
                      </div>
                      <div className="text-sm text-slate-900 leading-relaxed">
                        <MathRenderer text={q.content} />
                      </div>

                      {fmt === "mcq" && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {(q.options || []).map((opt) => {
                            const chosen = answersMap[q.id] === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setAnswersMap((prev) => ({ ...prev, [q.id]: opt.id }))
                                }
                                className={`flex items-start gap-2 rounded-xl border p-2.5 text-left text-xs transition cursor-pointer ${
                                  chosen
                                    ? "border-blue-600 bg-blue-50 text-blue-950 font-bold"
                                    : "border-slate-200 bg-white hover:border-slate-300"
                                }`}
                              >
                                <span className="font-mono font-extrabold">{opt.id}.</span>
                                <span>
                                  <MathRenderer text={opt.text} />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {fmt === "true_false" && (
                        <div className="space-y-2">
                          {(q.statements || []).map((st) => {
                            const cur = tfAnswersMap[q.id]?.[st.id];
                            return (
                              <div
                                key={st.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                              >
                                <div className="flex-1 min-w-[200px]">
                                  <strong className="font-mono">{st.id}) </strong>
                                  <MathRenderer text={st.text} />
                                </div>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTfAnswersMap((prev) => ({
                                        ...prev,
                                        [q.id]: { ...(prev[q.id] || {}), [st.id]: true },
                                      }))
                                    }
                                    className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
                                      cur === true
                                        ? "bg-emerald-600 text-white"
                                        : "border border-slate-200 text-slate-700"
                                    }`}
                                  >
                                    Đúng
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTfAnswersMap((prev) => ({
                                        ...prev,
                                        [q.id]: { ...(prev[q.id] || {}), [st.id]: false },
                                      }))
                                    }
                                    className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
                                      cur === false
                                        ? "bg-rose-600 text-white"
                                        : "border border-slate-200 text-slate-700"
                                    }`}
                                  >
                                    Sai
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {fmt === "short_answer" && (
                        <input
                          value={shortAnswersMap[q.id] || ""}
                          onChange={(e) =>
                            setShortAnswersMap((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          placeholder="Nhập đáp số của em (VD: 12.5 hoặc -4)..."
                          className="w-60 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-bold"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-800">
                  Trình bày tóm tắt lời giải / Gửi câu hỏi nhờ AI &amp; Thầy chấm thêm (tùy chọn)
                </label>
                <textarea
                  rows={3}
                  value={essayExplanation}
                  onChange={(e) => setEssayExplanation(e.target.value)}
                  placeholder="Em có thể ghi các bước giải tự luận hoặc nêu phần em còn phân vân để AI và Thầy/Cô góp ý sát nhất..."
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Nộp bài &amp; Chấm điểm</span>
                </button>
              </div>
            </form>
          ) : (
            /* Class Header + 4 Internal Tabs */
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {activeClassSummary.name}
                  </h2>
                  <div className="text-xs text-slate-500">
                    {activeClassSummary.academicYear} · {activeClassSummary.semester} · GV:{" "}
                    {activeClassSummary.teacherName}
                  </div>
                </div>

                {activeClassSummary.code && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(activeClassSummary.code)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 font-mono text-xs font-extrabold text-blue-800 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Mã mời: {activeClassSummary.code}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1 text-xs">
                {[
                  { id: "assignments", label: `Bài giao (${visibleAssignments.length})` },
                  { id: "submissions", label: `Bài nộp & Chấm điểm (${classSubmissions.length})` },
                  { id: "roster", label: `Danh sách & Phụ huynh (${roster.length})` },
                  { id: "discussions", label: `Trao đổi 2 chiều (${discussions.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id as typeof subTab)}
                    className={`rounded-lg px-3 py-1.5 font-bold transition cursor-pointer ${
                      subTab === t.id
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* SUBTAB 1: ASSIGNMENTS */}
              {subTab === "assignments" && (
                <div className="space-y-3">
                  {isClassTeacher && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setShowQuickAssign((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-indigo-800 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Giao đề nhanh cho lớp</span>
                      </button>
                    </div>
                  )}

                  {showQuickAssign && isClassTeacher && (
                    <form
                      onSubmit={handleQuickCreateAssignment}
                      className="grid gap-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 sm:grid-cols-12 text-xs items-end"
                    >
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Tên bài giao
                        </label>
                        <input
                          value={quickAssignTitle}
                          onChange={(e) => setQuickAssignTitle(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Nhóm học sinh
                        </label>
                        <select
                          value={quickAssignTarget}
                          onChange={(e) =>
                            setQuickAssignTarget(e.target.value as "all" | TargetStudentGroup)
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                        >
                          <option value="all">Toàn lớp</option>
                          <option value="Chính khóa">Chính khóa</option>
                          <option value="Bù lỗ hổng">Bù lỗ hổng</option>
                          <option value="Bứt phá 9+">Bứt phá 9+</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Số câu
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={20}
                          value={quickAssignCount}
                          onChange={(e) => setQuickAssignCount(Number(e.target.value) || 5)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <button
                          type="submit"
                          className="w-full rounded-xl bg-indigo-700 py-2 font-extrabold text-white cursor-pointer"
                        >
                          Phát hành
                        </button>
                      </div>
                    </form>
                  )}

                  {visibleAssignments.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      Lớp học chưa có bài giao nào phù hợp với nhóm của bạn.
                    </div>
                  ) : (
                    visibleAssignments.map((asg) => (
                      <div
                        key={asg.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-800">
                              Nhóm: {asg.targetGroup === "all" ? "Cả lớp" : asg.targetGroup}
                            </span>
                            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                              {asg.questionIds.length} câu · {asg.durationMinutes} phút
                            </span>
                            {asg.dueDate && (
                              <span className="text-[11px] text-slate-500">Hạn: {asg.dueDate}</span>
                            )}
                          </div>
                          <div className="text-sm font-extrabold text-slate-900">{asg.title}</div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveAssignment(asg)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>{isClassTeacher ? "Xem / Làm thử" : "Làm bài ngay"}</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SUBTAB 2: HYBRID SUBMISSIONS & GRADING */}
              {subTab === "submissions" && (
                <div className="space-y-3">
                  {isClassTeacher && pendingGradingQueue.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 px-4 py-2.5 text-xs">
                      <div className="font-bold text-amber-900 dark:text-amber-200">
                        Hàng đợi cần chấm: <span className="font-mono font-extrabold">{pendingGradingQueue.length}</span> bài (ưu tiên bài học sinh gửi yêu cầu)
                      </div>
                      <button
                        type="button"
                        onClick={() => setBatchGradingMode((v) => !v)}
                        className={`rounded-lg px-3 py-1.5 font-extrabold transition cursor-pointer ${
                          batchGradingMode
                            ? "bg-slate-900 text-white"
                            : "bg-amber-600 text-white hover:bg-amber-700"
                        }`}
                      >
                        {batchGradingMode ? "Xem toàn bộ danh sách" : "Bật Chấm liên hoàn →"}
                      </button>
                    </div>
                  )}

                  {classSubmissions.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      Chưa có bài nộp nào trong lớp học này.
                    </div>
                  ) : batchGradingMode && isClassTeacher && pendingGradingQueue.length === 0 ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center text-xs font-bold text-emerald-800 space-y-2">
                      <div>Thầy/Cô đã chấm xong toàn bộ bài nộp trong hàng đợi!</div>
                      <button
                        type="button"
                        onClick={() => setBatchGradingMode(false)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-white cursor-pointer"
                      >
                        Quay lại danh sách đầy đủ
                      </button>
                    </div>
                  ) : (
                    (batchGradingMode && isClassTeacher
                      ? [pendingGradingQueue[0]]
                      : classSubmissions
                    ).map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-slate-200 p-4 text-xs space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-extrabold text-sm text-slate-900">
                              {sub.title} — <span className="text-blue-700">{sub.studentName}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Đúng {sub.correctCount}/{sub.totalQuestions} câu · Điểm máy:{" "}
                              <strong className="font-mono text-slate-800">
                                {sub.autoScore10}/10
                              </strong>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {sub.aiGradingStatus === "completed" && (
                              <span className="rounded bg-indigo-100 px-2 py-1 font-mono text-[11px] font-bold text-indigo-800">
                                AI: {sub.aiScore10}/10
                              </span>
                            )}
                            {sub.teacherReviewStatus === "requested" && (
                              <span className="rounded bg-amber-100 px-2 py-1 text-[11px] font-extrabold text-amber-800">
                                Đang chờ Thầy chấm
                              </span>
                            )}
                            {sub.teacherReviewStatus === "graded" && (
                              <span className="rounded bg-emerald-100 px-2.5 py-1 font-mono text-[11px] font-extrabold text-emerald-800">
                                Điểm chính thức Thầy chốt: {sub.teacherScore10}/10
                              </span>
                            )}
                          </div>
                        </div>

                        {sub.essayExplanation && (
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700">
                            <div className="font-bold text-slate-900 mb-1">
                              Giải thích tự luận của học sinh:
                            </div>
                            <div className="whitespace-pre-line">{sub.essayExplanation}</div>
                          </div>
                        )}

                        {sub.aiFeedback && (
                          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-slate-800 space-y-1">
                            <div className="font-extrabold text-indigo-900 flex items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>Nhận xét của AI (theo Kho Đáp án Chuẩn Thầy duyệt):</span>
                            </div>
                            <div className="leading-relaxed">
                              <MathRenderer text={sub.aiFeedback} />
                            </div>
                          </div>
                        )}

                        {sub.teacherFeedback && (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-emerald-950">
                            <div className="font-extrabold mb-0.5">
                              Đánh giá chính thức của Giáo viên:
                            </div>
                            <p>{sub.teacherFeedback}</p>
                          </div>
                        )}

                        {/* Student Actions (if not terminally graded) */}
                        {sub.studentId === uid && sub.teacherReviewStatus !== "graded" && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={aiGradingId === sub.id}
                              onClick={() => handleRequestAiGrading(sub)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 font-bold text-white hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
                            >
                              <Bot className="h-3.5 w-3.5" />
                              <span>
                                {aiGradingId === sub.id
                                  ? "AI đang chấm..."
                                  : "Nhờ AI Chấm theo Đáp án Chuẩn"}
                              </span>
                            </button>
                            {sub.teacherReviewStatus === "none" && (
                              <button
                                type="button"
                                onClick={() => handleRequestTeacherOfficialGrade(sub.id)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                              >
                                <ClipboardCheck className="h-3.5 w-3.5" />
                                <span>Gửi Thầy chấm chính thức</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Teacher Official Grading Bar */}
                        {isClassTeacher && sub.teacherReviewStatus !== "graded" && (
                          <div className="grid gap-2 sm:grid-cols-12 items-center border-t border-slate-100 pt-3">
                            <div className="sm:col-span-3">
                              <input
                                type="number"
                                step="0.25"
                                min={0}
                                max={10}
                                value={
                                  teacherScoreDraft[sub.id] ??
                                  String(sub.aiScore10 ?? sub.autoScore10)
                                }
                                onChange={(e) =>
                                  setTeacherScoreDraft((prev) => ({
                                    ...prev,
                                    [sub.id]: e.target.value,
                                  }))
                                }
                                placeholder="Điểm /10"
                                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono font-bold"
                              />
                            </div>
                            <div className="sm:col-span-6">
                              <input
                                value={teacherFeedbackDraft[sub.id] ?? ""}
                                onChange={(e) =>
                                  setTeacherFeedbackDraft((prev) => ({
                                    ...prev,
                                    [sub.id]: e.target.value,
                                  }))
                                }
                                placeholder="Nhận xét chính thức gửi học sinh..."
                                className="w-full rounded-xl border border-slate-300 px-3 py-1.5"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <button
                                type="button"
                                onClick={() => handleTeacherFinalizeGrade(sub)}
                                className="w-full rounded-xl bg-emerald-600 py-1.5 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                Chốt điểm
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SUBTAB 3: ROSTER & PARENT CONTACTS + REPORT DISPATCH */}
              {subTab === "roster" && (
                <div className="space-y-3">
                  {isClassTeacher && roster.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-slate-800/70 px-4 py-2.5 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Phát hành phiếu báo cáo tuần cho toàn bộ <strong className="font-mono">{roster.length}</strong> học sinh lớp {activeClassSummary.name}
                      </span>
                      <button
                        type="button"
                        disabled={batchReportBusy}
                        onClick={handleBatchWeeklyReports}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>{batchReportBusy ? "Đang tạo hàng loạt..." : "Tạo nhanh Báo cáo Cả lớp"}</span>
                      </button>
                    </div>
                  )}

                  {isClassTeacher &&
                    activeClassReports.some((r) => (reportRepliesMap[r.id] || []).length > 0) && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/30 p-3.5 space-y-2 text-xs">
                        <div className="font-extrabold text-emerald-900 dark:text-emerald-300">
                          Phản hồi mới từ Phụ huynh
                        </div>
                        {activeClassReports.map((rep) =>
                          (reportRepliesMap[rep.id] || []).map((reply) => (
                            <div
                              key={reply.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5"
                            >
                              <div>
                                <div className="font-bold text-slate-900 dark:text-slate-100">
                                  {reply.parentName} (HS: {rep.studentName})
                                </div>
                                <div className="text-slate-700 dark:text-slate-300 mt-0.5">
                                  {reply.message}
                                </div>
                              </div>
                              {reply.acknowledgedByTeacher ? (
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  ✓ Đã tiếp nhận
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => acknowledgeParentReportReply(rep.id, reply.id)}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  Đánh dấu đã đọc
                                </button>
                              )}
                            </div>
                          )),
                        )}
                      </div>
                    )}

                  {roster.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      Chưa có học sinh nào tham gia lớp. Hãy chia sẻ mã lớp{" "}
                      <strong className="font-mono text-blue-700">{activeClassSummary.code}</strong>{" "}
                      cho học sinh!
                    </div>
                  ) : (
                    roster.map((m) => {
                      const isEditing = editingMemberId === m.studentId;
                      return (
                        <div
                          key={m.studentId}
                          className="rounded-xl border border-slate-200 p-4 text-xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-extrabold text-sm text-slate-900">
                                {m.studentName}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                <span className="rounded bg-blue-50 px-2 py-0.5 font-bold text-blue-800">
                                  Nhóm: {m.targetGroup}
                                </span>
                                {(isClassTeacher || m.studentId === uid) && (
                                  <>
                                    {m.parentEmail && <span>Email PH: {m.parentEmail}</span>}
                                    {m.parentZalo && <span>· Zalo: {m.parentZalo}</span>}
                                    {m.parentMessenger && <span>· m.me/{m.parentMessenger}</span>}
                                  </>
                                )}
                              </div>
                            </div>

                            {isClassTeacher && (
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingMemberId(null);
                                    } else {
                                      setEditingMemberId(m.studentId);
                                      setMemberDraft({
                                        targetGroup: m.targetGroup,
                                        parentEmail: m.parentEmail || "",
                                        parentZalo: m.parentZalo || "",
                                        parentMessenger: m.parentMessenger || "",
                                      });
                                    }
                                  }}
                                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  {isEditing ? "Đóng" : "Phân nhóm / Sửa liên hệ"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenReportModal(m)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                  <span>Gửi Báo cáo Phụ huynh</span>
                                </button>
                              </div>
                            )}
                          </div>

                          {isEditing && isClassTeacher && (
                            <div className="grid gap-2 sm:grid-cols-12 border-t border-slate-100 pt-2.5">
                              <select
                                value={memberDraft.targetGroup}
                                onChange={(e) =>
                                  setMemberDraft({
                                    ...memberDraft,
                                    targetGroup: e.target.value as TargetStudentGroup,
                                  })
                                }
                                className="sm:col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 font-semibold"
                              >
                                <option value="Chính khóa">Chính khóa</option>
                                <option value="Bù lỗ hổng">Bù lỗ hổng</option>
                                <option value="Bứt phá 9+">Bứt phá 9+</option>
                              </select>
                              <input
                                value={memberDraft.parentEmail}
                                onChange={(e) =>
                                  setMemberDraft({ ...memberDraft, parentEmail: e.target.value })
                                }
                                placeholder="Email phụ huynh"
                                className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5"
                              />
                              <input
                                value={memberDraft.parentZalo}
                                onChange={(e) =>
                                  setMemberDraft({ ...memberDraft, parentZalo: e.target.value })
                                }
                                placeholder="SĐT / Zalo"
                                className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                              />
                              <input
                                value={memberDraft.parentMessenger}
                                onChange={(e) =>
                                  setMemberDraft({
                                    ...memberDraft,
                                    parentMessenger: e.target.value,
                                  })
                                }
                                placeholder="Messenger ID"
                                className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateRosterMemberByTeacher(activeClassId, m.studentId, {
                                    studentName: m.studentName,
                                    ...memberDraft,
                                  });
                                  setEditingMemberId(null);
                                }}
                                className="sm:col-span-2 rounded-lg bg-emerald-600 py-1.5 font-bold text-white cursor-pointer"
                              >
                                Lưu
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* SUBTAB 4: 2-WAY CLASSROOM DISCUSSIONS */}
              {subTab === "discussions" && (
                <div className="space-y-4">
                  <form onSubmit={handlePostDiscussion} className="space-y-2 text-xs">
                    <MathToolbar
                      compact
                      value={discussionInput}
                      onInsert={(nextVal) => setDiscussionInput(nextVal)}
                    />
                    <textarea
                      rows={2}
                      value={discussionInput}
                      onChange={(e) => setDiscussionInput(e.target.value)}
                      placeholder="Đặt câu hỏi thảo luận bài học hoặc thông báo cho cả lớp (hỗ trợ LaTeX $...$)..."
                      className="w-full rounded-xl border border-slate-300 p-3"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {!isClassTeacher ? (
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={discussionAnonymous}
                            onChange={(e) => setDiscussionAnonymous(e.target.checked)}
                            className="h-3.5 w-3.5 accent-blue-700"
                          />
                          <span>Đăng câu hỏi ẩn danh để tự tin trao đổi</span>
                        </label>
                      ) : (
                        <span className="text-[11px] font-bold text-indigo-700">
                          Đăng với tư cách Giáo viên phụ trách
                        </span>
                      )}
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Gửi lên lớp</span>
                      </button>
                    </div>
                  </form>

                  <div className="space-y-3">
                    {discussions.map((d) => {
                      const replies = repliesMap[d.id];
                      return (
                        <div
                          key={d.id}
                          className="rounded-xl border border-slate-200 p-4 text-xs space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-slate-900">{d.authorAlias}</span>
                            <button
                              type="button"
                              onClick={() => handleLoadReplies(d.id)}
                              className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                            >
                              {replies ? `Phản hồi (${replies.length})` : "Xem & Trả lời"}
                            </button>
                          </div>
                          <div className="text-slate-800 leading-relaxed">
                            <MathRenderer text={d.content} />
                          </div>

                          {replies && (
                            <div className="space-y-2 border-t border-slate-100 pt-2.5 pl-3">
                              {replies.map((r) => (
                                <div key={r.id} className="rounded-lg bg-slate-50 p-2.5">
                                  <span
                                    className={`font-extrabold ${
                                      r.isTeacher ? "text-blue-700" : "text-slate-900"
                                    }`}
                                  >
                                    {r.authorName}
                                    {r.isTeacher ? " (Giáo viên)" : ""}:{" "}
                                  </span>
                                  <MathRenderer text={r.content} />
                                </div>
                              ))}
                              <div className="flex gap-2">
                                <input
                                  value={replyDrafts[d.id] || ""}
                                  onChange={(e) =>
                                    setReplyDrafts((prev) => ({ ...prev, [d.id]: e.target.value }))
                                  }
                                  placeholder="Viết phản hồi..."
                                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSendReply(d.id)}
                                  className="rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white cursor-pointer"
                                >
                                  Gửi
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Parent Report Modal */}
      {reportTargetMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Phiếu Báo Cáo Phụ Huynh — {reportTargetMember.studentName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Gửi trực tiếp qua Email, Zalo hoặc Messenger kèm liên kết phiếu online
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportTargetMember(null)}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            {!dispatchResult ? (
              <form onSubmit={handleCreateAndDispatchReport} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Điểm mạnh nổi bật</label>
                  <input
                    value={reportStrengths}
                    onChange={(e) => setReportStrengths(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Kiến thức cần rèn thêm
                  </label>
                  <input
                    value={reportWeaknesses}
                    onChange={(e) => setReportWeaknesses(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Nhận xét chi tiết của Giáo viên
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reportComment}
                    onChange={(e) => setReportComment(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-3"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-blue-700 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                >
                  Tạo Phiếu &amp; Khởi tạo Kênh Gửi Phụ Huynh
                </button>
              </form>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-bold text-emerald-900">
                  {dispatchResult.emailDispatched
                    ? "Đã tự động gửi Email qua hệ thống tới phụ huynh!"
                    : "Phiếu báo cáo đã sẵn sàng! Chọn kênh bên dưới để gửi tới Phụ huynh ngay:"}
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <a
                    href={dispatchResult.mailtoUrl}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-extrabold text-slate-800 hover:bg-slate-50"
                  >
                    <Mail className="h-4 w-4 text-rose-600" />
                    <span>Gửi qua Email ({reportTargetMember.parentEmail || "Chọn người nhận"})</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleCopyChannelText("zalo", dispatchResult.zaloMessage)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2.5 font-extrabold text-white hover:bg-sky-700 cursor-pointer"
                  >
                    {copiedChannel === "zalo" ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <MessageCircle className="h-4 w-4" />
                    )}
                    <span>
                      {copiedChannel === "zalo"
                        ? "Đã chép tin nhắn Zalo!"
                        : `Chép tin nhắn gửi Zalo ${reportTargetMember.parentZalo ? `(${reportTargetMember.parentZalo})` : ""}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleCopyChannelText("messenger", dispatchResult.messengerMessage)
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 font-extrabold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    {copiedChannel === "messenger" ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <MessageSquare className="h-4 w-4" />
                    )}
                    <span>
                      {copiedChannel === "messenger"
                        ? "Đã chép tin nhắn Messenger!"
                        : "Chép tin nhắn gửi Messenger"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewReport(dispatchResult.reportId)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2.5 font-extrabold text-blue-800 hover:bg-blue-100 cursor-pointer"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Xem trước Phiếu online</span>
                  </button>
                </div>

                {reportTargetMember.parentMessenger && (
                  <a
                    href={`https://m.me/${encodeURIComponent(reportTargetMember.parentMessenger)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-center text-[11px] font-bold text-indigo-700 underline"
                  >
                    Mở khung chat Messenger của Phụ huynh (m.me/{reportTargetMember.parentMessenger}) →
                  </a>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 whitespace-pre-line">
                  {dispatchResult.zaloMessage}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
