import React from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  Users,
} from "lucide-react";
import type {
  EurekaAssignmentConfig,
  EurekaClassroom,
  EurekaExamDocument,
  EurekaMainNavTab,
  EurekaStudentSubmission,
} from "../eureka-types";

interface EurekaDashboardViewProps {
  libraryTotalCount: number;
  syncedExams: EurekaExamDocument[];
  classrooms: EurekaClassroom[];
  customExams: EurekaExamDocument[];
  assignments: EurekaAssignmentConfig[];
  submissions: EurekaStudentSubmission[];
  onNavigateTab: (tab: EurekaMainNavTab) => void;
  onSelectExamFromLibrary: (exam: EurekaExamDocument) => void;
  onOpenStandardLibrary?: () => void;
}

export const EurekaDashboardView: React.FC<EurekaDashboardViewProps> = ({
  libraryTotalCount,
  syncedExams,
  classrooms,
  customExams,
  assignments,
  submissions,
  onNavigateTab,
  onSelectExamFromLibrary,
  onOpenStandardLibrary,
}) => {
  const totalStudents = classrooms.reduce((sum, c) => sum + c.students.length, 0);
  const avgScore =
    submissions.length > 0
      ? (submissions.reduce((s, x) => s + x.score10, 0) / submissions.length).toFixed(2)
      : "—";

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              Hệ thống Quản trị Lớp học &amp; Khảo thí Chuẩn hóa
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              Không gian Giảng dạy &amp; Thi trực tuyến Eureka LMS
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Quản lý lớp học, biên soạn đề thi 3 phần theo cấu trúc GDPT 2018, tổ chức phòng thi trực tuyến có giám sát và đồng bộ trực tiếp với Kho Thư viện Toán Khai Sáng.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab("exam_library")}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              <span>Mở Kho Đề Chuẩn</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("classroom_manager")}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="h-4 w-4" />
              <span>Quản lý Lớp học</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI summary row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Kho đề đồng bộ</span>
            <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {libraryTotalCount}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cộng thêm {customExams.length} đề tự soạn
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Lớp học &amp; Sĩ số</span>
            <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {classrooms.length} <span className="text-sm font-normal text-slate-500">/ {totalStudents} HS</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Dữ liệu danh sách lớp thực tế
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Đợt giao bài</span>
            <ClipboardCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {assignments.length}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cấu hình thi &amp; kiểm tra trực tuyến
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Bài đã chấm</span>
            <BarChart3 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {submissions.length} <span className="text-sm font-normal text-slate-500">· TB {avgScore}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Đồng bộ Sổ Liên Lạc Phụ huynh
          </p>
        </div>
      </div>

      {/* Quick Workflows */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab("teacher_private_exams")}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 dark:hover:border-blue-600 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <Layers className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            01. Soạn Đề &amp; Sinh Ma Trận
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Nhập đề từ văn bản chuẩn 3 phần hoặc rút câu hỏi theo ma trận từ Kho Thư viện Chuẩn hóa, tự động lưu lên hệ thống chung.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("assignment_config")}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 dark:hover:border-blue-600 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <ClipboardCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            02. Cấu Hình Đề &amp; Giao Lớp
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Thiết lập thời gian, thang điểm Đúng/Sai (0.1 · 0.25 · 0.5 · 1.0), đảo câu và giám sát chuyển tab trước khi phát đề.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("gradebook_omr")}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 dark:hover:border-blue-600 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <FileSpreadsheet className="h-5 w-5 text-indigo-700 dark:text-indigo-400" />
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            03. Bảng Điểm &amp; Xuất CSV
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Theo dõi điểm chi tiết từng phần, ghi nhận xét giáo viên, xuất Excel/CSV và đẩy thông báo sang Sổ Liên Lạc Phụ huynh.
          </p>
        </button>
      </div>

      {/* Synced Library Preview */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Đề thi mới nhất từ Kho Chuẩn hóa
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Đồng bộ trực tiếp với cơ sở dữ liệu đề thi chung của Toán Khai Sáng
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenStandardLibrary && (
              <button
                type="button"
                onClick={onOpenStandardLibrary}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Mở Quản lý Thư viện
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab("exam_library")}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Xem toàn bộ ({libraryTotalCount})
            </button>
          </div>
        </div>

        {syncedExams.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Chưa có đề thi nào trong Kho Thư viện Chuẩn hóa.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bạn có thể nạp đề mới từ tab Soạn Đề hoặc trong mục Quản trị Kho dữ liệu.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab("teacher_private_exams")}
              className="mt-2 min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Tạo đề thi đầu tiên</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {syncedExams.slice(0, 6).map((ex) => (
              <div
                key={ex.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectExamFromLibrary(ex)}
                    className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 truncate block max-w-full cursor-pointer"
                  >
                    {ex.title}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Khối {ex.gradeLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ex.subjectName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ex.purposeName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{ex.questionCount} câu</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{ex.durationMinutes} phút</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectExamFromLibrary(ex)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mở đề thi
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
