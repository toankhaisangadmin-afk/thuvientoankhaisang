import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  MessageCircleHeart,
  Printer,
  Send,
} from "lucide-react";
import {
  getParentReportById,
  submitParentReportReply,
} from "../../services/firestoreEcosystem";
import type { ParentReportDoc } from "../vinatest/vinatest-types";

export interface ParentReportViewerProps {
  reportId: string;
  onBackToApp: () => void;
}

const QUICK_PARENT_REPLIES = [
  "Gia đình đã xem báo cáo và sẽ nhắc con ôn tập thêm theo gợi ý của Thầy/Cô.",
  "Cảm ơn Thầy/Cô đã theo sát và nhận xét chi tiết cho con!",
  "Nhờ Thầy/Cô nhắn thêm lịch ôn tập trọng tâm tuần tới giúp gia đình.",
];

function getPlainLanguageDigest(avg: number, completedCount: number): {
  headline: string;
  toneClass: string;
  barColor: string;
} {
  if (completedCount === 0) {
    return {
      headline: "Con chưa hoàn thành bài kiểm tra mới nào trong kỳ — gia đình nhắc con vào làm bài nhé.",
      toneClass: "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200",
      barColor: "bg-amber-500",
    };
  }
  if (avg >= 8) {
    return {
      headline: "Kết quả rất tốt — con đang nắm chắc kiến thức và giữ phong độ ổn định.",
      toneClass: "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200",
      barColor: "bg-emerald-600",
    };
  }
  if (avg >= 6.5) {
    return {
      headline: "Tiến độ đạt yêu cầu — con cần luyện thêm các câu vận dụng để nâng điểm lên 8+.",
      toneClass: "border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200",
      barColor: "bg-blue-600",
    };
  }
  return {
    headline: "Con đang hổng một số kiến thức nền — rất cần gia đình phối hợp nhắc ôn tập 10 phút mỗi tối.",
    toneClass: "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200",
    barColor: "bg-rose-600",
  };
}

