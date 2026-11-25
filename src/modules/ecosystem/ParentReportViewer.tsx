import React, { useEffect, useState } from "react";
import { ArrowLeft, Award, BookOpen, CheckCircle2, GraduationCap, Printer } from "lucide-react";
import { getParentReportById } from "../../services/firestoreEcosystem";
import type { ParentReportDoc } from "../vinatest/vinatest-types";

export interface ParentReportViewerProps {
  reportId: string;
  onBackToApp: () => void;
}

export const ParentReportViewer: React.FC<ParentReportViewerProps> = ({
  reportId,
  onBackToApp,
}) => {
  const [report, setReport] = useState<ParentReportDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-6 text-center text-sm font-bold text-slate-700">
          Đang tải Phiếu Báo Cáo Học Tập Toán Khai Sáng...
        </div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Không thể mở Phiếu Báo Cáo Phụ Huynh
          </h2>
          <p className="text-xs text-slate-600">{error}</p>
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại Toán Khai Sáng</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between print:hidden">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Vào nền tảng Toán Khai Sáng</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>In / Lưu PDF phiếu báo cáo</span>
          </button>
        </div>

        <article className="rounded-3xl border border-slate-200 bg-white p-6 md:p-8 space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="flex items-center gap-3">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-700 text-white">
                <GraduationCap className="h-6 w-6" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">
                  Hệ thống giáo dục Toán Khai Sáng
                </div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  PHIẾU BÁO CÁO TIẾN ĐỘ HỌC TẬP
                </h1>
                <div className="text-xs text-slate-500">
                  {report.classroomName}
                  {report.academicYear ? ` · Năm học ${report.academicYear}` : ""}
                  {report.semester ? ` · ${report.semester}` : ""}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Xác nhận bởi GV: {report.teacherName}</span>
            </div>
          </header>

          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold text-slate-500">Học sinh</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {report.studentName}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold text-slate-500">Điểm trung bình</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-blue-700">
                {report.avgScore10.toFixed(2)}/10
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold text-slate-500">Bài đã hoàn thành</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-700">
                {report.completedCount} bài
              </div>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2 text-xs">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-1.5">
              <div className="font-extrabold text-emerald-900 flex items-center gap-1.5">
                <Award className="h-4 w-4 text-emerald-700" />
                <span>Điểm mạnh nổi bật</span>
              </div>
              <p className="text-slate-700 leading-relaxed">
                {report.strengths || "Học sinh có ý thức làm bài và theo sát tiến độ lớp."}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-1.5">
              <div className="font-extrabold text-amber-900 flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-amber-700" />
                <span>Nội dung cần rèn thêm</span>
              </div>
              <p className="text-slate-700 leading-relaxed">
                {report.weaknesses || "Tiếp tục luyện tập các câu vận dụng để bứt phá điểm số."}
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-2">
            <div className="text-xs font-extrabold text-slate-900">
              Nhận xét &amp; Đánh giá chính thức của Giáo viên
            </div>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
              {report.teacherComment}
            </p>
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
