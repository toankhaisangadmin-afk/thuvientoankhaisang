import React, { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileSpreadsheet,
  FileText,
  Megaphone,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Wand2,
} from "lucide-react";
import type {
  AdminReportDraft,
  AdminReportType,
  MoetGradingBand,
} from "../../domain/ports";
import {
  buildDigitalGradebookUseCase,
  generateAdminReportUseCase,
} from "../../application/use-cases/examAndClassroomUseCases";
import type {
  ClassRosterMemberDoc,
  ExamSubmissionDoc,
} from "../vinatest/vinatest-types";
import { connectGoogleWorkspacePopup, getWorkspaceAccessToken } from "../../lib/firebase";
import {
  createGoogleDocReport,
  exportRowsToGoogleSheets,
  postGoogleClassroomAnnouncement,
} from "../../services/googleWorkspace";

export interface AdminReportAndDigitalGradebookPanelProps {
  classroomId: string;
  classroomName: string;
  academicYear: string;
  semester: string;
  teacherName: string;
  roster: ClassRosterMemberDoc[];
  submissions: ExamSubmissionDoc[];
  linkedGcCourseId?: string;
}

export const AdminReportAndDigitalGradebookPanel: React.FC<
  AdminReportAndDigitalGradebookPanelProps
> = ({
  classroomName,
  academicYear,
  semester,
  teacherName,
  roster,
  submissions,
  linkedGcCourseId,
}) => {
  const [gradingBand, setGradingBand] = useState<MoetGradingBand>("TT22_THCS_THPT");
  const [iepIds, setIepIds] = useState<Set<string>>(() => new Set());
  const [signedIds, setSignedIds] = useState<Set<string>>(() => new Set());

  const [reportType, setReportType] = useState<AdminReportType>("to_chuyen_mon_tuan");
  const [teacherNotes, setTeacherNotes] = useState("");
  const [reportDraft, setReportDraft] = useState<AdminReportDraft | null>(null);
  const [generatingReport, setGeneratingReport] = useState(false);

  const [broadcastText, setBroadcastText] = useState("");
  const [copiedBroadcast, setCopiedBroadcast] = useState(false);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const gradeRows = useMemo(
    () => buildDigitalGradebookUseCase(roster, submissions, iepIds, signedIds),
    [roster, submissions, iepIds, signedIds],
  );

  const ensureWorkspaceToken = async (): Promise<string | null> => {
    const existing = getWorkspaceAccessToken();
    if (existing) return existing;
    const res = await connectGoogleWorkspacePopup();
    return res.accessToken || null;
  };

  const toggleIepStudent = (studentId: string) => {
    setIepIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleSignAllGradebook = () => {
    setSignedIds(new Set(gradeRows.map((r) => r.studentId)));
    setBanner({
      type: "ok",
      text: `Đã xác nhận chữ ký GVBM (mô phỏng chuẩn Học bạ số Thông tư 70/2026) cho ${gradeRows.length} học sinh.`,
    });
  };

  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    setBanner(null);
    try {
      const draft = await generateAdminReportUseCase({
        reportType,
        classroomName,
        academicYear,
        semester,
        teacherName,
        roster,
        submissions,
        teacherNotes: teacherNotes.trim() || undefined,
      });
      setReportDraft(draft);
      setBroadcastText(draft.parentBroadcastMessage);
      setBanner({
        type: "ok",
        text: draft.cached
          ? "Đã tổng hợp báo cáo tức thì từ Cache!"
          : "AI đã tự tổng hợp số liệu thật của lớp thành Báo cáo chuẩn hành chính!",
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tổng hợp báo cáo.",
      });
    } finally {
      setGeneratingReport(false);
    }
  };

  const requestExportDigitalGradebookSheets = () => {
    if (gradeRows.length === 0) return;
    setPendingConfirm({
      title: "Xác nhận xuất Sổ Điểm & Học Bạ Số (TT 70/2026) sang Google Sheets",
      detail: `Xuất ${gradeRows.length} học sinh lớp "${classroomName}" theo chuẩn ${
        gradingBand === "TT27_TIEU_HOC"
          ? "Thông tư 27 Tiểu học"
          : gradingBand === "TT89_CBT_COMMON"
            ? "Thông tư 89/2026 (CBT & Tiến bộ cá nhân)"
            : "Thông tư 22 THCS/THPT"
      } lên Google Sheets.`,
      onConfirm: async () => {
        const token = await ensureWorkspaceToken();
        if (!token) throw new Error("Chưa kết nối Google Workspace.");
        const headers = [
          "STT",
          "Họ và tên",
          "Nhóm",
          "Điểm TX",
          "Điểm GK",
          "Điểm CK",
          "ĐTB (10)",
          gradingBand === "TT27_TIEU_HOC" ? "Mức đạt (TT27)" : "Xếp loại (TT22)",
          "Đánh giá riêng (TT89)",
          "Nhận xét Học bạ số",
          "Trạng thái Ký số (TT70)",
        ];
        const rows = gradeRows.map((r, i) => [
          i + 1,
          r.studentName,
          r.targetGroup,
          r.txScores.join(", ") || "—",
          r.gkScore ?? "—",
          r.ckScore ?? "—",
          r.avgScore10,
          gradingBand === "TT27_TIEU_HOC" ? r.tt27Level : r.tt22Classification,
          r.isIepMode ? "Học sinh tiến bộ riêng (IEP)" : "Chuẩn phổ thông",
          r.teacherComment,
          r.digitalSignStatus === "gvbm_signed" ? "GVBM đã ký xác nhận" : "Bản nháp",
        ]);
        const created = await exportRowsToGoogleSheets(
          {
            spreadsheetTitle: `Sổ Điểm Số (TT70-TT89) · ${classroomName} · ${semester}`,
            sheetTitle: "HocBaSo",
            headers,
            rows,
          },
          token,
        );
        setBanner({
          type: "ok",
          text: `Đã xuất Sổ Điểm Số (${gradeRows.length} HS) sang Google Sheets: ${created.spreadsheetUrl}`,
        });
      },
    });
  };

  const requestExportReportGoogleDocs = () => {
    if (!reportDraft) return;
    setPendingConfirm({
      title: "Xác nhận xuất Báo Cáo Ban Giám Hiệu / Tổ Chuyên Môn sang Google Docs",
      detail: `Tạo tài liệu Google Docs "${reportDraft.title}" sẵn sàng trình ký Tổ trưởng hoặc Ban Giám Hiệu.`,
      onConfirm: async () => {
        const token = await ensureWorkspaceToken();
        if (!token) throw new Error("Chưa kết nối Google Workspace.");
        const doc = await createGoogleDocReport(
          {
            title: reportDraft.title,
            sections: [
              {
                heading: "THÔNG TIN BÁO CÁO",
                body: `Lớp: ${classroomName} | ${academicYear} - ${semester}\nKỳ báo cáo: ${reportDraft.periodLabel}\nGiáo viên lập báo cáo: ${teacherName}`,
              },
              {
                heading: "I. TỔNG QUAN TÌNH HÌNH CHẤT LƯỢNG",
                body: reportDraft.executiveSummary,
              },
              {
                heading: "II. CHỈ SỐ ĐO LƯỜNG THỰC TẾ",
                body: reportDraft.metricsHighlights.map((m) => `• ${m}`).join("\n"),
              },
              {
                heading: "III. PHÂN TÍCH LỖ HỔNG KIẾN THỨC & ĐỐI TƯỢNG CẦN HỖ TRỢ",
                body: reportDraft.weakTopicsAnalysis,
              },
              {
                heading: "IV. GIẢI PHÁP & KẾ HOẠCH TUẦN TỚI",
                body: reportDraft.actionPlan,
              },
            ],
          },
          token,
        );
        setBanner({
          type: "ok",
          text: `Đã xuất Báo cáo sang Google Docs: ${doc.documentUrl}`,
        });
      },
    });
  };

  const requestBroadcastAnnouncement = () => {
    if (!broadcastText.trim() || !linkedGcCourseId) return;
    setPendingConfirm({
      title: "Xác nhận Phát Thông Báo lên Google Classroom",
      detail: `Đăng thông báo tới toàn bộ học sinh trên lớp Google Classroom đang liên kết.`,
      onConfirm: async () => {
        const token = await ensureWorkspaceToken();
        if (!token) throw new Error("Chưa kết nối Google Workspace.");
        await postGoogleClassroomAnnouncement(
          {
            courseId: linkedGcCourseId,
            text: broadcastText.trim(),
          },
          token,
        );
        setBanner({
          type: "ok",
          text: "Đã phát thông báo đồng bộ lên Bảng tin Google Classroom của lớp!",
        });
      },
    });
  };

  return (
    <div className="space-y-5 text-xs">
      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 font-bold ${
            banner.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* SECTION 1: DIGITAL GRADEBOOK PREVIEW (TT22 / TT27 / TT70 / TT89) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              THÔNG TƯ 70/2026 &amp; THÔNG TƯ 89/2026 (HỌC BẠ SỐ &amp; ĐÁNH GIÁ TIẾN BỘ)
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              Sổ Điểm Điện Tử &amp; Xem Trước Học Bạ Số ({gradeRows.length} học sinh)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={gradingBand}
              onChange={(e) => setGradingBand(e.target.value as MoetGradingBand)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-bold"
            >
              <option value="TT22_THCS_THPT">Chuẩn TT 22 (THCS / THPT)</option>
              <option value="TT27_TIEU_HOC">Chuẩn TT 27 (Tiểu học · Mức đạt)</option>
              <option value="TT89_CBT_COMMON">Chuẩn TT 89/2026 (CBT &amp; Đánh giá riêng)</option>
            </select>
            <button
              type="button"
              disabled={gradeRows.length === 0}
              onClick={handleSignAllGradebook}
              className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-extrabold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Ký xác nhận GVBM (TT70)</span>
            </button>
            <button
              type="button"
              disabled={gradeRows.length === 0 || workspaceBusy}
              onClick={requestExportDigitalGradebookSheets}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Xuất Sổ Điểm Sheets</span>
            </button>
          </div>
        </div>

        {gradeRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-6 text-center text-slate-500">
            Chưa có học sinh hoặc bài nộp trong lớp để tổng hợp sổ điểm.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-[11px] font-extrabold text-slate-500">
                  <th className="py-2 pr-3">Học sinh</th>
                  <th className="py-2 px-2">TX</th>
                  <th className="py-2 px-2">GK</th>
                  <th className="py-2 px-2">CK</th>
                  <th className="py-2 px-2 text-right">ĐTB</th>
                  <th className="py-2 px-2">
                    {gradingBand === "TT27_TIEU_HOC" ? "Mức TT27" : "Xếp loại TT22"}
                  </th>
                  <th className="py-2 px-2">Tiến bộ riêng (TT89)</th>
                  <th className="py-2 pl-2">Ký số TT70</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {gradeRows.map((row) => (
                  <tr
                    key={row.studentId}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {row.studentName}
                      </div>
                      <div className="text-[11px] text-slate-500">{row.teacherComment}</div>
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      {row.txScores.join(", ") || "—"}
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      {row.gkScore ?? "—"}
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      {row.ckScore ?? "—"}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
                      {row.avgScore10}
                    </td>
                    <td className="py-2.5 px-2 font-bold">
                      {gradingBand === "TT27_TIEU_HOC"
                        ? row.tt27Level
                        : row.tt22Classification}
                    </td>
                    <td className="py-2.5 px-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={row.isIepMode}
                          onChange={() => toggleIepStudent(row.studentId)}
                          className="accent-indigo-600"
                        />
                        <span>{row.isIepMode ? "Đánh giá riêng" : "Chuẩn chung"}</span>
                      </label>
                    </td>
                    <td className="py-2.5 pl-2 font-bold">
                      {row.digitalSignStatus === "gvbm_signed" ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          ✓ GVBM đã ký
                        </span>
                      ) : (
                        <span className="text-slate-400">Chưa ký</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SECTION 2: AUTOMATED BGH / TO CHUYEN MON REPORT + BROADCAST */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              GIẢM TẢI VĂN PHÒNG · TỰ ĐỘNG TỔNG HỢP TỪ ĐIỂM THẬT
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              Trạm Báo Cáo Tổ Chuyên Môn / Ban Giám Hiệu &amp; Họp Phụ Huynh
            </h3>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Loại văn bản hành chính cần lập
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as AdminReportType)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-bold"
            >
              <option value="to_chuyen_mon_tuan">Báo cáo Tổ Chuyên Môn Tuần</option>
              <option value="ban_giam_hieu_ky">Báo cáo Ban Giám Hiệu (Sơ kết / Cuối kỳ)</option>
              <option value="bien_ban_hop_phu_huynh">Biên bản Họp Phụ Huynh lớp</option>
            </select>
          </div>
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Ghi chú tình hình lớp (tùy chọn)
            </label>
            <input
              value={teacherNotes}
              onChange={(e) => setTeacherNotes(e.target.value)}
              placeholder="VD: Chuẩn bị kiểm tra giữa kỳ, tăng cường phụ đạo nhóm yếu..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="button"
              disabled={generatingReport}
              onClick={handleGenerateReport}
              className="w-full inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              <Wand2 className={`h-3.5 w-3.5 ${generatingReport ? "animate-spin" : ""}`} />
              <span>{generatingReport ? "Đang tổng hợp..." : "AI Lập Báo Cáo 1 Chạm"}</span>
            </button>
          </div>
        </div>

        {reportDraft && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-2.5">
              <div>
                <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                  {reportDraft.title}
                </div>
                <div className="text-[11px] text-slate-500">
                  {reportDraft.periodLabel} · {classroomName}
                </div>
              </div>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={requestExportReportGoogleDocs}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-white px-3 py-1.5 font-extrabold text-sky-900 hover:bg-sky-50 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Xuất Google Docs Trình Ký</span>
              </button>
            </div>

            <div className="space-y-2 leading-relaxed text-slate-800 dark:text-slate-200">
              <div>
                <strong>1. Tổng quan chất lượng: </strong>
                {reportDraft.executiveSummary}
              </div>
              <div>
                <strong>2. Chỉ số chính: </strong>
                <ul className="list-disc pl-5 mt-1 space-y-0.5">
                  {reportDraft.metricsHighlights.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
              <div>
                <strong>3. Chủ đề cần lưu ý: </strong>
                {reportDraft.weakTopicsAnalysis}
              </div>
              <div>
                <strong>4. Đề xuất kế hoạch tiếp theo: </strong>
                {reportDraft.actionPlan}
              </div>
            </div>

            {/* 1-Click Broadcast Box */}
            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Megaphone className="h-4 w-4" />
                  <span>Phát Thông Báo Nhanh (Zalo Nhóm Lớp &amp; Google Classroom)</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(broadcastText).catch(() => {});
                      setCopiedBroadcast(true);
                      setTimeout(() => setCopiedBroadcast(false), 2200);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-800 cursor-pointer"
                  >
                    {copiedBroadcast ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedBroadcast ? "Đã chép tin" : "Chép gửi Zalo"}</span>
                  </button>
                  {linkedGcCourseId && (
                    <button
                      type="button"
                      disabled={workspaceBusy}
                      onClick={requestBroadcastAnnouncement}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      <span>Đăng lên Classroom</span>
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={3}
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5"
              />
            </div>
          </div>
        )}
      </section>

      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {pendingConfirm.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {pendingConfirm.detail}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-2">
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={() => setPendingConfirm(null)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 font-bold text-slate-700 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={async () => {
                  const job = pendingConfirm;
                  setWorkspaceBusy(true);
                  try {
                    await job.onConfirm();
                    setPendingConfirm(null);
                  } catch (err) {
                    setPendingConfirm(null);
                    setBanner({
                      type: "err",
                      text: err instanceof Error ? err.message : "Thao tác Google Workspace thất bại.",
                    });
                  } finally {
                    setWorkspaceBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{workspaceBusy ? "Đang xử lý..." : "Xác nhận thực hiện"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
