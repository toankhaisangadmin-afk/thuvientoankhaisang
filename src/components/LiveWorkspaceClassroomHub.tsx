import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderUp,
  GraduationCap,
  Presentation,
  Radio,
  RefreshCw,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  checkinLiveSessionAttendance,
  deleteLiveClassroomSession,
  fetchLiveSessions,
  saveLiveClassroomSession,
} from "../adapters/cloudflareEdgeClient";
import { isSafeMeetingUrl } from "../core/edu-engines";
import type { LiveClassroomSession, LiveSessionProvider } from "../core/edu-types";
import {
  connectGoogleWorkspacePopup,
  getWorkspaceAccessToken,
} from "../lib/firebase";
import {
  createGoogleCalendarSessionEvent,
  createGoogleClassroomCourseWork,
  createGoogleDocReport,
  createGoogleFormQuiz,
  createGoogleMeetSpace,
  createGoogleSlidesLesson,
  exportRowsToGoogleSheets,
  listGoogleClassroomCourses,
  listGoogleClassroomCourseWork,
  listGoogleFormResponses,
  listRecentWorkspaceFiles,
  postGoogleClassroomAnnouncement,
  readGoogleDocSummary,
  saveFileToGoogleDrive,
  type GoogleClassroomCourse,
  type WorkspaceDriveFile,
} from "../services/googleWorkspace";

export interface LiveWorkspaceClassroomHubProps {
  tenantId?: string;
  classroomId?: string;
  classroomName?: string;
  canManage: boolean;
  currentUser: {
    uid: string;
    displayName: string;
    studentCode?: string;
  };
  /** Optional tabular data to export directly to Google Sheets */
  sheetsExportData?: {
    spreadsheetTitle: string;
    sheetTitle: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  };
  /** Optional text/HTML/JSON report to back up to Google Drive */
  driveBackupData?: {
    filename: string;
    mimeType: string;
    content: string;
  };
  compact?: boolean;
}

type PendingWorkspaceAction =
  | {
      kind: "create_meet_calendar";
      title: string;
      subjectName: string;
      startIso: string;
      endIso: string;
      isLivestream: boolean;
      attendeeEmails: string[];
    }
  | {
      kind: "export_sheets";
      spreadsheetTitle: string;
      sheetTitle: string;
      headers: string[];
      rows: Array<Array<string | number>>;
    }
  | {
      kind: "save_drive";
      filename: string;
      mimeType: string;
      content: string;
    }
  | {
      kind: "create_doc";
      title: string;
      sections: Array<{ heading: string; body: string }>;
    }
  | {
      kind: "create_slides";
      title: string;
      slides: Array<{ heading: string; bullets: string[] }>;
    }
  | {
      kind: "create_form_quiz";
      title: string;
      description: string;
      questions: Array<{ prompt: string; options: string[]; correctIndex?: number }>;
    }
  | {
      kind: "classroom_coursework";
      courseId: string;
      courseName: string;
      title: string;
      description: string;
      linkUrl?: string;
    }
  | {
      kind: "classroom_announcement";
      courseId: string;
      courseName: string;
      text: string;
      linkUrl?: string;
    };

