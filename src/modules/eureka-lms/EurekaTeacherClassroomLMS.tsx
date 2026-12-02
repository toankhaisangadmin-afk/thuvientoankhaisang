import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Compass,
  Download,
  FilePlus2,
  GraduationCap,
  Play,
  Users,
} from "lucide-react";
import { syncCompletedExamAttemptUseCase } from "../../application/use-cases/examAndClassroomUseCases";
import {
  exportEurekaLocalDatabaseJson,
  fetchSyncedEurekaExamDetail,
  fetchSyncedEurekaLibraryExams,
  loadEurekaLocalDatabase,
  saveEurekaLocalDatabase,
} from "./eureka-repository";
import type {
  EurekaAssignmentConfig,
  EurekaClassroom,
  EurekaClassroomStudent,
  EurekaExamDocument,
  EurekaLocalDatabasePayload,
  EurekaMainNavTab,
  EurekaStudentSubmission,
  EurekaTeacherClassroomLMSProps,
} from "./eureka-types";
import { EurekaDashboardView } from "./components/EurekaDashboardView";
import { EurekaClassroomManager } from "./components/EurekaClassroomManager";
import { EurekaExamLibraryView } from "./components/EurekaExamLibraryView";
import { EurekaExamBuilderView } from "./components/EurekaExamBuilderView";
import {
  EurekaAssignmentConfigView,
  EurekaGradebookView,
  EurekaStudentExamPortalView,
} from "./components/EurekaAssignmentAndPortalView";

const NAV_ITEMS: Array<{
  id: EurekaMainNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "dashboard_welcome", label: "Tổng quan LMS", icon: Compass },
  { id: "exam_library", label: "Kho Đề Chuẩn hóa", icon: BookOpen },
  { id: "classroom_manager", label: "Quản lý Lớp học", icon: Users },
  { id: "teacher_private_exams", label: "Soạn Đề & Ma trận", icon: FilePlus2 },
  { id: "assignment_config", label: "Cấu hình Giao bài", icon: ClipboardCheck },
  { id: "student_exam_portal", label: "Phòng thi Trực tuyến", icon: Play },
  { id: "gradebook_omr", label: "Bảng điểm & Xuất CSV", icon: BarChart3 },
];