export const ParentReportViewer: React.FC<ParentReportViewerProps> = ({
  reportId,
  onBackToApp,
}) => {
  const [report, setReport] = useState<ParentReportDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [parentName, setParentName] = useState("");
  const [replyMessage, setReplyMessage] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replySent, setReplySent] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getParentReportById(reportId)
      .then((docData) => {
        if (!active) return;
        if (!docData) {
          setError("Không tìm thấy phiếu báo cáo học tập này hoặc liên kết đã hết hạn.");
        } else {
          setReport(docData);
          setParentName(`Phụ huynh em ${docData.studentName}`);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Lỗi khi tải phiếu báo cáo.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reportId]);

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!report || !replyMessage.trim()) return;
    setSendingReply(true);
    setReplyError(null);
    try {
      await submitParentReportReply({
        reportId: report.id,
        parentName: parentName.trim() || `Phụ huynh em ${report.studentName}`,
        message: replyMessage.trim(),
      });
      setReplySent(true);
      setReplyMessage("");
    } catch (err) {
      setReplyError(
        err instanceof Error ? err.message : "Không thể gửi phản hồi lúc này. Vui lòng thử lại.",
      );
    } finally {
      setSendingReply(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-6 text-center text-sm font-bold text-slate-700">
          Đang tải Phiếu Báo Cáo Học Tập Toán Khai Sáng...
        </div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Không thể mở Phiếu Báo Cáo Phụ Huynh
          </h2>
          <p className="text-xs text-slate-600">{error}</p>
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại Toán Khai Sáng</span>
          </button>
        </div>
      </div>
    );
  }

  const digest = getPlainLanguageDigest(report.avgScore10, report.completedCount);
  const scorePct = Math.min(100, Math.max(0, Math.round((report.avgScore10 / 10) * 100)));

  return (
    <div className="min-h-screen py-6 px-3 sm:px-4">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Vào nền tảng Toán Khai Sáng</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>In / Lưu PDF phiếu</span>
          </button>
        </div>

        <article className="rounded-3xl border border-slate-200 bg-white p-5 md:p-8 space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-700 text-white">
                <GraduationCap className="h-6 w-6" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  Hệ thống giáo dục Toán Khai Sáng
                </div>
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
                  PHIẾU BÁO CÁO TIẾN ĐỘ HỌC TẬP
                </h1>
                <div className="text-xs text-slate-500">
                  {report.classroomName}
                  {report.academicYear ? ` · Năm học ${report.academicYear}` : ""}
                  {report.semester ? ` · ${report.semester}` : ""}
                  {` · GV: ${report.teacherName}`}
                </div>
              </div>
            </div>
          </header>

          {/* 15-Second Plain-Language Digest */}
          <div className={`rounded-2xl border p-4 text-xs font-semibold leading-relaxed ${digest.toneClass}`}>
            <div className="text-[11px] uppercase tracking-wider font-extrabold opacity-80 mb-1">
              Tóm tắt nhanh 15 giây dành cho Phụ huynh
            </div>
            <p className="text-sm font-bold">{digest.headline}</p>
          </div>

          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold text-slate-500">Học sinh</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {report.studentName}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500">Điểm trung bình</div>
              <div className="font-mono text-2xl font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
                {report.avgScore10.toFixed(2)}/10
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div className={`h-full rounded-full ${digest.barColor}`} style={{ width: `${scorePct}%` }} />
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold text-slate-500">Bài đã hoàn thành</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {report.completedCount} bài
              </div>
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/30 p-4 space-y-1.5">
              <div className="font-extrabold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <Award className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <span>Điểm mạnh nổi bật</span>
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {report.strengths || "Học sinh có ý thức làm bài và theo sát tiến độ lớp."}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/30 p-4 space-y-1.5">
              <div className="font-extrabold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                <span>Nội dung cần rèn thêm</span>
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {report.weaknesses || "Tiếp tục luyện tập các câu vận dụng để bứt phá điểm số."}
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-2">
            <div className="text-xs font-extrabold text-slate-900">
              Nhận xét &amp; Đánh giá chính thức của Giáo viên
            </div>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
              {report.teacherComment}
            </p>
          </section>

          {/* 1-Tap Parent Reply Box (no account needed) */}
          <section className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-slate-800/70 p-4 sm:p-5 space-y-3 print:hidden">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
              <MessageCircleHeart className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>Xác nhận &amp; Nhắn lại Giáo viên (không cần đăng nhập)</span>
            </div>

            {replySent ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-3.5 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Đã gửi phản hồi thành công tới Thầy/Cô {report.teacherName}! Gia đình có thể đóng
                  trang này hoặc gửi thêm lời nhắn khác.
                </span>
              </div>
            ) : (
              <form onSubmit={handleSendReply} className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PARENT_REPLIES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReplyMessage(preset)}
                      className="min-h-[38px] rounded-xl border border-blue-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-left text-[11px] font-semibold text-blue-800 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  <input
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    placeholder="Tên Phụ huynh"
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                  />
                  <input
                    required
                    value={replyMessage}
                    onChange={(e) => setReplyMessage(e.target.value)}
                    placeholder="Nhập lời nhắn hoặc bấm mẫu câu ở trên..."
                    className="sm:col-span-2 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2"
                  />
                </div>

                {replyError && (
                  <div className="text-xs font-semibold text-rose-600">{replyError}</div>
                )}

                <button
                  type="submit"
                  disabled={sendingReply || !replyMessage.trim()}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sendingReply ? "Đang gửi..." : "Gửi xác nhận tới Thầy/Cô"}</span>
                </button>
              </form>
            )}
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-[11px] text-slate-500">
            <span>Mã phiếu: {report.id}</span>
            <span>toankhaisang.app · Kênh liên lạc Phụ huynh &amp; Nhà trường</span>
          </footer>
        </article>
      </div>
    </div>
  );
};