function defaultStartLocal(): string {
  const d = new Date(Date.now() + 15 * 60 * 1000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultEndLocal(): string {
  const d = new Date(Date.now() + 105 * 60 * 1000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const LiveWorkspaceClassroomHub: React.FC<LiveWorkspaceClassroomHubProps> = ({
  tenantId = "tks-national",
  classroomId = "cls-global-live",
  classroomName = "Phòng Học Trực Tuyến Toán Khai Sáng",
  canManage,
  currentUser,
  sheetsExportData,
  driveBackupData,
  compact = false,
}) => {
  const [sessions, setSessions] = useState<LiveClassroomSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState<boolean>(() =>
    Boolean(getWorkspaceAccessToken()),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
    linkUrl?: string;
    linkLabel?: string;
  } | null>(null);

  // Composer form states
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [provider, setProvider] = useState<LiveSessionProvider>("google_meet");
  const [title, setTitle] = useState("Ôn tập Chuyên đề Trọng tâm & Giải đề trực tiếp");
  const [subjectName, setSubjectName] = useState("Toán học");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [meetingCode, setMeetingCode] = useState("");
  const [passcode, setPasscode] = useState("");
  const [isLivestream, setIsLivestream] = useState(false);
  const [startLocal, setStartLocal] = useState<string>(defaultStartLocal);
  const [endLocal, setEndLocal] = useState<string>(defaultEndLocal);
  const [attendeeEmailsRaw, setAttendeeEmailsRaw] = useState("");

  // Checked-in map for this client session
  const [checkedInSessions, setCheckedInSessions] = useState<Record<string, string>>({});

  // Google Workspace Suite panel (Docs · Slides · Forms · Classroom · Drive)
  const [showSuitePanel, setShowSuitePanel] = useState(false);
  const [suiteTopicTitle, setSuiteTopicTitle] = useState("Chuyên đề Hàm số & Ứng dụng thực tế");
  const [docIdInput, setDocIdInput] = useState("");
  const [docSummary, setDocSummary] = useState<{
    title: string;
    previewText: string;
  } | null>(null);
  const [formIdInput, setFormIdInput] = useState("");
  const [formResponsesSummary, setFormResponsesSummary] = useState<{
    title: string;
    totalResponses: number;
    recentResponses: Array<{
      responseId: string;
      lastSubmittedTime: string;
      totalScore?: number;
    }>;
  } | null>(null);
  const [classroomCourses, setClassroomCourses] = useState<GoogleClassroomCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [courseWorkList, setCourseWorkList] = useState<
    Array<{ id: string; title: string; state?: string; alternateLink?: string }>
  >([]);
  const [classroomPostText, setClassroomPostText] = useState(
    "Nhắc lịch ôn tập trực tuyến & hoàn thành bài luyện tập trên Toán Khai Sáng.",
  );
  const [classroomAttachUrl, setClassroomAttachUrl] = useState("");
  const [driveFiles, setDriveFiles] = useState<WorkspaceDriveFile[]>([]);

  // Mandatory explicit confirmation dialog before any Google Workspace write/create action
  const [pendingAction, setPendingAction] = useState<PendingWorkspaceAction | null>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const list = await fetchLiveSessions({ tenantId, classroomId });
      setSessions(list);
    } catch {
      // Keep current list on transient fetch error
    } finally {
      setLoadingSessions(false);
    }
  }, [tenantId, classroomId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleConnectWorkspace = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await connectGoogleWorkspacePopup();
      setHasWorkspaceToken(true);
      setNotice({
        type: "ok",
        text: "Đã kết nối phiên Google Workspace (Meet · Calendar · Drive · Sheets · Docs · Slides · Forms · Classroom) an toàn trong bộ nhớ tạm.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Chưa kết nối được Google Workspace.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveManualZoomOrLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!title.trim()) {
      setNotice({ type: "err", text: "Vui lòng nhập tiêu đề buổi học." });
      return;
    }

    if (provider === "google_meet" && !meetingUrl.trim()) {
      // Trigger explicit confirmation dialog to create Google Meet + Calendar event
      const emails = attendeeEmailsRaw
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter((x) => x.includes("@"));
      setPendingAction({
        kind: "create_meet_calendar",
        title: title.trim(),
        subjectName: subjectName.trim() || "Toán học",
        startIso: new Date(startLocal).toISOString(),
        endIso: new Date(endLocal).toISOString(),
        isLivestream,
        attendeeEmails: emails,
      });
      return;
    }

    if (!isSafeMeetingUrl(meetingUrl)) {
      setNotice({
        type: "err",
        text: "URL phòng học/livestream phải bắt đầu bằng https:// hợp lệ (VD: https://zoom.us/j/... hoặc https://meet.google.com/...).",
      });
      return;
    }

    setBusy(true);
    try {
      const saved = await saveLiveClassroomSession({
        tenantId,
        classroomId,
        classroomName,
        title: title.trim(),
        subjectName: subjectName.trim() || "Toán học",
        teacherUid: currentUser.uid,
        teacherName: currentUser.displayName,
        provider,
        meetingUrl: meetingUrl.trim(),
        meetingCode: meetingCode.trim() || undefined,
        passcode: passcode.trim() || undefined,
        isLivestream,
        scheduledStart: new Date(startLocal).toISOString(),
        scheduledEnd: new Date(endLocal).toISOString(),
      });
      setSessions((prev) => [saved, ...prev]);
      setShowCreateForm(false);
      setMeetingUrl("");
      setMeetingCode("");
      setPasscode("");
      setNotice({
        type: "ok",
        text: `Đã lưu phòng học "${saved.title}" lên Cloudflare Edge.`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể lưu lịch học trực tuyến.",
      });
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmedWorkspaceAction = async () => {
    if (!pendingAction) return;
    setBusy(true);
    setNotice(null);
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        const res = await connectGoogleWorkspacePopup();
        token = res.accessToken;
        setHasWorkspaceToken(true);
      }

      if (pendingAction.kind === "create_meet_calendar") {
        const meet = await createGoogleMeetSpace(token);
        const cal = await createGoogleCalendarSessionEvent(
          {
            summary: `[Toán Khai Sáng] ${pendingAction.title}`,
            description: `Lớp: ${classroomName}\nMôn: ${pendingAction.subjectName}\nGiáo viên: ${currentUser.displayName}`,
            startIso: pendingAction.startIso,
            endIso: pendingAction.endIso,
            meetingUrl: meet.meetingUri,
            createAutoMeet: false,
            attendeeEmails: pendingAction.attendeeEmails,
          },
          token,
        );

        const saved = await saveLiveClassroomSession({
          tenantId,
          classroomId,
          classroomName,
          title: pendingAction.title,
          subjectName: pendingAction.subjectName,
          teacherUid: currentUser.uid,
          teacherName: currentUser.displayName,
          provider: "google_meet",
          meetingUrl: meet.meetingUri,
          meetingCode: meet.meetingCode,
          calendarEventId: cal.eventId,
          isLivestream: pendingAction.isLivestream,
          scheduledStart: pendingAction.startIso,
          scheduledEnd: pendingAction.endIso,
        });

        setSessions((prev) => [saved, ...prev]);
        setShowCreateForm(false);
        setNotice({
          type: "ok",
          text: `Đã khởi tạo phòng Google Meet (${meet.meetingCode || "sẵn sàng"}) và đồng bộ Google Calendar!`,
          linkUrl: cal.htmlLink || meet.meetingUri,
          linkLabel: "Mở sự kiện trên Calendar",
        });
      } else if (pendingAction.kind === "export_sheets") {
        const res = await exportRowsToGoogleSheets(
          {
            spreadsheetTitle: pendingAction.spreadsheetTitle,
            sheetTitle: pendingAction.sheetTitle,
            headers: pendingAction.headers,
            rows: pendingAction.rows,
          },
          token,
        );
        setNotice({
          type: "ok",
          text: `Đã xuất ${pendingAction.rows.length} dòng dữ liệu sang Google Sheets!`,
          linkUrl: res.spreadsheetUrl,
          linkLabel: "Mở Google Sheets",
        });
      } else if (pendingAction.kind === "save_drive") {
        const res = await saveFileToGoogleDrive(
          {
            filename: pendingAction.filename,
            mimeType: pendingAction.mimeType,
            content: pendingAction.content,
          },
          token,
        );
        setNotice({
          type: "ok",
          text: `Đã sao lưu tệp "${pendingAction.filename}" lên Google Drive của bạn!`,
          linkUrl: res.webViewLink,
          linkLabel: "Xem trên Google Drive",
        });
      } else if (pendingAction.kind === "create_doc") {
        const res = await createGoogleDocReport(
          {
            title: pendingAction.title,
            sections: pendingAction.sections,
          },
          token,
        );
        setDocIdInput(res.documentId);
        setNotice({
          type: "ok",
          text: `Đã tạo tài liệu Google Docs "${pendingAction.title}"!`,
          linkUrl: res.documentUrl,
          linkLabel: "Mở Google Docs",
        });
      } else if (pendingAction.kind === "create_slides") {
        const res = await createGoogleSlidesLesson(
          {
            title: pendingAction.title,
            slides: pendingAction.slides,
          },
          token,
        );
        setNotice({
          type: "ok",
          text: `Đã tạo bộ bài giảng Google Slides "${pendingAction.title}"!`,
          linkUrl: res.presentationUrl,
          linkLabel: "Mở Google Slides",
        });
      } else if (pendingAction.kind === "create_form_quiz") {
        const res = await createGoogleFormQuiz(
          {
            title: pendingAction.title,
            description: pendingAction.description,
            isQuiz: true,
            questions: pendingAction.questions,
          },
          token,
        );
        setFormIdInput(res.formId);
        setClassroomAttachUrl(res.responderUri);
        setNotice({
          type: "ok",
          text: `Đã tạo bài kiểm tra trắc nghiệm Google Forms "${pendingAction.title}"!`,
          linkUrl: res.editUrl,
          linkLabel: "Mở Google Forms",
        });
      } else if (pendingAction.kind === "classroom_coursework") {
        const res = await createGoogleClassroomCourseWork(
          {
            courseId: pendingAction.courseId,
            title: pendingAction.title,
            description: pendingAction.description,
            linkUrl: pendingAction.linkUrl,
            maxPoints: 10,
          },
          token,
        );
        setNotice({
          type: "ok",
          text: `Đã giao bài tập "${pendingAction.title}" lên lớp "${pendingAction.courseName}" trên Google Classroom!`,
          linkUrl: res.alternateLink,
          linkLabel: "Mở trên Google Classroom",
        });
      } else if (pendingAction.kind === "classroom_announcement") {
        const res = await postGoogleClassroomAnnouncement(
          {
            courseId: pendingAction.courseId,
            text: pendingAction.text,
            linkUrl: pendingAction.linkUrl,
            linkTitle: "Tham gia buổi học Toán Khai Sáng",
          },
          token,
        );
        setNotice({
          type: "ok",
          text: `Đã đăng thông báo lên bảng tin lớp "${pendingAction.courseName}" trên Google Classroom!`,
          linkUrl: res.alternateLink,
          linkLabel: "Xem trên Google Classroom",
        });
      }
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Thao tác Google Workspace chưa thành công.",
      });
    } finally {
      setPendingAction(null);
      setBusy(false);
    }
  };

  const ensureWorkspaceToken = async (): Promise<string> => {
    let token = getWorkspaceAccessToken();
    if (!token) {
      const res = await connectGoogleWorkspacePopup();
      token = res.accessToken;
      setHasWorkspaceToken(true);
    }
    return token;
  };

  const handleLoadClassroomCourses = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const token = await ensureWorkspaceToken();
      const courses = await listGoogleClassroomCourses(token);
      setClassroomCourses(courses);
      if (courses.length > 0 && !selectedCourseId) {
        setSelectedCourseId(courses[0].id);
        const work = await listGoogleClassroomCourseWork(courses[0].id, token).catch(() => []);
        setCourseWorkList(work);
      }
      setNotice({
        type: "ok",
        text:
          courses.length > 0
            ? `Đã đồng bộ ${courses.length} lớp học từ Google Classroom.`
            : "Tài khoản này chưa có lớp học nào trên Google Classroom.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tải lớp từ Google Classroom.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadCourseWork = async (courseId: string) => {
    setSelectedCourseId(courseId);
    if (!courseId) return;
    setBusy(true);
    try {
      const token = await ensureWorkspaceToken();
      const work = await listGoogleClassroomCourseWork(courseId, token);
      setCourseWorkList(work);
    } catch {
      setCourseWorkList([]);
    } finally {
      setBusy(false);
    }
  };

  const handleReadDocPreview = async () => {
    if (!docIdInput.trim()) {
      setNotice({ type: "err", text: "Vui lòng nhập Document ID của Google Docs." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const token = await ensureWorkspaceToken();
      const summary = await readGoogleDocSummary(docIdInput, token);
      setDocSummary({ title: summary.title, previewText: summary.previewText });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể đọc Google Doc.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFetchFormResponses = async () => {
    if (!formIdInput.trim()) {
      setNotice({ type: "err", text: "Vui lòng nhập Form ID của Google Forms." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const token = await ensureWorkspaceToken();
      const res = await listGoogleFormResponses(formIdInput, token);
      setFormResponsesSummary(res);
      setNotice({
        type: "ok",
        text: `Đã tải ${res.totalResponses} phản hồi từ biểu mẫu "${res.title}".`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể đọc phản hồi Google Forms.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadDriveFiles = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const token = await ensureWorkspaceToken();
      const files = await listRecentWorkspaceFiles(token);
      setDriveFiles(files);
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tải danh sách tệp Drive.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckInSession = async (session: LiveClassroomSession) => {
    try {
      const res = await checkinLiveSessionAttendance(session.id, {
        studentId: currentUser.uid,
        studentName: currentUser.displayName,
        studentCode: currentUser.studentCode,
      });
      setCheckedInSessions((prev) => ({ ...prev, [session.id]: res.checkedInAt }));
      setSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, attendeeCount: res.attendeeCount } : s)),
      );
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể ghi nhận điểm danh.",
      });
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteLiveClassroomSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể xóa phòng học.",
      });
    }
  };

  return (
    <section
      className={`rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ${
        compact ? "p-4 space-y-3" : "p-5 space-y-4"
      }`}
    >
      {/* Top Bar: Title + Google Workspace Connect + Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400">
            <Video className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              Lớp Học Trực Tuyến (Google Meet · Zoom · Livestream) &amp; Workspace
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {classroomName} · Đồng bộ Calendar, Classroom, Google Docs/Slides/Forms, Sheets &amp; Drive
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasWorkspaceToken ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleConnectWorkspace}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>Kết nối Google Workspace</span>
            </button>
          ) : (
            <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Workspace đã sẵn sàng</span>
            </span>
          )}

          {canManage && sheetsExportData && sheetsExportData.rows.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setPendingAction({
                  kind: "export_sheets",
                  ...sheetsExportData,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Xuất Google Sheets</span>
            </button>
          )}

          {canManage && driveBackupData && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setPendingAction({
                  kind: "save_drive",
                  ...driveBackupData,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200 hover:bg-indigo-100 cursor-pointer"
            >
              <FolderUp className="h-4 w-4" />
              <span>Lưu Google Drive</span>
            </button>
          )}

          {canManage && (
            <button
              type="button"
              onClick={() => setShowSuitePanel((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs font-extrabold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
            >
              <GraduationCap className="h-4 w-4" />
              <span>{showSuitePanel ? "Thu gọn Docs·Slides·Forms·Classroom" : "Docs · Slides · Forms · Classroom"}</span>
            </button>
          )}

          {canManage && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Calendar className="h-4 w-4" />
              <span>{showCreateForm ? "Đóng biểu mẫu" : "Mở phòng Meet / Zoom"}</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            notice.type === "ok"
              ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200"
              : "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200"
          }`}
        >
          <span>{notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.linkUrl && (
              <a
                href={notice.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline text-blue-700 dark:text-blue-300"
              >
                <span>{notice.linkLabel || "Mở liên kết"}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Teacher/Admin Live Session Composer */}
      {canManage && showCreateForm && (
        <form
          onSubmit={handleSaveManualZoomOrLive}
          className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-slate-800/70 p-4 space-y-3 text-xs"
        >
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Tiêu đề buổi học / Livestream
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Tổng ôn Khảo sát hàm số & Đề minh họa"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Nền tảng trực tuyến
              </label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as LiveSessionProvider)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-bold"
              >
                <option value="google_meet">Google Meet + Calendar (Tự động)</option>
                <option value="zoom">Zoom Meeting URL</option>
                <option value="youtube_live">YouTube / Livestream URL</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Môn học / Chủ đề
              </label>
              <input
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Bắt đầu
              </label>
              <input
                type="datetime-local"
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Kết thúc dự kiến
              </label>
              <input
                type="datetime-local"
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
              />
            </div>
            <div className="sm:col-span-4 flex items-end">
              <label className="inline-flex min-h-[38px] items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isLivestream}
                  onChange={(e) => setIsLivestream(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                <span>Đánh dấu là Buổi Livestream Phát sóng</span>
              </label>
            </div>
          </div>

          {provider === "google_meet" ? (
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Link Google Meet có sẵn (Để trống để hệ thống tự tạo qua Workspace API)
                </label>
                <input
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder="https://meet.google.com/xxx-yyyy-zzz (tùy chọn)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-6">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Email khách mời Calendar (phân tách bằng dấu phẩy, tùy chọn)
                </label>
                <input
                  value={attendeeEmailsRaw}
                  onChange={(e) => setAttendeeEmailsRaw(e.target.value)}
                  placeholder="hocsinh@gmail.com, phuhuynh@gmail.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {provider === "zoom" ? "Zoom Meeting URL (https://...)" : "Livestream URL (https://...)"}
                </label>
                <input
                  required
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder={
                    provider === "zoom"
                      ? "https://us02web.zoom.us/j/9876543210"
                      : "https://www.youtube.com/live/..."
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Meeting ID (tùy chọn)
                </label>
                <input
                  value={meetingCode}
                  onChange={(e) => setMeetingCode(e.target.value)}
                  placeholder="987 654 3210"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Passcode (lưu bảo mật)
                </label>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="••••••"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] rounded-xl bg-blue-700 px-5 py-2 font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {provider === "google_meet" && !meetingUrl.trim()
                ? "Tạo Meet + Lịch Calendar"
                : "Lưu Phòng Học Trực Tuyến"}
            </button>
          </div>
        </form>
      )}

      {/* Sessions Grid */}
      {loadingSessions && sessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 text-center text-xs text-slate-500">
          Đang tải danh sách lớp học trực tuyến...
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
          Chưa có buổi học Google Meet / Zoom / Livestream nào đang mở.{" "}
          {canManage && "Nhấn 'Mở phòng Meet / Zoom' để khởi tạo ngay."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {sessions.map((s) => {
            const checkedInTime = checkedInSessions[s.id];
            const providerLabel =
              s.provider === "google_meet"
                ? "Google Meet"
                : s.provider === "zoom"
                  ? "Zoom Meeting"
                  : "Livestream";
            const startFormatted = new Date(s.scheduledStart).toLocaleString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
              day: "2-digit",
              month: "2-digit",
            });

            return (
              <div
                key={s.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 text-xs space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded font-extrabold text-[10px] ${
                          s.provider === "google_meet"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : s.provider === "zoom"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {providerLabel}
                      </span>
                      {s.isLivestream && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white font-extrabold text-[10px]">
                          <Radio className="h-3 w-3" />
                          LIVE
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {startFormatted}
                      </span>
                    </div>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSession(s.id)}
                        title="Xóa buổi học"
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {s.title}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    {s.subjectName} · GV: <strong>{s.teacherName}</strong>
                    {s.meetingCode ? ` · Mã: ${s.meetingCode}` : ""}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    <Users className="h-3.5 w-3.5 text-blue-600" />
                    {s.attendeeCount} lượt điểm danh
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCheckInSession(s)}
                      className={`min-h-[36px] rounded-xl px-3 py-1.5 text-[11px] font-extrabold cursor-pointer transition ${
                        checkedInTime
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100"
                      }`}
                    >
                      {checkedInTime ? "✓ Đã điểm danh" : "Điểm danh nhanh"}
                    </button>

                    {isSafeMeetingUrl(s.meetingUrl) && (
                      <a
                        href={s.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (!checkedInTime) {
                            handleCheckInSession(s);
                          }
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-blue-800"
                      >
                        <span>Vào phòng học</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Google Workspace Suite: Docs, Slides, Forms, Classroom & Drive */}
      {showSuitePanel && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-slate-800/60 p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 dark:border-slate-700 pb-2.5">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Xưởng Học Liệu Google Workspace (Docs · Slides · Forms · Classroom)
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Soạn giáo án Docs, tạo slide bài giảng, xuất đề Quiz Google Forms và đồng bộ trực tiếp lên Google Classroom.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleLoadDriveFiles}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Tải tệp Drive gần đây</span>
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-12 items-end">
            <div className="md:col-span-5">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Chủ đề / Tên học liệu khởi tạo
              </label>
              <input
                value={suiteTopicTitle}
                onChange={(e) => setSuiteTopicTitle(e.target.value)}
                placeholder="VD: Chuyên đề Cực trị hàm số Lớp 12"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>

            <div className="md:col-span-7 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setPendingAction({
                    kind: "create_doc",
                    title: `[Giáo án] ${suiteTopicTitle.trim() || classroomName}`,
                    sections: [
                      {
                        heading: "1. Mục tiêu bài học & Chuẩn kiến thức",
                        body: `Lớp: ${classroomName}\nNgười biên soạn: ${currentUser.displayName}\nChủ đề: ${suiteTopicTitle}`,
                      },
                      {
                        heading: "2. Hoạt động khởi động & Ví dụ minh họa",
                        body: "Câu hỏi dẫn dắt tư duy kết nối bài toán thực tế trên hệ thống Toán Khai Sáng.",
                      },
                      {
                        heading: "3. Luyện tập & Giao bài về nhà",
                        body: "Học sinh hoàn thành 5 câu ôn tập giãn cách và đối chiếu lời giải từng bước.",
                      },
                    ],
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <FileText className="h-4 w-4" />
                <span>Tạo Google Docs</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setPendingAction({
                    kind: "create_slides",
                    title: `[Bài giảng] ${suiteTopicTitle.trim() || classroomName}`,
                    slides: [
                      {
                        heading: "Mục tiêu & Trọng tâm kiến thức",
                        bullets: [
                          `Lớp áp dụng: ${classroomName}`,
                          `Chủ đề: ${suiteTopicTitle}`,
                          "Phương pháp giải nhanh và bẫy trắc nghiệm thường gặp",
                        ],
                      },
                      {
                        heading: "Ví dụ minh họa & Thảo luận lớp",
                        bullets: [
                          "Phân tích đề bài qua bảng đa phương tiện",
                          "Kiểm chứng kết quả bằng công cụ tính toán",
                          "Tổng kết quy trình 3 bước",
                        ],
                      },
                      {
                        heading: "Bài tập vận dụng & Dặn dò",
                        bullets: [
                          "Hoàn thành bộ đề luyện trên Toán Khai Sáng / Eureka LMS",
                          "Ghi chú câu sai vào Thư viện Ôn tập giãn cách",
                        ],
                      },
                    ],
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 font-extrabold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Presentation className="h-4 w-4" />
                <span>Tạo Google Slides</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setPendingAction({
                    kind: "create_form_quiz",
                    title: `[Quiz 15p] ${suiteTopicTitle.trim() || classroomName}`,
                    description: `Đề kiểm tra nhanh lớp ${classroomName} — Biên soạn bởi ${currentUser.displayName}.`,
                    questions: [
                      {
                        prompt: `Câu 1 (${suiteTopicTitle}): Giá trị lớn nhất của hàm số y = -x^2 + 4x + 1 trên [0; 3] là bao nhiêu?`,
                        options: ["A. 4", "B. 5", "C. 1", "D. 6"],
                        correctIndex: 1,
                      },
                      {
                        prompt: `Câu 2 (${suiteTopicTitle}): Nghiệm của phương trình 2^x = 16 là:`,
                        options: ["A. x = 2", "B. x = 3", "C. x = 4", "D. x = 8"],
                        correctIndex: 2,
                      },
                      {
                        prompt: "Câu 3: Mức độ tự tin của em sau buổi học hôm nay?",
                        options: [
                          "Rất tự tin làm tốt dạng bài này",
                          "Cần ôn thêm ví dụ vận dụng",
                          "Cần thầy cô/bạn hỗ trợ thêm",
                        ],
                        correctIndex: 0,
                      },
                    ],
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-purple-700 px-3 py-2 font-extrabold text-white hover:bg-purple-800 cursor-pointer"
              >
                <ClipboardList className="h-4 w-4" />
                <span>Tạo Quiz Google Forms</span>
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {/* Docs Reader + Forms Responses */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-blue-600" />
                <span>Đọc Google Docs &amp; Kiểm tra Phản hồi Google Forms</span>
              </div>

              <div className="flex gap-2">
                <input
                  value={docIdInput}
                  onChange={(e) => setDocIdInput(e.target.value)}
                  placeholder="Dán Google Doc ID để đọc tóm tắt..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-mono"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReadDocPreview}
                  className="rounded-xl bg-slate-800 dark:bg-blue-700 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Đọc Doc
                </button>
              </div>
              {docSummary && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2.5 space-y-1">
                  <div className="font-bold text-blue-700 dark:text-blue-300">{docSummary.title}</div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-line line-clamp-4">
                    {docSummary.previewText || "(Tài liệu trống)"}
                  </p>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  value={formIdInput}
                  onChange={(e) => setFormIdInput(e.target.value)}
                  placeholder="Dán Google Form ID để xem bài nộp..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-mono"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFetchFormResponses}
                  className="rounded-xl bg-purple-700 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Xem phản hồi
                </button>
              </div>
              {formResponsesSummary && (
                <div className="rounded-lg bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 p-2.5 space-y-1">
                  <div className="font-bold text-purple-900 dark:text-purple-200">
                    {formResponsesSummary.title} — {formResponsesSummary.totalResponses} lượt nộp
                  </div>
                  {formResponsesSummary.recentResponses.slice(0, 3).map((r) => (
                    <div key={r.responseId} className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                      • {r.responseId.slice(0, 10)}… ·{" "}
                      {r.lastSubmittedTime ? new Date(r.lastSubmittedTime).toLocaleString("vi-VN") : ""}
                      {typeof r.totalScore === "number" ? ` · Điểm: ${r.totalScore}` : ""}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Google Classroom Sync */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <GraduationCap className="h-4 w-4 text-emerald-700" />
                  <span>Kết nối Google Classroom</span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLoadClassroomCourses}
                  className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Tải lớp Classroom
                </button>
              </div>

              {classroomCourses.length > 0 ? (
                <>
                  <select
                    value={selectedCourseId}
                    onChange={(e) => handleLoadCourseWork(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2 font-bold"
                  >
                    {classroomCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.section ? `(${c.section})` : ""}
                      </option>
                    ))}
                  </select>

                  <input
                    value={classroomPostText}
                    onChange={(e) => setClassroomPostText(e.target.value)}
                    placeholder="Nội dung thông báo / mô tả bài tập..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-2.5 py-1.5"
                  />
                  <input
                    value={classroomAttachUrl}
                    onChange={(e) => setClassroomAttachUrl(e.target.value)}
                    placeholder="Link đính kèm (Google Form, Meet hoặc Toán Khai Sáng HTTPS...)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-mono"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || !selectedCourseId}
                      onClick={() => {
                        const course = classroomCourses.find((c) => c.id === selectedCourseId);
                        if (!course) return;
                        setPendingAction({
                          kind: "classroom_coursework",
                          courseId: course.id,
                          courseName: course.name,
                          title: suiteTopicTitle.trim() || "Bài luyện tập Toán Khai Sáng",
                          description: classroomPostText,
                          linkUrl: classroomAttachUrl.trim() || undefined,
                        });
                      }}
                      className="rounded-xl bg-emerald-700 px-3 py-1.5 font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      Giao bài tập Classroom
                    </button>
                    <button
                      type="button"
                      disabled={busy || !selectedCourseId}
                      onClick={() => {
                        const course = classroomCourses.find((c) => c.id === selectedCourseId);
                        if (!course) return;
                        setPendingAction({
                          kind: "classroom_announcement",
                          courseId: course.id,
                          courseName: course.name,
                          text: classroomPostText,
                          linkUrl: classroomAttachUrl.trim() || undefined,
                        });
                      }}
                      className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 font-extrabold text-emerald-900 dark:text-emerald-200 cursor-pointer"
                    >
                      Đăng thông báo lớp
                    </button>
                  </div>

                  {courseWorkList.length > 0 && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 space-y-1 max-h-28 overflow-y-auto">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        Bài tập hiện có trên Classroom ({courseWorkList.length}):
                      </div>
                      {courseWorkList.slice(0, 5).map((cw) => (
                        <div key={cw.id} className="flex items-center justify-between text-[11px]">
                          <span className="truncate font-semibold">{cw.title}</span>
                          {cw.alternateLink && (
                            <a
                              href={cw.alternateLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 underline shrink-0 ml-2"
                            >
                              Mở
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Nhấn <strong>Tải lớp Classroom</strong> để lấy danh sách lớp Google Classroom bạn đang dạy hoặc tham gia, sau đó giao bài tập / đăng lịch Meet trực tiếp.
                </p>
              )}
            </div>
          </div>

          {driveFiles.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2">
              <div className="font-extrabold text-slate-800 dark:text-slate-200">
                Tệp Google Drive gần đây ({driveFiles.length})
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {driveFiles.map((f) => (
                  <a
                    key={f.id}
                    href={f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 hover:border-blue-400"
                  >
                    <span className="truncate font-bold text-slate-800 dark:text-slate-200">
                      {f.name}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mandatory Explicit Confirmation Modal for Google Workspace Actions */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Xác nhận thao tác trên Google Workspace
              </h4>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {pendingAction.kind === "create_meet_calendar" && (
                <>
                  <p>
                    Hệ thống sẽ kết nối tài khoản Google của bạn để tạo mới:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong>1 phòng Google Meet</strong> cho buổi học{" "}
                      <em>{pendingAction.title}</em>
                    </li>
                    <li>
                      <strong>1 sự kiện Google Calendar</strong> vào lúc{" "}
                      {new Date(pendingAction.startIso).toLocaleString("vi-VN")}
                    </li>
                    {pendingAction.attendeeEmails.length > 0 && (
                      <li>
                        Gửi lời mời Calendar tới{" "}
                        <strong>{pendingAction.attendeeEmails.length}</strong> email.
                      </li>
                    )}
                  </ul>
                </>
              )}

              {pendingAction.kind === "export_sheets" && (
                <>
                  <p>Hệ thống sẽ tạo mới một bảng tính trên Google Drive / Sheets của bạn:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Tên file: <strong>{pendingAction.spreadsheetTitle}</strong>
                    </li>
                    <li>
                      Số cột: <strong>{pendingAction.headers.length}</strong> · Số dòng dữ liệu:{" "}
                      <strong>{pendingAction.rows.length}</strong>
                    </li>
                  </ul>
                </>
              )}

              {pendingAction.kind === "save_drive" && (
                <>
                  <p>Hệ thống sẽ tải lên và lưu tệp mới vào Google Drive của bạn:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Tên tệp: <strong>{pendingAction.filename}</strong>
                    </li>
                    <li>
                      Định dạng: <span className="font-mono">{pendingAction.mimeType}</span>
                    </li>
                  </ul>
                </>
              )}

              {pendingAction.kind === "create_doc" && (
                <>
                  <p>Hệ thống sẽ tạo mới một tài liệu <strong>Google Docs</strong> trong Drive của bạn:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Tiêu đề: <strong>{pendingAction.title}</strong>
                    </li>
                    <li>
                      Số mục nội dung: <strong>{pendingAction.sections.length} phần</strong>
                    </li>
                  </ul>
                </>
              )}

              {pendingAction.kind === "create_slides" && (
                <>
                  <p>Hệ thống sẽ tạo mới một bài thuyết trình <strong>Google Slides</strong>:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Tiêu đề: <strong>{pendingAction.title}</strong>
                    </li>
                    <li>
                      Số trang slide nội dung: <strong>{pendingAction.slides.length + 1} slide</strong>
                    </li>
                  </ul>
                </>
              )}

              {pendingAction.kind === "create_form_quiz" && (
                <>
                  <p>Hệ thống sẽ tạo mới một bài kiểm tra trắc nghiệm trên <strong>Google Forms</strong>:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Tiêu đề biểu mẫu: <strong>{pendingAction.title}</strong>
                    </li>
                    <li>
                      Số câu hỏi khởi tạo: <strong>{pendingAction.questions.length} câu</strong> (Bật chế độ Quiz)
                    </li>
                  </ul>
                </>
              )}

              {pendingAction.kind === "classroom_coursework" && (
                <>
                  <p>Hệ thống sẽ đăng bài tập mới lên <strong>Google Classroom</strong>:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Lớp học: <strong>{pendingAction.courseName}</strong>
                    </li>
                    <li>
                      Bài tập: <strong>{pendingAction.title}</strong>
                    </li>
                    {pendingAction.linkUrl && (
                      <li className="break-all">Đính kèm: {pendingAction.linkUrl}</li>
                    )}
                  </ul>
                </>
              )}

              {pendingAction.kind === "classroom_announcement" && (
                <>
                  <p>Hệ thống sẽ đăng thông báo công khai lên bảng tin <strong>Google Classroom</strong>:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Lớp học: <strong>{pendingAction.courseName}</strong>
                    </li>
                    <li>
                      Nội dung: <em>{pendingAction.text}</em>
                    </li>
                  </ul>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingAction(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeConfirmedWorkspaceAction}
                className="min-h-[40px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {busy ? "Đang thực thi..." : "Xác nhận thực hiện"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