export const EurekaTeacherClassroomLMS: React.FC<EurekaTeacherClassroomLMSProps> = ({
  currentUser,
  onSyncExamToGlobalArena,
  onOpenStandardLibrary,
}) => {
  const [db, setDb] = useState<EurekaLocalDatabasePayload>(() =>
    loadEurekaLocalDatabase(currentUser),
  );
  const [activeTab, setActiveTab] = useState<EurekaMainNavTab>("dashboard_welcome");
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>(
    () => db.classrooms[0]?.id || "",
  );

  // Synced Canonical Library state
  const [syncedExams, setSyncedExams] = useState<EurekaExamDocument[]>([]);
  const [libraryTotalCount, setLibraryTotalCount] = useState<number>(0);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [gradeFilter, setGradeFilter] = useState<"ALL" | 10 | 11 | 12>("ALL");
  const [selectedExam, setSelectedExam] = useState<EurekaExamDocument | null>(null);
  const [activeAssignment, setActiveAssignment] = useState<EurekaAssignmentConfig | undefined>(
    undefined,
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const updateDb = useCallback(
    (updater: (prev: EurekaLocalDatabasePayload) => EurekaLocalDatabasePayload) => {
      setDb((prev) => {
        const next = updater(prev);
        saveEurekaLocalDatabase(next);
        return next;
      });
    },
    [],
  );

  const refreshSyncedLibrary = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchSyncedEurekaLibraryExams({
        q: searchQuery.trim() || undefined,
        grade: gradeFilter === "ALL" ? "all" : gradeFilter,
        limit: 40,
      });
      setSyncedExams(res.exams);
      setLibraryTotalCount(res.total);
    } catch {
      // Keep local drafts accessible even if offline
    } finally {
      setLoadingList(false);
    }
  }, [searchQuery, gradeFilter]);

  useEffect(() => {
    void refreshSyncedLibrary();
  }, [refreshSyncedLibrary]);

  const ensureFullExamLoaded = useCallback(
    async (exam: EurekaExamDocument): Promise<EurekaExamDocument> => {
      if (exam.questions.length > 0) {
        setSelectedExam(exam);
        return exam;
      }
      setSelectedExam(exam);
      setLoadingDetail(true);
      try {
        const full = await fetchSyncedEurekaExamDetail(exam.id);
        setSelectedExam(full);
        setSyncedExams((prev) => prev.map((x) => (x.id === full.id ? full : x)));
        return full;
      } catch {
        notify("Không thể tải chi tiết câu hỏi từ Kho Thư viện.");
        return exam;
      } finally {
        setLoadingDetail(false);
      }
    },
    [notify],
  );

  const handleSelectExamAndOpenLibrary = async (exam: EurekaExamDocument) => {
    setActiveTab("exam_library");
    await ensureFullExamLoaded(exam);
  };

  const handleOpenAssignmentConfig = async (exam: EurekaExamDocument) => {
    await ensureFullExamLoaded(exam);
    setActiveTab("assignment_config");
  };

  const handleStartStudentExam = async (exam: EurekaExamDocument) => {
    await ensureFullExamLoaded(exam);
    setActiveAssignment(undefined);
    setActiveTab("student_exam_portal");
  };

  const handleStartAssignmentExam = async (asg: EurekaAssignmentConfig) => {
    const found =
      [...db.examLibrary, ...syncedExams].find((e) => e.id === asg.examId) || null;
    if (found) {
      await ensureFullExamLoaded(found);
    } else {
      setLoadingDetail(true);
      try {
        const full = await fetchSyncedEurekaExamDetail(asg.examId);
        setSelectedExam(full);
      } catch {
        notify("Không tìm thấy đề thi gắn với đợt giao bài này.");
        setLoadingDetail(false);
        return;
      } finally {
        setLoadingDetail(false);
      }
    }
    setActiveAssignment(asg);
    setActiveTab("student_exam_portal");
  };

  // Classroom CRUD handlers
  const handleCreateClassroom = (cls: EurekaClassroom) => {
    updateDb((prev) => ({
      ...prev,
      classrooms: [cls, ...prev.classrooms],
    }));
  };

  const handleDeleteClassroom = (id: string) => {
    updateDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.filter((c) => c.id !== id),
    }));
    if (selectedClassroomId === id) {
      setSelectedClassroomId("");
    }
  };

  const handleAddStudent = (classroomId: string, student: EurekaClassroomStudent) => {
    updateDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === classroomId ? { ...c, students: [...c.students, student] } : c,
      ),
    }));
  };

  const handleBulkAddStudents = (
    classroomId: string,
    students: EurekaClassroomStudent[],
  ) => {
    updateDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === classroomId ? { ...c, students: [...c.students, ...students] } : c,
      ),
    }));
  };

  const handleRemoveStudent = (classroomId: string, studentId: string) => {
    updateDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === classroomId
          ? { ...c, students: c.students.filter((s) => s.id !== studentId) }
          : c,
      ),
    }));
  };

  const handleSaveCustomExam = (exam: EurekaExamDocument) => {
    updateDb((prev) => ({
      ...prev,
      examLibrary: [exam, ...prev.examLibrary],
    }));
  };

  const handlePublishAssignment = (cfg: EurekaAssignmentConfig) => {
    updateDb((prev) => ({
      ...prev,
      assignments: [cfg, ...prev.assignments],
    }));
  };

  const handleSubmitStudentExam = (sub: EurekaStudentSubmission) => {
    updateDb((prev) => ({
      ...prev,
      submissions: [sub, ...prev.submissions],
      classrooms: prev.classrooms.map((c) => {
        if (c.id !== sub.classroomId) return c;
        return {
          ...c,
          students: c.students.map((st) => {
            if (st.id !== sub.studentId) return st;
            const nextCount = st.completedAssignments + 1;
            const nextAvg =
              (st.averageScore10 * st.completedAssignments + sub.score10) / nextCount;
            return {
              ...st,
              completedAssignments: nextCount,
              averageScore10: Number(nextAvg.toFixed(2)),
              lastActiveAt: sub.submittedAt,
            };
          }),
        };
      }),
    }));
    void syncCompletedExamAttemptUseCase({
      examId: sub.examId,
      examTitle: selectedExam?.title || sub.examId,
      score10: sub.score10,
      totalQuestions: selectedExam?.questionCount || 0,
      completedAt: sub.submittedAt,
      answers: {
        ...sub.mcqAnswers,
        ...sub.shortAnswers,
      },
    }).catch(() => {
      // Queued automatically if offline
    });
    notify(`Đã lưu kết quả ${sub.score10}/10 điểm vào Bảng điểm.`);
  };

  const handleUpdateRemark = (submissionId: string, remark: string) => {
    updateDb((prev) => ({
      ...prev,
      submissions: prev.submissions.map((s) =>
        s.id === submissionId ? { ...s, teacherRemark: remark } : s,
      ),
    }));
  };

  const combinedLibraryList = [...db.examLibrary, ...syncedExams];

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 space-y-5">
      {/* Header Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
              Eureka LMS · Toán Khai Sáng
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {currentUser?.displayName || db.authenticatedTeacherProfile.fullName} · Đồng bộ Kho Thư viện Chuẩn hóa
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportEurekaLocalDatabaseJson(db)}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Sao lưu JSON</span>
          </button>
        </div>
      </div>

      {/* Main Layout: Sidebar + Content Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[40px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-blue-700 text-white"
                      : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="lg:col-span-9 min-w-0">
          {activeTab === "dashboard_welcome" && (
            <EurekaDashboardView
              libraryTotalCount={libraryTotalCount}
              syncedExams={combinedLibraryList}
              classrooms={db.classrooms}
              customExams={db.examLibrary}
              assignments={db.assignments}
              submissions={db.submissions}
              onNavigateTab={setActiveTab}
              onSelectExamFromLibrary={handleSelectExamAndOpenLibrary}
              onOpenStandardLibrary={onOpenStandardLibrary}
            />
          )}

          {activeTab === "exam_library" && (
            <EurekaExamLibraryView
              exams={combinedLibraryList}
              totalCount={libraryTotalCount + db.examLibrary.length}
              loadingList={loadingList}
              loadingDetail={loadingDetail}
              selectedExam={selectedExam}
              searchQuery={searchQuery}
              gradeFilter={gradeFilter}
              onSearchChange={setSearchQuery}
              onGradeFilterChange={setGradeFilter}
              onRefresh={refreshSyncedLibrary}
              onSelectExam={ensureFullExamLoaded}
              onConfigureAssignment={handleOpenAssignmentConfig}
              onStartStudentExam={handleStartStudentExam}
              onSyncToArena={onSyncExamToGlobalArena}
            />
          )}

          {activeTab === "classroom_manager" && (
            <EurekaClassroomManager
              classrooms={db.classrooms}
              selectedClassroomId={selectedClassroomId}
              assignments={db.assignments}
              submissions={db.submissions}
              onSelectClassroom={setSelectedClassroomId}
              onCreateClassroom={handleCreateClassroom}
              onDeleteClassroom={handleDeleteClassroom}
              onAddStudent={handleAddStudent}
              onBulkAddStudents={handleBulkAddStudents}
              onRemoveStudent={handleRemoveStudent}
              onNotify={notify}
            />
          )}

          {activeTab === "teacher_private_exams" && (
            <EurekaExamBuilderView
              authorName={
                currentUser?.displayName || db.authenticatedTeacherProfile.fullName
              }
              syncedExamSummaries={syncedExams}
              customExams={db.examLibrary}
              onSaveCustomExam={handleSaveCustomExam}
              onSelectExamForPreview={handleSelectExamAndOpenLibrary}
              onLibraryCommitted={refreshSyncedLibrary}
              onNotify={notify}
            />
          )}

          {activeTab === "assignment_config" && (
            <EurekaAssignmentConfigView
              exams={combinedLibraryList}
              selectedExam={selectedExam}
              classrooms={db.classrooms}
              assignments={db.assignments}
              onPublishAssignment={handlePublishAssignment}
              onStartAssignmentExam={handleStartAssignmentExam}
              onNotify={notify}
            />
          )}

          {activeTab === "student_exam_portal" && (
            <EurekaStudentExamPortalView
              exam={selectedExam}
              assignment={activeAssignment}
              classrooms={db.classrooms}
              defaultStudentName={currentUser?.displayName || "Học sinh Toán Khai Sáng"}
              onSubmitExam={handleSubmitStudentExam}
              onBackToLibrary={() => setActiveTab("exam_library")}
            />
          )}

          {activeTab === "gradebook_omr" && (
            <EurekaGradebookView
              classrooms={db.classrooms}
              assignments={db.assignments}
              submissions={db.submissions}
              onUpdateRemark={handleUpdateRemark}
            />
          )}
        </main>
      </div>

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 dark:bg-blue-700 text-white px-4 py-2.5 text-xs font-semibold shadow-lg"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};

export default EurekaTeacherClassroomLMS;
