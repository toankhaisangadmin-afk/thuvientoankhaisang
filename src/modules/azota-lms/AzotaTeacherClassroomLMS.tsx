"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  AzotaAssignmentConfig,
  AzotaClassroom,
  AzotaClassroomStudent,
  AzotaDifficultyLevel,
  AzotaExamDocument,
  AzotaLocalDatabasePayload,
  AzotaNormalizedQuestion,
  AzotaStudentSubmission,
  AzotaWhenShowAnswerMode,
  AzotaWhenShowResultMode,
  AzotaWhoAllowMode,
} from "./azota-types";
import {
  buildAzotaMathWorksheetFromMatrix,
  DEFAULT_TRUE_FALSE_SCORE_SCALE,
  downloadAzotaExamAsWordDoc,
  exportAzotaLocalDatabaseJson,
  exportClassroomGradebookToCsv,
  gradeAzotaStudentSubmission,
  loadAzotaLocalDatabase,
  parseStudentsFromExcelPaste,
  parseTeacherRawTextToAzotaExam,
  resetAzotaLocalDatabaseToSeed,
  saveAzotaLocalDatabase,
} from "./azota-importer";
import {
  azotaMathRepo,
  saveUserExamAttempt,
  type AppliedMathQuestion,
  type GradeLevel,
} from "./azota-seed-service";
import { syncCompletedExamAttemptUseCase } from "../../application/use-cases/examAndClassroomUseCases";

export type AzotaMainNavTab =
  | "dashboard_welcome"
  | "classroom_manager"
  | "exam_library"
  | "teacher_private_exams"
  | "assignment_config"
  | "student_exam_portal"
  | "gradebook_omr"
  | "applied_math_explorer"
  | "local_data_harvester";

export interface AzotaTeacherClassroomLMSProps {
  currentUser?: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
    role?: "teacher" | "student";
  } | null;
  onSyncExamToGlobalArena?: (exam: AzotaExamDocument) => void;
}

const SAMPLE_TEACHER_PASTE_TEXT = `Câu 1: Cho hàm số $y = x^3 - 3x^2 + 2$. Giá trị cực đại của hàm số đã cho bằng:
*A. $y_{CĐ} = 2$
B. $y_{CĐ} = -2$
C. $y_{CĐ} = 0$
D. $y_{CĐ} = 4$
Lời giải: Ta có $y' = 3x^2 - 6x = 0 \\Leftrightarrow x = 0$ hoặc $x = 2$. Tại $x = 0 \\Rightarrow y_{CĐ} = 2$.

Câu 2: Cho hàm số $f(x) = \\frac{2x - 1}{x + 1}$. Xét tính đúng sai của các mệnh đề sau:
*a) Đồ thị hàm số có đường tiệm cận ngang là $y = 2$. [Đúng]
b) Đồ thị hàm số có đường tiệm cận đứng là $x = 1$. [Sai]
*c) Đạo hàm của hàm số là $f'(x) = \\frac{3}{(x+1)^2} > 0, \\forall x \\ne -1$. [Đúng]
d) Hàm số đạt cực đại tại $x = 0$. [Sai]
Lời giải: Tiệm cận đứng là $x = -1$, tiệm cận ngang là $y = 2$, hàm số đồng biến trên từng khoảng xác định nên không có cực trị.

Câu 3: Một vật chuyển động theo quy luật $s(t) = -\\frac{1}{2}t^3 + 9t^2$ với $t$ (giây) là khoảng thời gian tính từ lúc vật bắt đầu chuyển động và $s$ (mét) là quãng đường vật đi được. Hỏi trong khoảng thời gian 10 giây kể từ lúc bắt đầu chuyển động, vận tốc lớn nhất của vật đạt được bằng bao nhiêu (m/s)?
Đáp số: 54
Lời giải: Vận tốc $v(t) = s'(t) = -\\frac{3}{2}t^2 + 18t = -\\frac{3}{2}(t - 6)^2 + 54 \\le 54$. Vậy $v_{max} = 54$ (m/s) tại $t = 6$ giây.`;

const SAMPLE_STUDENT_EXCEL_PASTE = `Hoàng Gia Huy | Nam | 18/07/2009 | 0918223311 | 0909112233
Nguyễn Ngọc Thiên Kim | Nữ | 09/12/2009 | 0918223322 | 0909112244
Phan Đình Tùng | Nam | 25/02/2009 | 0918223333 | 0909112255`;

export const AzotaTeacherClassroomLMS: React.FC<AzotaTeacherClassroomLMSProps> = ({
  currentUser,
  onSyncExamToGlobalArena,
}) => {
  const [db, setDb] = useState<AzotaLocalDatabasePayload>(() => loadAzotaLocalDatabase());
  const [activeTab, setActiveTab] = useState<AzotaMainNavTab>("dashboard_welcome");
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Bộ lọc Kho Đề Thi Chuẩn Azota
  const [selectedGradeFilter, setSelectedGradeFilter] = useState<number | "ALL">("ALL");
  const [selectedPurposeFilter, setSelectedPurposeFilter] = useState<number | "ALL">("ALL");
  const [selectedOriginFilter, setSelectedOriginFilter] = useState<string>("ALL");
  const [examSearchQuery, setExamSearchQuery] = useState<string>("");
  const [previewExamId, setPreviewExamId] = useState<string | null>(null);

  // Quản lý Lớp học & Học sinh
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>(
    () => db.classrooms[0]?.id || "2694109"
  );
  const [newClassName, setNewClassName] = useState<string>("");
  const [newClassYear, setNewClassYear] = useState<string>("2026 - 2027");
  const [newClassGrade, setNewClassGrade] = useState<10 | 11 | 12>(12);
  const [studentExcelInput, setStudentExcelInput] = useState<string>(SAMPLE_STUDENT_EXCEL_PASTE);
  const [singleStudentName, setSingleStudentName] = useState<string>("");
  const [singleStudentGender, setSingleStudentGender] = useState<"Nam" | "Nữ">("Nam");
  const [singleStudentPhone, setSingleStudentPhone] = useState<string>("");
  const [singleParentPhone, setSingleParentPhone] = useState<string>("");

  // Tạo Đề Riêng Giáo Viên & Phiếu Bài Tập Toán Theo Ma Trận
  const [creatorSubMode, setCreatorSubMode] = useState<"text_parser" | "matrix_worksheet">("text_parser");
  const [customExamTitle, setCustomExamTitle] = useState<string>("Đề Kiểm Tra Chuyên Đề Hàm Số — Lớp 12A");
  const [customExamGrade, setCustomExamGrade] = useState<10 | 11 | 12>(12);
  const [customExamPurpose, setCustomExamPurpose] = useState<string>("Ôn tập theo chương bài (HK1)");
  const [customExamDuration, setCustomExamDuration] = useState<number>(45);
  const [customExamRawText, setCustomExamRawText] = useState<string>(SAMPLE_TEACHER_PASTE_TEXT);

  // Cấu hình Phiếu Bài Tập Toán Theo Ma Trận
  const [matrixTitle, setMatrixTitle] = useState<string>("Phiếu Bài Tập Toán 12 — Ứng Dụng Đạo Hàm & Tọa Độ Oxyz");
  const [matrixGrade, setMatrixGrade] = useState<10 | 11 | 12 | "ALL">(12);
  const [matrixKeyword, setMatrixKeyword] = useState<string>("");
  const [matrixDifficulty, setMatrixDifficulty] = useState<AzotaDifficultyLevel | "ALL">("ALL");
  const [matrixPart1Count, setMatrixPart1Count] = useState<number>(12);
  const [matrixPart2Count, setMatrixPart2Count] = useState<number>(4);
  const [matrixPart3Count, setMatrixPart3Count] = useState<number>(6);
  const [matrixDuration, setMatrixDuration] = useState<number>(90);

  // Cấu hình Giao Bài Tập / Đề Thi Cho Học Sinh (`SaveExamConfig`)
  const [assignExamId, setAssignExamId] = useState<string>(() => db.examLibrary[0]?.id || "");
  const [assignKind, setAssignKind] = useState<"exam" | "homework">("exam");
  const [assignDuration, setAssignDuration] = useState<number>(90);
  const [assignWhoAllow, setAssignWhoAllow] = useState<AzotaWhoAllowMode>("assigned_classrooms");
  const [assignClassIds, setAssignClassIds] = useState<string[]>(["2694109"]);
  const [assignPassword, setAssignPassword] = useState<string>("");
  const [assignMixQuestion, setAssignMixQuestion] = useState<boolean>(true);
  const [assignFixGroupOrder, setAssignFixGroupOrder] = useState<boolean>(true);
  const [assignAutoMonitor, setAssignAutoMonitor] = useState<boolean>(true);
  const [assignTakeOnce, setAssignTakeOnce] = useState<boolean>(false);
  const [assignWhenShowResult, setAssignWhenShowResult] = useState<AzotaWhenShowResultMode>("immediately");
  const [assignWhenShowAnswer, setAssignWhenShowAnswer] = useState<AzotaWhenShowAnswerMode>("immediately");
  const [assignMinMarkForAnswer, setAssignMinMarkForAnswer] = useState<number>(0);
  const [assignAllowPracticeMistake, setAssignAllowPracticeMistake] = useState<boolean>(true);
  const [tfScore1, setTfScore1] = useState<number>(0.1);
  const [tfScore2, setTfScore2] = useState<number>(0.25);
  const [tfScore3, setTfScore3] = useState<number>(0.5);
  const [tfScore4, setTfScore4] = useState<number>(1.0);

  // Cổng Học Sinh Vào Làm Bài Trực Tuyến (Student Portal)
  const [activeAssignmentId, setActiveAssignmentId] = useState<string>(
    () => db.assignments[0]?.id || ""
  );
  const [selectedStudentIdForExam, setSelectedStudentIdForExam] = useState<string>("");
  const [guestStudentNameInput, setGuestStudentNameInput] = useState<string>("");
  const [examSessionStarted, setExamSessionStarted] = useState<boolean>(false);
  const [examSessionSubmitted, setExamSessionSubmitted] = useState<boolean>(false);
  const [practiceMistakeOnlyIds, setPracticeMistakeOnlyIds] = useState<string[] | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(5400);
  const [tabSwitchWarnings, setTabSwitchWarnings] = useState<number>(0);
  const [studentMcqAnswers, setStudentMcqAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [studentTfAnswers, setStudentTfAnswers] = useState<
    Record<string, Partial<Record<"a" | "b" | "c" | "d", boolean>>>
  >({});
  const [studentShortAnswers, setStudentShortAnswers] = useState<Record<string, string>>({});
  const [latestSubmissionResult, setLatestSubmissionResult] = useState<{
    submission: AzotaStudentSubmission;
    breakdown: ReturnType<typeof gradeAzotaStudentSubmission>["questionBreakdown"];
  } | null>(null);

  const [appliedMathQuery, setAppliedMathQuery] = useState<string>("");
  const [appliedMathGradeFilter, setAppliedMathGradeFilter] = useState<GradeLevel | "ALL">("ALL");

  const filteredAppliedMathQuestions = useMemo(() => {
    const payload = azotaMathRepo.getPayload();
    const kw = appliedMathQuery.trim().toLowerCase();
    const allQ: AppliedMathQuestion[] = [];
    for (const ex of payload.exams) {
      if (appliedMathGradeFilter !== "ALL" && ex.grade !== appliedMathGradeFilter) continue;
      for (const q of ex.questions) {
        if (kw) {
          const hay = `${q.promptLatex} ${q.solutionLatex} ${q.realWorldContext}`.toLowerCase();
          if (!hay.includes(kw)) continue;
        }
        allQ.push(q);
      }
    }
    return allQ.slice(0, 50);
  }, [appliedMathQuery, appliedMathGradeFilter]);

  // Lưu thay đổi xuống LocalStorage mỗi khi `db` cập nhật
  useEffect(() => {
    saveAzotaLocalDatabase(db);
  }, [db]);

  // Phím tắt Ctrl+B thu gọn/mở rộng Sidebar bên trái
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Đồng hồ đếm ngược & Giám sát chuyển Tab khi học sinh đang thi
  useEffect(() => {
    if (!examSessionStarted || examSessionSubmitted) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const onVisibilityChange = () => {
      if (document.hidden) {
        setTabSwitchWarnings((w) => w + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [examSessionStarted, examSessionSubmitted]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 4200);
  };

  const selectedClassroom = useMemo(
    () => db.classrooms.find((c) => c.id === selectedClassroomId) || db.classrooms[0],
    [db.classrooms, selectedClassroomId]
  );

  const filteredExams = useMemo(() => {
    const kw = examSearchQuery.trim().toLowerCase();
    return db.examLibrary.filter((ex) => {
      if (selectedGradeFilter !== "ALL" && ex.gradeLevel !== selectedGradeFilter) return false;
      if (selectedPurposeFilter !== "ALL" && ex.purposeId !== selectedPurposeFilter) return false;
      if (selectedOriginFilter !== "ALL" && ex.sourceOrigin !== selectedOriginFilter) return false;
      if (kw) {
        const hay = `${ex.title} ${ex.authorName} ${ex.hashId} ${ex.purposeName}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [db.examLibrary, selectedGradeFilter, selectedPurposeFilter, selectedOriginFilter, examSearchQuery]);

  const previewExam = useMemo(
    () => db.examLibrary.find((e) => e.id === previewExamId) || filteredExams[0] || db.examLibrary[0],
    [db.examLibrary, previewExamId, filteredExams]
  );

  const activeAssignment = useMemo(
    () => db.assignments.find((a) => a.id === activeAssignmentId) || db.assignments[0],
    [db.assignments, activeAssignmentId]
  );

  const activeExamForStudent = useMemo(() => {
    if (!activeAssignment) return db.examLibrary[0];
    return db.examLibrary.find((e) => e.id === activeAssignment.examId) || db.examLibrary[0];
  }, [activeAssignment, db.examLibrary]);

  const totalQuestionsInLocalDb = useMemo(
    () => db.examLibrary.reduce((sum, e) => sum + e.questionCount, 0),
    [db.examLibrary]
  );

  const totalStudentsInLocalDb = useMemo(
    () => db.classrooms.reduce((sum, c) => sum + c.students.length, 0),
    [db.classrooms]
  );

  // Thao tác Quản lý Lớp học
  const handleCreateClassroom = () => {
    const trimmed = newClassName.trim();
    if (!trimmed) {
      showToast("Vui lòng nhập tên lớp học (ví dụ: 12A2, 11B1)!");
      return;
    }
    const newId = String(Date.now()).slice(-7);
    const hashId = Math.random().toString(36).substring(2, 8);
    const created: AzotaClassroom = {
      id: newId,
      azotaClassroomId: Number(newId),
      hashId,
      name: trimmed,
      schoolYear: newClassYear,
      gradeLevel: newClassGrade,
      groupName: `Khối ${newClassGrade} — Năm học ${newClassYear}`,
      allowFreeChooseName: true,
      showMarkTableToStudent: true,
      allowSelfRegister: true,
      students: [],
      createdAt: new Date().toISOString(),
    };
    setDb((prev) => ({
      ...prev,
      classrooms: [created, ...prev.classrooms],
    }));
    setSelectedClassroomId(created.id);
    setNewClassName("");
    showToast(`Đã tạo lớp "${created.name}" (Mã lớp: #${created.hashId}) vào Local Data!`);
  };

  const handleAddSingleStudent = () => {
    if (!selectedClassroom) return;
    const name = singleStudentName.trim();
    if (!name) {
      showToast("Vui lòng nhập họ và tên học sinh!");
      return;
    }
    const seq = String(selectedClassroom.students.length + 1).padStart(2, "0");
    const prefix = `HS${selectedClassroom.name.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`;
    const newStudent: AzotaClassroomStudent = {
      id: `stu-${Date.now()}`,
      studentCode: `${prefix}${seq}`,
      fullName: name,
      gender: singleStudentGender,
      dateOfBirth: "01/01/2009",
      phone: singleStudentPhone.trim(),
      parentPhone: singleParentPhone.trim(),
      isVerifiedAccount: false,
      completedAssignments: 0,
      averageScore10: 0,
      lastActiveAt: new Date().toISOString(),
    };

    setDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === selectedClassroom.id ? { ...c, students: [...c.students, newStudent] } : c
      ),
    }));
    setSingleStudentName("");
    setSingleStudentPhone("");
    setSingleParentPhone("");
    showToast(`Đã thêm học sinh "${newStudent.fullName}" (${newStudent.studentCode}) vào Lớp ${selectedClassroom.name}!`);
  };

  const handleBatchImportStudents = () => {
    if (!selectedClassroom) return;
    const imported = parseStudentsFromExcelPaste(
      studentExcelInput,
      selectedClassroom.name,
      selectedClassroom.students.length
    );
    if (imported.length === 0) {
      showToast("Không tìm thấy dòng dữ liệu học sinh hợp lệ!");
      return;
    }
    setDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === selectedClassroom.id ? { ...c, students: [...c.students, ...imported] } : c
      ),
    }));
    showToast(`Đã nhập hàng loạt ${imported.length} học sinh vào Lớp ${selectedClassroom.name}!`);
  };

  const handleRemoveStudent = (studentId: string) => {
    if (!selectedClassroom) return;
    setDb((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === selectedClassroom.id
          ? { ...c, students: c.students.filter((s) => s.id !== studentId) }
          : c
      ),
    }));
    showToast("Đã xóa học sinh khỏi lớp.");
  };

  // Thao tác Tạo Đề Riêng Giáo Viên & Phiếu Bài Tập Toán Theo Ma Trận
  const handleCreateTeacherPrivateExam = () => {
    const parsedExam = parseTeacherRawTextToAzotaExam({
      title: customExamTitle,
      gradeLevel: customExamGrade,
      purposeName: customExamPurpose,
      durationMinutes: customExamDuration,
      authorName: currentUser?.displayName || db.authenticatedTeacherProfile.fullName,
      rawText: customExamRawText,
    });
    if (parsedExam.questions.length === 0) {
      showToast("Vui lòng nhập ít nhất 1 câu hỏi bắt đầu bằng 'Câu 1:'!");
      return;
    }
    setDb((prev) => ({
      ...prev,
      examLibrary: [parsedExam, ...prev.examLibrary],
    }));
    setPreviewExamId(parsedExam.id);
    setAssignExamId(parsedExam.id);
    onSyncExamToGlobalArena?.(parsedExam);
    showToast(
      `Đã tạo đề riêng "${parsedExam.title}" (${parsedExam.questionCount} câu: P1=${parsedExam.partCounts.part1Mcq}, P2=${parsedExam.partCounts.part2TrueFalse}, P3=${parsedExam.partCounts.part3ShortAnswer}) vào Thư viện Chuẩn!`
    );
    setActiveTab("exam_library");
  };

  const handleCreateMatrixWorksheet = () => {
    const worksheet = buildAzotaMathWorksheetFromMatrix({
      allExams: db.examLibrary,
      title: matrixTitle,
      gradeLevel: matrixGrade,
      topicKeyword: matrixKeyword,
      difficultyFilter: matrixDifficulty,
      part1Count: matrixPart1Count,
      part2Count: matrixPart2Count,
      part3Count: matrixPart3Count,
      durationMinutes: matrixDuration,
      authorName: currentUser?.displayName || db.authenticatedTeacherProfile.fullName,
    });
    if (worksheet.questions.length === 0) {
      showToast("Không tìm thấy câu hỏi phù hợp với bộ lọc ma trận. Hãy thử mở rộng từ khóa!");
      return;
    }
    setDb((prev) => ({
      ...prev,
      examLibrary: [worksheet, ...prev.examLibrary],
    }));
    setPreviewExamId(worksheet.id);
    setAssignExamId(worksheet.id);
    onSyncExamToGlobalArena?.(worksheet);
    showToast(
      `Đã rút Phiếu Bài Tập Toán "${worksheet.title}" (${worksheet.questionCount} câu chuẩn 3 phần) & lưu vào Local Data!`
    );
    setActiveTab("exam_library");
  };

  // Thao tác Giao Bài Tập / Đề Thi Cho Lớp Học (`SaveExamConfig`)
  const handlePublishAssignmentToStudents = () => {
    const targetExam = db.examLibrary.find((e) => e.id === assignExamId) || db.examLibrary[0];
    if (!targetExam) return;

    const shareCode = Math.random().toString(36).substring(2, 8);
    const newAssignment: AzotaAssignmentConfig = {
      id: `assign-${targetExam.azotaId}-${Date.now().toString().slice(-4)}`,
      shareCode,
      shareUrl: `https://toankhaisang.app/lam-bai/${shareCode}`,
      assignmentKind: assignKind,
      examId: targetExam.id,
      examTitle: targetExam.title,
      durationMinutes: assignKind === "homework" ? 0 : assignDuration,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
      password: assignPassword.trim() || undefined,
      whoAllow: assignWhoAllow,
      classroomIds: assignClassIds.length ? assignClassIds : [db.classrooms[0]?.id || "2694109"],
      assignedStudentIds: [],
      isTakeTestOnce: assignTakeOnce,
      mixQuestion: assignMixQuestion,
      fixGroupOrder: assignFixGroupOrder,
      autoMonitorAntiCheat: assignAutoMonitor,
      whenShowResult: assignWhenShowResult,
      whenShowAnswer: assignWhenShowAnswer,
      viewAnswerResultMinMark: assignMinMarkForAnswer,
      allowPracticeMistake: assignAllowPracticeMistake,
      trueFalseScoreScale: {
        correct1Point: tfScore1,
        correct2Point: tfScore2,
        correct3Point: tfScore3,
        correct4Point: tfScore4,
      },
      part1TotalPoints: 3.0,
      part2TotalPoints: 4.0,
      part3TotalPoints: 3.0,
      createdAt: new Date().toISOString(),
    };

    setDb((prev) => ({
      ...prev,
      assignments: [newAssignment, ...prev.assignments],
    }));
    setActiveAssignmentId(newAssignment.id);
    showToast(
      `Đã phát hành ${assignKind === "exam" ? "Đề thi" : "Bài tập"} "${targetExam.title}" — Mã Link/QR: #${newAssignment.shareCode}!`
    );
  };

  // Thao tác Học sinh vào phòng làm bài & nộp bài
  const handleStartStudentExamSession = (mistakeQuestionIds: string[] | null = null) => {
    if (!activeExamForStudent) return;
    setPracticeMistakeOnlyIds(mistakeQuestionIds);
    setStudentMcqAnswers({});
    setStudentTfAnswers({});
    setStudentShortAnswers({});
    setTabSwitchWarnings(0);
    setExamSessionSubmitted(false);
    setLatestSubmissionResult(null);
    const durMins =
      activeAssignment && activeAssignment.durationMinutes > 0
        ? activeAssignment.durationMinutes
        : activeExamForStudent.durationMinutes || 90;
    setRemainingSeconds(durMins * 60);
    setExamSessionStarted(true);
  };

  const handleSubmitStudentExamSession = () => {
    if (!activeExamForStudent) return;
    const targetClassId = activeAssignment?.classroomIds[0] || selectedClassroom?.id || "2694109";
    const targetClass = db.classrooms.find((c) => c.id === targetClassId) || db.classrooms[0];
    const pickedStudent = targetClass?.students.find((s) => s.id === selectedStudentIdForExam);

    const studentName =
      pickedStudent?.fullName ||
      guestStudentNameInput.trim() ||
      currentUser?.displayName ||
      "Học sinh Toán Khai Sáng";
    const studentCode = pickedStudent?.studentCode || "HS-GUEST";

    const graded = gradeAzotaStudentSubmission({
      exam: activeExamForStudent,
      assignment: activeAssignment,
      mcqAnswers: studentMcqAnswers,
      trueFalseAnswers: studentTfAnswers,
      shortAnswers: studentShortAnswers,
    });

    const durMins =
      activeAssignment && activeAssignment.durationMinutes > 0
        ? activeAssignment.durationMinutes
        : activeExamForStudent.durationMinutes || 90;
    const elapsedSeconds = Math.max(15, durMins * 60 - remainingSeconds);

    const newSubmission: AzotaStudentSubmission = {
      id: `sub-${Date.now()}`,
      assignmentId: activeAssignment?.id || "direct-practice",
      examId: activeExamForStudent.id,
      classroomId: targetClass?.id || "2694109",
      studentId: pickedStudent?.id || `guest-${Date.now()}`,
      studentName,
      studentCode,
      startedAt: new Date(Date.now() - elapsedSeconds * 1000).toISOString(),
      submittedAt: new Date().toISOString(),
      durationSeconds: elapsedSeconds,
      tabSwitchCount: tabSwitchWarnings,
      score10: graded.score10,
      part1Score: graded.part1Score,
      part2Score: graded.part2Score,
      part3Score: graded.part3Score,
      correctMcqCount: graded.correctMcqCount,
      totalMcqCount: graded.totalMcqCount,
      mcqAnswers: studentMcqAnswers,
      trueFalseAnswers: studentTfAnswers,
      shortAnswers: studentShortAnswers,
      teacherRemark:
        graded.score10 >= 9
          ? "Xuất sắc! Nắm rất vững kiến thức cả 3 phần."
          : graded.score10 >= 7.5
          ? "Khá tốt! Hãy xem kỹ lời giải các mệnh đề Đúng/Sai và Trả lời ngắn bị sai."
          : "Cần bấm 'Làm lại các câu sai' để củng cố ngay lỗ hổng kiến thức.",
    };

    setDb((prev) => ({
      ...prev,
      submissions: [newSubmission, ...prev.submissions],
      classrooms: prev.classrooms.map((c) => {
        if (c.id !== targetClass?.id || !pickedStudent) return c;
        return {
          ...c,
          students: c.students.map((st) => {
            if (st.id !== pickedStudent.id) return st;
            const totalDone = st.completedAssignments + 1;
            const newAvg = Number(
              ((st.averageScore10 * st.completedAssignments + graded.score10) / totalDone).toFixed(2)
            );
            return {
              ...st,
              completedAssignments: totalDone,
              averageScore10: newAvg,
              lastActiveAt: new Date().toISOString(),
            };
          }),
        };
      }),
    }));

    setLatestSubmissionResult({
      submission: newSubmission,
      breakdown: graded.questionBreakdown,
    });
    setExamSessionSubmitted(true);
    saveUserExamAttempt({
      attemptId: newSubmission.id,
      examId: newSubmission.examId,
      userId: currentUser?.uid || newSubmission.studentId,
      startedAt: newSubmission.startedAt,
      submittedAt: newSubmission.submittedAt,
      score10: graded.score10,
      answers: { ...studentMcqAnswers, ...studentShortAnswers },
      isCompleted: true,
    });
    void syncCompletedExamAttemptUseCase({
      examId: newSubmission.examId,
      examTitle: activeExamForStudent.title,
      score10: graded.score10,
      totalQuestions: activeExamForStudent.questions.length,
      completedAt: newSubmission.submittedAt,
      answers: { ...studentMcqAnswers, ...studentShortAnswers },
    });
    showToast(`Nộp bài thành công! Điểm của ${studentName}: ${graded.score10}/10 điểm.`);
  };

  const questionsToDisplayInStudentPortal = useMemo(() => {
    if (!activeExamForStudent) return [];
    if (practiceMistakeOnlyIds && practiceMistakeOnlyIds.length > 0) {
      const set = new Set(practiceMistakeOnlyIds);
      return activeExamForStudent.questions.filter((q) => set.has(q.id));
    }
    return activeExamForStudent.questions;
  }, [activeExamForStudent, practiceMistakeOnlyIds]);

  const formatTimeMmSs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Thanh thông báo Toast nổi */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md bg-blue-900 text-white px-4 py-3 rounded-xl shadow-2xl border border-blue-700 flex items-center gap-3 animate-bounce">
          <span className="text-xl">✅</span>
          <p className="text-sm font-medium leading-snug">{toastMsg}</p>
        </div>
      )}

      {/* Top Header Bar chuẩn giao diện Azota Teacher Dashboard */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((p) => !p)}
            title="Thu gọn / Mở rộng Menu trái (Ctrl+B)"
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <span>{sidebarCollapsed ? "»" : "«"}</span>
            <span className="hidden sm:inline">{sidebarCollapsed ? "Mở Menu" : "Thu gọn"}</span>
          </button>

          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white font-extrabold flex items-center justify-center text-lg shadow-xs">
              A
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-slate-900 text-base sm:text-lg leading-tight">
                  Azota LMS × Toán Khai Sáng
                </h1>
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                  Local Data Engine v1.0
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Quản lý Lớp học • Kho Đề Thi Chuẩn 3 Phần • Giao Bài Tập Qua Link/QR • Bảng Điểm & OMR
              </p>
            </div>
          </div>
        </div>

        {/* Cụm chỉ số nhanh & thông tin tài khoản Giáo viên */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="hidden md:flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700">
            <span>📚 Kho đề Local: <b>{db.examLibrary.length} đề</b> ({totalQuestionsInLocalDb} câu)</span>
            <span className="text-slate-300">|</span>
            <span>🏫 Lớp học: <b>{db.classrooms.length} lớp</b> ({totalStudentsInLocalDb} HS)</span>
            <span className="text-slate-300">|</span>
            <span>📤 Đã giao: <b>{db.assignments.length} bài</b></span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("student_exam_portal")}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            👨‍🎓 Cổng Học Sinh Làm Bài
          </button>

          <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
            <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs">
              GV
            </div>
            <div className="text-left hidden sm:block">
              <div className="text-xs font-bold text-slate-800 leading-tight">
                {currentUser?.displayName || db.authenticatedTeacherProfile.fullName}
              </div>
              <div className="text-[11px] text-slate-500 leading-tight">
                Giáo viên (ID: {db.authenticatedTeacherProfile.userId})
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Khung Main Body: Left Sidebar (Thu gọn được) + Main Content */}
      <div className="flex-1 flex min-h-0">
        {/* Left Navigation Sidebar */}
        <aside
          className={`${
            sidebarCollapsed ? "w-16" : "w-64"
          } bg-white border-r border-slate-200 shrink-0 transition-all duration-200 flex flex-col justify-between p-2.5`}
        >
          <nav className="space-y-1">
            {[
              {
                id: "dashboard_welcome" as AzotaMainNavTab,
                icon: "🏠",
                label: "Màn hình chính Azota",
                badge: "Welcome",
              },
              {
                id: "classroom_manager" as AzotaMainNavTab,
                icon: "🏫",
                label: "Quản lý Lớp & Học sinh",
                badge: `${db.classrooms.length} lớp`,
              },
              {
                id: "exam_library" as AzotaMainNavTab,
                icon: "📚",
                label: "Kho Đề Thi Chuẩn Azota",
                badge: `${db.examLibrary.length} đề`,
              },
              {
                id: "teacher_private_exams" as AzotaMainNavTab,
                icon: "✍️",
                label: "Tạo Đề Riêng & Phiếu Toán",
                badge: "Ma trận",
              },
              {
                id: "assignment_config" as AzotaMainNavTab,
                icon: "📤",
                label: "Giao Bài Tập / Đề Thi (QR)",
                badge: `${db.assignments.length}`,
              },
              {
                id: "student_exam_portal" as AzotaMainNavTab,
                icon: "👨‍🎓",
                label: "Phòng Làm Bài Học Sinh",
                badge: "Online",
              },
              {
                id: "gradebook_omr" as AzotaMainNavTab,
                icon: "📊",
                label: "Bảng Điểm & Phiếu Tô OMR",
                badge: `${db.submissions.length}`,
              },
              {
                id: "applied_math_explorer" as AzotaMainNavTab,
                icon: "📐",
                label: "Kho Toán Thực Tế (RAM Repo)",
                badge: "338 câu",
              },
              {
                id: "local_data_harvester" as AzotaMainNavTab,
                icon: "🔄",
                label: "Đồng Bộ Local Data & API",
                badge: "REA",
              },
            ].map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={item.label}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition cursor-pointer ${
                    isActive
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span className="text-base shrink-0">{item.icon}</span>
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </div>
                  {!sidebarCollapsed && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
                        isActive ? "bg-blue-800 text-blue-100" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {!sidebarCollapsed && (
            <div className="mt-4 p-3 rounded-xl bg-blue-50 border border-blue-100 text-xs text-blue-900 space-y-2">
              <div className="font-bold flex items-center justify-between">
                <span>💾 Dữ liệu Local</span>
                <span className="text-[10px] bg-blue-200 text-blue-900 px-1.5 py-0.5 rounded">
                  Offline-Ready
                </span>
              </div>
              <p className="text-[11px] text-blue-700 leading-relaxed">
                Mọi đề thi, lớp học, bài giao và bảng điểm được lưu tự động vào LocalStorage của ứng dụng.
              </p>
              <div className="flex gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => exportAzotaLocalDatabaseJson(db)}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[11px] cursor-pointer"
                >
                  ⬇ Tải JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fresh = resetAzotaLocalDatabaseToSeed();
                    setDb(fresh);
                    showToast("Đã khôi phục kho dữ liệu chuẩn từ azota-seed-data.json!");
                  }}
                  className="py-1.5 px-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-[11px] cursor-pointer"
                >
                  Khôi phục
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {/* =====================================================================
              TAB 1: MÀN HÌNH CHÍNH AZOTA (`dashboard-welcome`)
             ===================================================================== */}
          {activeTab === "dashboard_welcome" && (
            <div className="max-w-6xl mx-auto space-y-6">
              {/* Banner Chào mừng chuẩn Azota */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                    Chào mừng bạn đến với Azota × Toán Khai Sáng 🎉
                  </h2>
                  <p className="text-sm text-slate-600">
                    Bạn có thể tạo{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setAssignKind("homework");
                        setActiveTab("assignment_config");
                      }}
                      className="text-blue-600 font-bold underline cursor-pointer"
                    >
                      Bài tập
                    </button>
                    ,{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setAssignKind("exam");
                        setActiveTab("teacher_private_exams");
                      }}
                      className="text-blue-600 font-bold underline cursor-pointer"
                    >
                      Đề thi
                    </button>{" "}
                    hoặc{" "}
                    <button
                      type="button"
                      onClick={() => setActiveTab("gradebook_omr")}
                      className="text-blue-600 font-bold underline cursor-pointer"
                    >
                      Bảng đáp án
                    </button>{" "}
                    để học sinh thi online hoặc offline bằng phiếu tô trắc nghiệm.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("exam_library")}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    📚 Mở Kho Đề Chuẩn ({db.examLibrary.length} đề)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("classroom_manager")}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    🏫 Quản Lý Lớp {selectedClassroom?.name}
                  </button>
                </div>
              </div>

              {/* 4 Ô Bắt đầu ngay đúng cấu trúc `https://azota.vn/vi/admin/dashboard-welcome` */}
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-3">
                  Bắt đầu ngay (Chuẩn quy trình Giáo viên Azota)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div
                    onClick={() => {
                      setCreatorSubMode("text_parser");
                      setActiveTab("teacher_private_exams");
                    }}
                    className="bg-white hover:border-blue-500 border border-slate-200 rounded-2xl p-5 shadow-xs transition cursor-pointer group"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-2xl mb-3 group-hover:scale-105 transition">
                      📄
                    </div>
                    <h4 className="font-bold text-slate-900 text-base mb-1">
                      Tạo bài tập hoặc đề thi
                    </h4>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Soạn hoặc dán đề riêng từ Word / LaTeX, tự động nhận diện đủ 3 phần (4 phương án, Đúng/Sai, Trả lời ngắn).
                    </p>
                  </div>

                  <div
                    onClick={() => {
                      setCreatorSubMode("matrix_worksheet");
                      setActiveTab("teacher_private_exams");
                    }}
                    className="bg-white hover:border-indigo-500 border border-slate-200 rounded-2xl p-5 shadow-xs transition cursor-pointer group"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-2xl mb-3 group-hover:scale-105 transition">
                      🧮
                    </div>
                    <h4 className="font-bold text-slate-900 text-base mb-1">
                      Tạo phiếu bài tập Toán
                    </h4>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Rút phiếu bài tập Toán Khối 10–11–12 theo chương bài và ma trận nhận thức (NB / TH / VD / VDC).
                    </p>
                  </div>

                  <div
                    onClick={() => setActiveTab("exam_library")}
                    className="bg-white hover:border-emerald-500 border border-slate-200 rounded-2xl p-5 shadow-xs transition cursor-pointer group"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-2xl mb-3 group-hover:scale-105 transition">
                      🏛️
                    </div>
                    <h4 className="font-bold text-slate-900 text-base mb-1">
                      Tải đề từ kho đề Azota
                    </h4>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Khai thác sẵn {db.examLibrary.length} bộ đề Toán thực tế ({totalQuestionsInLocalDb} câu chuẩn LaTeX) đã lưu trong Local Data.
                    </p>
                  </div>

                  <div
                    onClick={() => setActiveTab("assignment_config")}
                    className="bg-white hover:border-amber-500 border border-slate-200 rounded-2xl p-5 shadow-xs transition cursor-pointer group"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-2xl mb-3 group-hover:scale-105 transition">
                      📲
                    </div>
                    <h4 className="font-bold text-slate-900 text-base mb-1">
                      Giao bài cho lớp qua Link / QR
                    </h4>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Giao đề cho Lớp 12A hoặc gửi link rút gọn qua Zalo để học sinh vào làm ngay, tự động chấm điểm 3 phần.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bảng tổng quan nhanh Lớp học & Đề đã giao */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Cột trái: Các lớp học đang quản lý */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-900 text-base">
                        🏫 Lớp học của tôi ({db.classrooms.length} lớp)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Đồng bộ từ `/api/ListClassroom/GetClassroomGroupData`
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("classroom_manager")}
                      className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      Quản lý lớp →
                    </button>
                  </div>

                  <div className="space-y-3">
                    {db.classrooms.map((cls) => (
                      <div
                        key={cls.id}
                        className="p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 flex items-center justify-between gap-3 bg-slate-50/60"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-900 text-sm">
                              Lớp {cls.name}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-semibold">
                              Mã lớp: #{cls.hashId}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Năm học {cls.schoolYear}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">
                            Sĩ số: <b>{cls.students.length} học sinh</b> • {cls.groupName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClassroomId(cls.id);
                              setActiveTab("classroom_manager");
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            Danh sách HS
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAssignClassIds([cls.id]);
                              setActiveTab("assignment_config");
                            }}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                          >
                            Giao bài
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Cột phải: Các bài tập / đề thi đang mở cho học sinh */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-900 text-base">
                        📤 Bài tập & Đề thi đã giao cho Học sinh ({db.assignments.length})
                      </h3>
                      <p className="text-xs text-slate-500">
                        Bấm &quot;Học sinh làm thử&quot; để mở ngay màn hình làm bài của học sinh
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("assignment_config")}
                      className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      + Giao đề mới →
                    </button>
                  </div>

                  <div className="space-y-3">
                    {db.assignments.map((asg) => {
                      const subCount = db.submissions.filter(
                        (s) => s.assignmentId === asg.id
                      ).length;
                      return (
                        <div
                          key={asg.id}
                          className="p-3.5 rounded-xl border border-slate-200 hover:border-emerald-400 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase ${
                                  asg.assignmentKind === "exam"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-emerald-100 text-emerald-700"
                                }`}
                              >
                                {asg.assignmentKind === "exam" ? "Đề thi" : "Bài tập"}
                              </span>
                              <span className="font-bold text-slate-900 text-sm">
                                {asg.examTitle}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap">
                              <span>🔗 Mã: <b>#{asg.shareCode}</b></span>
                              <span>
                                ⏱ {asg.durationMinutes > 0 ? `${asg.durationMinutes} phút` : "Không giới hạn"}
                              </span>
                              <span>✅ Đã nộp: <b>{subCount} lượt</b></span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(asg.shareUrl);
                                showToast(`Đã copy link giao bài: ${asg.shareUrl}`);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              📋 Copy Link
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveAssignmentId(asg.id);
                                setExamSessionStarted(false);
                                setActiveTab("student_exam_portal");
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
                            >
                              👨‍🎓 Học sinh làm bài
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 2: QUẢN LÝ LỚP HỌC & HỌC SINH (`/vi/admin/student/manage-classroom/0`)
             ===================================================================== */}
          {activeTab === "classroom_manager" && (
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    🏫 Quản Lý Lớp Học & Sĩ Số Học Sinh (Chuẩn Azota Classroom)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tạo lớp theo năm học, nhập danh sách học sinh từ Excel, cấp mã báo danh tự động và theo dõi điểm trung bình.
                  </p>
                </div>

                {/* Form tạo lớp mới nhanh */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                    placeholder="Tên lớp mới (VD: 12A2)..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
                  />
                  <select
                    value={newClassGrade}
                    onChange={(e) => setNewClassGrade(Number(e.target.value) as 10 | 11 | 12)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value={12}>Khối 12</option>
                    <option value={11}>Khối 11</option>
                    <option value={10}>Khối 10</option>
                  </select>
                  <select
                    value={newClassYear}
                    onChange={(e) => setNewClassYear(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="2026 - 2027">2026 - 2027</option>
                    <option value="2025 - 2026">2025 - 2026</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateClassroom}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Thêm lớp học
                  </button>
                </div>
              </div>

              {/* Thanh chọn Lớp học */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {db.classrooms.map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setSelectedClassroomId(cls.id)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 shrink-0 cursor-pointer ${
                      selectedClassroom?.id === cls.id
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <span>Lớp {cls.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                        selectedClassroom?.id === cls.id
                          ? "bg-blue-800 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {cls.students.length} HS
                    </span>
                  </button>
                ))}
              </div>

              {selectedClassroom && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Cột 1 & 2: Danh sách học sinh trong lớp */}
                  <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-extrabold text-slate-900 text-base">
                            Danh sách học sinh Lớp {selectedClassroom.name}
                          </h3>
                          <span className="text-xs px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                            Mã định danh Azota: #{selectedClassroom.hashId}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Sĩ số: <b>{selectedClassroom.students.length} học sinh</b> • Năm học:{" "}
                          {selectedClassroom.schoolYear}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            exportClassroomGradebookToCsv({
                              classroom: selectedClassroom,
                              submissions: db.submissions.filter(
                                (s) => s.classroomId === selectedClassroom.id
                              ),
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold cursor-pointer"
                        >
                          📊 Xuất Excel điểm lớp
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAssignClassIds([selectedClassroom.id]);
                            setActiveTab("assignment_config");
                          }}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                        >
                          📤 Giao đề cho lớp này
                        </button>
                      </div>
                    </div>

                    {/* Bảng học sinh */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                            <th className="py-2.5 px-3 font-bold">Mã HS</th>
                            <th className="py-2.5 px-3 font-bold">Họ và tên học sinh</th>
                            <th className="py-2.5 px-3 font-bold">Giới tính</th>
                            <th className="py-2.5 px-3 font-bold">SĐT HS / Phụ huynh</th>
                            <th className="py-2.5 px-3 font-bold text-center">Đã làm</th>
                            <th className="py-2.5 px-3 font-bold text-center">Điểm TB</th>
                            <th className="py-2.5 px-3 font-bold text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedClassroom.students.map((stu) => (
                            <tr key={stu.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono font-bold text-blue-700">
                                {stu.studentCode}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {stu.fullName}
                                {stu.isVerifiedAccount && (
                                  <span
                                    title="Đã xác thực tài khoản"
                                    className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700"
                                  >
                                    ✓ Đã liên kết
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{stu.gender}</td>
                              <td className="py-2.5 px-3 text-slate-600">
                                <div>HS: {stu.phone || "—"}</div>
                                <div className="text-[11px] text-slate-400">
                                  PH: {stu.parentPhone || "—"}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center font-semibold">
                                {stu.completedAssignments} đề
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-full font-bold ${
                                    stu.averageScore10 >= 8.5
                                      ? "bg-emerald-100 text-emerald-800"
                                      : stu.averageScore10 >= 7.0
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-amber-100 text-amber-800"
                                  }`}
                                >
                                  {stu.averageScore10.toFixed(2)}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedStudentIdForExam(stu.id);
                                    setActiveTab("student_exam_portal");
                                  }}
                                  className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold cursor-pointer"
                                >
                                  Thi thử
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStudent(stu.id)}
                                  className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold cursor-pointer"
                                >
                                  Xóa
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Cột 3: Thêm từng học sinh hoặc Nhập hàng loạt từ Excel */}
                  <div className="space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                      <h4 className="font-bold text-slate-900 text-sm">
                        ➕ Thêm học sinh vào Lớp {selectedClassroom.name}
                      </h4>
                      <input
                        type="text"
                        value={singleStudentName}
                        onChange={(e) => setSingleStudentName(e.target.value)}
                        placeholder="Họ và tên học sinh..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={singleStudentGender}
                          onChange={(e) => setSingleStudentGender(e.target.value as "Nam" | "Nữ")}
                          className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                        </select>
                        <input
                          type="text"
                          value={singleStudentPhone}
                          onChange={(e) => setSingleStudentPhone(e.target.value)}
                          placeholder="SĐT học sinh..."
                          className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        />
                      </div>
                      <input
                        type="text"
                        value={singleParentPhone}
                        onChange={(e) => setSingleParentPhone(e.target.value)}
                        placeholder="SĐT Phụ huynh (nhận báo cáo Zalo)..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddSingleStudent}
                        className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                      >
                        + Lưu học sinh vào lớp
                      </button>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                      <h4 className="font-bold text-slate-900 text-sm">
                        📋 Nhập nhanh danh sách từ Excel / CSV
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Mỗi dòng: <code>Họ tên | Giới tính | Ngày sinh | SĐT HS | SĐT PH</code>
                      </p>
                      <textarea
                        rows={4}
                        value={studentExcelInput}
                        onChange={(e) => setStudentExcelInput(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleBatchImportStudents}
                        className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                      >
                        ⚡ Nhập hàng loạt vào Lớp {selectedClassroom.name}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =====================================================================
              TAB 3: KHO ĐỀ THI CHUẨN AZOTA (`exam_library`)
             ===================================================================== */}
          {activeTab === "exam_library" && (
            <div className="max-w-7xl mx-auto space-y-5">
              {/* Thanh bộ lọc đa chiều */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedGradeFilter}
                    onChange={(e) =>
                      setSelectedGradeFilter(
                        e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                      )
                    }
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="ALL">Tất cả Khối (10, 11, 12)</option>
                    <option value={12}>Khối 12 (THPT Quốc Gia)</option>
                    <option value={11}>Khối 11</option>
                    <option value={10}>Khối 10</option>
                  </select>

                  <select
                    value={selectedPurposeFilter}
                    onChange={(e) =>
                      setSelectedPurposeFilter(
                        e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                      )
                    }
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="ALL">Tất cả Kỳ thi / Mục đích</option>
                    {db.examPurposes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.description}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedOriginFilter}
                    onChange={(e) => setSelectedOriginFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="ALL">Tất cả nguồn đề ({db.examLibrary.length})</option>
                    <option value="azota_market">Đề chuẩn Chợ tài liệu Azota</option>
                    <option value="teacher_private">Đề riêng của Giáo viên</option>
                    <option value="matrix_worksheet">Phiếu bài tập Toán rút từ Ma trận</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 flex-1 max-w-md">
                  <input
                    type="text"
                    value={examSearchQuery}
                    onChange={(e) => setExamSearchQuery(e.target.value)}
                    placeholder="Tìm theo tên đề, giáo viên, mã hash (#ehjh1f, #uqq8z0)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              {/* Khung 2 cột: Danh sách bộ đề bên trái + Chi tiết câu hỏi & Đáp án bên phải */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Cột trái (5/12): Danh sách đề */}
                <div className="lg:col-span-5 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
                  {filteredExams.map((ex) => {
                    const isSelected = previewExam?.id === ex.id;
                    return (
                      <div
                        key={ex.id}
                        onClick={() => setPreviewExamId(ex.id)}
                        className={`p-4 rounded-2xl border transition cursor-pointer ${
                          isSelected
                            ? "bg-blue-50/80 border-blue-600 shadow-xs"
                            : "bg-white border-slate-200 hover:border-blue-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold">
                              Khối {ex.gradeLevel}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono font-bold">
                              #{ex.hashId}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                              {ex.purposeName}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500 font-semibold">
                            {ex.questionCount} câu
                          </span>
                        </div>

                        <h4 className="font-bold text-slate-900 text-sm leading-snug mb-1.5">
                          {ex.title}
                        </h4>

                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>GV: <b>{ex.authorName}</b></span>
                          <span>
                            P1: <b>{ex.partCounts.part1Mcq}</b> • P2:{" "}
                            <b>{ex.partCounts.part2TrueFalse}</b> • P3:{" "}
                            <b>{ex.partCounts.part3ShortAnswer}</b>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Cột phải (7/12): Chi tiết Đề thi đang chọn */}
                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs max-h-[75vh] overflow-y-auto space-y-4">
                  {previewExam ? (
                    <>
                      <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs px-2.5 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold">
                              Khối {previewExam.gradeLevel} • {previewExam.subjectName}
                            </span>
                            <span className="text-xs text-slate-500 font-mono">
                              Mã Azota: #{previewExam.hashId}
                            </span>
                          </div>
                          <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                            {previewExam.title}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Tác giả: <b>{previewExam.authorName}</b> • Thời gian:{" "}
                            <b>{previewExam.durationMinutes} phút</b> • Cấu trúc:{" "}
                            <b>
                              Phần I ({previewExam.partCounts.part1Mcq} câu) + Phần II (
                              {previewExam.partCounts.part2TrueFalse} câu Đúng/Sai) + Phần III (
                              {previewExam.partCounts.part3ShortAnswer} câu Trả lời ngắn)
                            </b>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => downloadAzotaExamAsWordDoc(previewExam, true)}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                          >
                            📝 Tải file Word (.doc)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAssignExamId(previewExam.id);
                              setActiveTab("assignment_config");
                            }}
                            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                          >
                            📤 Giao đề này cho Lớp
                          </button>
                        </div>
                      </div>

                      {/* Danh sách câu hỏi trong đề */}
                      <div className="space-y-4">
                        {previewExam.questions.map((q, idx) => (
                          <div
                            key={q.id}
                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-xs font-bold">
                                  Câu {idx + 1}
                                </span>
                                <span className="text-[11px] px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">
                                  {q.format === "mcq"
                                    ? "Phần I — Trắc nghiệm 4 lựa chọn"
                                    : q.format === "true_false"
                                    ? "Phần II — Đúng/Sai 4 mệnh đề"
                                    : "Phần III — Trả lời ngắn"}
                                </span>
                                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                                  {q.difficulty}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-500 truncate max-w-xs">
                                {q.questionCategory}
                              </span>
                            </div>

                            <p className="text-sm text-slate-900 font-medium whitespace-pre-line leading-relaxed">
                              {q.content}
                            </p>

                            {q.imageUrls?.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {q.imageUrls.map((imgUrl, iIdx) => (
                                  <img
                                    key={iIdx}
                                    src={imgUrl}
                                    alt={`Hình câu ${idx + 1}`}
                                    className="max-h-44 rounded-lg border border-slate-200 bg-white p-1"
                                  />
                                ))}
                              </div>
                            )}

                            {/* Hiển thị Phương án hoặc Mệnh đề Đúng/Sai hoặc Đáp số ngắn */}
                            {q.format === "mcq" && q.options && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {q.options.map((opt) => {
                                  const isCorrect = opt.id === q.correctOptionId;
                                  return (
                                    <div
                                      key={opt.id}
                                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                                        isCorrect
                                          ? "bg-emerald-50 border-emerald-400 text-emerald-950 font-bold"
                                          : "bg-white border-slate-200 text-slate-700"
                                      }`}
                                    >
                                      <span
                                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                          isCorrect
                                            ? "bg-emerald-600 text-white"
                                            : "bg-slate-100 text-slate-700"
                                        }`}
                                      >
                                        {opt.id}
                                      </span>
                                      <span className="leading-snug">{opt.text}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {q.format === "true_false" && q.statements && (
                              <div className="space-y-1.5 pt-1">
                                {q.statements.map((st) => (
                                  <div
                                    key={st.id}
                                    className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs flex items-center justify-between gap-3"
                                  >
                                    <div>
                                      <b className="text-blue-700 mr-1.5">{st.id})</b>
                                      <span>{st.text}</span>
                                    </div>
                                    <span
                                      className={`px-2 py-0.5 rounded font-bold shrink-0 ${
                                        st.isTrue
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-rose-100 text-rose-800"
                                      }`}
                                    >
                                      {st.isTrue ? "ĐÚNG" : "SAI"}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {q.format === "short_answer" && (
                              <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 font-bold">
                                🎯 Đáp số chuẩn: <span className="font-mono text-sm">{q.shortAnswerValue || "Xem lời giải"}</span>
                              </div>
                            )}

                            {q.explanation && (
                              <details className="text-xs bg-white rounded-lg border border-slate-200 p-2.5">
                                <summary className="font-bold text-blue-700 cursor-pointer">
                                  💡 Xem lời giải chi tiết từ Azota
                                </summary>
                                <div className="mt-2 text-slate-700 whitespace-pre-line leading-relaxed">
                                  {q.explanation}
                                </div>
                              </details>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">Chọn một đề thi bên trái để xem chi tiết.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 4: TẠO ĐỀ RIÊNG CỦA GIÁO VIÊN & PHIẾU BÀI TẬP TOÁN (`teacher_private_exams`)
             ===================================================================== */}
          {activeTab === "teacher_private_exams" && (
            <div className="max-w-5xl mx-auto space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    ✍️ Tạo Đề Riêng Của Giáo Viên & Phiếu Bài Tập Toán Theo Ma Trận
                  </h2>
                  <p className="text-xs text-slate-500">
                    Mọi bộ đề giáo viên tạo sẽ được lưu trực tiếp vào Kho Đề Thi Chuẩn (Local Data) và sẵn sàng giao ngay cho học sinh.
                  </p>
                </div>

                <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setCreatorSubMode("text_parser")}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      creatorSubMode === "text_parser"
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600"
                    }`}
                  >
                    📄 Soạn / Dán Đề Từ Word & LaTeX
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatorSubMode("matrix_worksheet")}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      creatorSubMode === "matrix_worksheet"
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600"
                    }`}
                  >
                    🧮 Tạo Phiếu Bài Tập Toán Theo Ma Trận
                  </button>
                </div>
              </div>

              {creatorSubMode === "text_parser" ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Tên Đề thi / Bài tập riêng của Giáo viên
                      </label>
                      <input
                        type="text"
                        value={customExamTitle}
                        onChange={(e) => setCustomExamTitle(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Khối lớp
                      </label>
                      <select
                        value={customExamGrade}
                        onChange={(e) => setCustomExamGrade(Number(e.target.value) as 10 | 11 | 12)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value={12}>Khối 12</option>
                        <option value={11}>Khối 11</option>
                        <option value={10}>Khối 10</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Thời gian (phút)
                      </label>
                      <input
                        type="number"
                        value={customExamDuration}
                        onChange={(e) => setCustomExamDuration(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700">
                        Nội dung câu hỏi (Đặt dấu <code>*</code> trước đáp án đúng A/B/C/D hoặc mệnh đề Đúng a/b/c/d; hoặc ghi <code>Đáp số: ...</code> cho câu trả lời ngắn)
                      </label>
                      <button
                        type="button"
                        onClick={() => setCustomExamRawText(SAMPLE_TEACHER_PASTE_TEXT)}
                        className="text-xs text-blue-600 font-semibold hover:underline cursor-pointer"
                      >
                        Nạp mẫu 3 phần chuẩn
                      </button>
                    </div>
                    <textarea
                      rows={13}
                      value={customExamRawText}
                      onChange={(e) => setCustomExamRawText(e.target.value)}
                      className="w-full p-3.5 rounded-xl border border-slate-300 text-xs font-mono leading-relaxed"
                    />
                  </div>

                  <div className="flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={handleCreateTeacherPrivateExam}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      🚀 Phân Tích & Lưu Vào Thư Viện Đề Thi Chuẩn
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Tiêu đề Phiếu Bài Tập Toán
                      </label>
                      <input
                        type="text"
                        value={matrixTitle}
                        onChange={(e) => setMatrixTitle(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Khối lớp
                      </label>
                      <select
                        value={matrixGrade}
                        onChange={(e) =>
                          setMatrixGrade(
                            e.target.value === "ALL" ? "ALL" : (Number(e.target.value) as 10 | 11 | 12)
                          )
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value={12}>Khối 12</option>
                        <option value={11}>Khối 11</option>
                        <option value={10}>Khối 10</option>
                        <option value="ALL">Tổng hợp cả 3 khối</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Từ khóa Chuyên đề / Chương (VD: đạo hàm, cực trị, hình chóp, phương trình...)
                      </label>
                      <input
                        type="text"
                        value={matrixKeyword}
                        onChange={(e) => setMatrixKeyword(e.target.value)}
                        placeholder="Để trống nếu muốn lấy toàn bộ chương..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Cấp độ nhận thức (Bloom Taxonomy)
                      </label>
                      <select
                        value={matrixDifficulty}
                        onChange={(e) =>
                          setMatrixDifficulty(e.target.value as AzotaDifficultyLevel | "ALL")
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="ALL">Đầy đủ 4 cấp độ (NB + TH + VD + VDC)</option>
                        <option value="nhan_biet">Nhận biết (NB)</option>
                        <option value="thong_hieu">Thông hiểu (TH)</option>
                        <option value="van_dung">Vận dụng (VD)</option>
                        <option value="van_dung_cao">Vận dụng cao (VDC)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                      <label className="block text-[11px] font-bold text-blue-900 mb-1">
                        Số câu Phần I (4 phương án)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        value={matrixPart1Count}
                        onChange={(e) => setMatrixPart1Count(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                      <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                        Số câu Phần II (Đúng/Sai 4 ý)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={matrixPart2Count}
                        onChange={(e) => setMatrixPart2Count(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                        Số câu Phần III (Trả lời ngắn)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        value={matrixPart3Count}
                        onChange={(e) => setMatrixPart3Count(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                      <label className="block text-[11px] font-bold text-slate-800 mb-1">
                        Thời gian làm bài (phút)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={180}
                        value={matrixDuration}
                        onChange={(e) => setMatrixDuration(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleCreateMatrixWorksheet}
                      className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      ⚡ Rút Phiếu Bài Tập Toán & Lưu Vào Thư Viện
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =====================================================================
              TAB 5: CẤU HÌNH GIAO BÀI TẬP / ĐỀ THI CHO HỌC SINH (`assignment_config`)
             ===================================================================== */}
          {activeTab === "assignment_config" && (
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
                <div className="border-b border-slate-200 pb-3">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    📤 Cấu Hình Giao Bài Tập / Đề Thi Cho Học Sinh (Chuẩn Azota `SaveExamConfig`)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tái tạo đầy đủ 22 thông số cấu hình giao đề của Azota (`chunk 7546.47186d13d87a52ae.js`), bao gồm Thang điểm Đúng/Sai lũy tiến, Chống gian lận và Link/QR chia sẻ nhanh.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Chọn Đề thi / Phiếu bài tập từ Kho Đề Chuẩn
                    </label>
                    <select
                      value={assignExamId}
                      onChange={(e) => setAssignExamId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                    >
                      {db.examLibrary.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          [Khối {ex.gradeLevel}] {ex.title} ({ex.questionCount} câu — #{ex.hashId})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Hình thức giao
                      </label>
                      <select
                        value={assignKind}
                        onChange={(e) => setAssignKind(e.target.value as "exam" | "homework")}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                      >
                        <option value="exam">Đề thi có bấm giờ</option>
                        <option value="homework">Bài tập về nhà (Không giới hạn giờ)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Thời gian làm bài (phút)
                      </label>
                      <input
                        type="number"
                        disabled={assignKind === "homework"}
                        value={assignKind === "homework" ? 0 : assignDuration}
                        onChange={(e) => setAssignDuration(Number(e.target.value))}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Phân quyền Học sinh được phép vào làm (`whoAllow`) & Chọn Lớp */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Đối tượng được phép tham gia (`whoAllow`)
                    </label>
                    <select
                      value={assignWhoAllow}
                      onChange={(e) => setAssignWhoAllow(e.target.value as AzotaWhoAllowMode)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="assigned_classrooms">
                        Chỉ học sinh trong các Lớp học được chọn (Chọn tên từ danh sách lớp)
                      </option>
                      <option value="all_with_link">
                        Tất cả mọi người có Link / Mã QR (Không cần đăng nhập tài khoản)
                      </option>
                      <option value="password_protected">
                        Yêu cầu nhập Mật khẩu đề thi
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Giao cho các Lớp học (`classroomIds`)
                    </label>
                    <div className="flex flex-wrap gap-2 p-2 rounded-xl border border-slate-200 bg-slate-50">
                      {db.classrooms.map((cls) => {
                        const checked = assignClassIds.includes(cls.id);
                        return (
                          <label
                            key={cls.id}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                              checked
                                ? "bg-blue-600 text-white border-blue-600"
                                : "bg-white text-slate-700 border-slate-300"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setAssignClassIds((p) => [...p, cls.id]);
                                } else {
                                  setAssignClassIds((p) => p.filter((id) => id !== cls.id));
                                }
                              }}
                              className="hidden"
                            />
                            <span>
                              ✓ Lớp {cls.name} ({cls.students.length} HS)
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Cấu hình Thang điểm Phần II — Câu hỏi Đúng/Sai 4 mệnh đề (`examTrueFalseQuestionMarkConfigObj`) */}
                <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-indigo-950">
                      ⚖️ Cấu hình Thang điểm lũy tiến Phần II — Câu trắc nghiệm Đúng/Sai (`examTrueFalseQuestionMarkConfigObj`)
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setTfScore1(DEFAULT_TRUE_FALSE_SCORE_SCALE.correct1Point);
                        setTfScore2(DEFAULT_TRUE_FALSE_SCORE_SCALE.correct2Point);
                        setTfScore3(DEFAULT_TRUE_FALSE_SCORE_SCALE.correct3Point);
                        setTfScore4(DEFAULT_TRUE_FALSE_SCORE_SCALE.correct4Point);
                      }}
                      className="text-[11px] text-indigo-700 font-bold underline cursor-pointer"
                    >
                      Chuẩn Bộ GD&ĐT (0.1 - 0.25 - 0.5 - 1.0)
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                        Đúng 1/4 ý (điểm)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={tfScore1}
                        onChange={(e) => setTfScore1(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                        Đúng 2/4 ý (điểm)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={tfScore2}
                        onChange={(e) => setTfScore2(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                        Đúng 3/4 ý (điểm)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={tfScore3}
                        onChange={(e) => setTfScore3(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                        Đúng cả 4/4 ý (điểm)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={tfScore4}
                        onChange={(e) => setTfScore4(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>

                {/* Các tùy chọn đảo đề, giám sát & xem đáp án */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignMixQuestion}
                      onChange={(e) => setAssignMixQuestion(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      🔀 Đảo câu hỏi và phương án (`mixQuestion`)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignFixGroupOrder}
                      onChange={(e) => setAssignFixGroupOrder(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      📌 Giữ thứ tự Phần I → II → III (`isFixGroup`)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignAutoMonitor}
                      onChange={(e) => setAssignAutoMonitor(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      🛡️ Giám sát chuyển Tab chống gian lận (`autoMonitor`)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignTakeOnce}
                      onChange={(e) => setAssignTakeOnce(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      1️⃣ Chỉ cho phép làm 1 lần (`isTakeTestOnce`)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignAllowPracticeMistake}
                      onChange={(e) => setAssignAllowPracticeMistake(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      🔁 Cho phép &quot;Làm lại các câu sai&quot; (`allowPracticeMistake`)
                    </span>
                  </label>

                  <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                    <span className="font-semibold text-slate-700">Điểm tối thiểu xem lời giải:</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={assignMinMarkForAnswer}
                      onChange={(e) => setAssignMinMarkForAnswer(Number(e.target.value))}
                      className="w-16 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-center"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={handlePublishAssignmentToStudents}
                    className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-md cursor-pointer"
                  >
                    📤 Phát Hành Bài Giao & Tạo Mã Link / QR Cho Học Sinh
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 6: PHÒNG LÀM BÀI CỦA HỌC SINH (`student_exam_portal`)
             ===================================================================== */}
          {activeTab === "student_exam_portal" && (
            <div className="max-w-5xl mx-auto space-y-5">
              {!examSessionStarted ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                        Cổng Học Sinh Làm Bài Trực Tuyến (Azota Student View)
                      </span>
                      <h2 className="text-xl font-extrabold text-slate-900 mt-1">
                        {activeAssignment?.examTitle || activeExamForStudent?.title}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Mã bài giao: <b>#{activeAssignment?.shareCode || activeExamForStudent?.hashId}</b> • Thời gian:{" "}
                        <b>
                          {activeAssignment && activeAssignment.durationMinutes > 0
                            ? `${activeAssignment.durationMinutes} phút`
                            : "Không giới hạn thời gian"}
                        </b>
                      </p>
                    </div>

                    <select
                      value={activeAssignment?.id || ""}
                      onChange={(e) => setActiveAssignmentId(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                    >
                      {db.assignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          [{a.assignmentKind === "exam" ? "Đề thi" : "Bài tập"}] {a.examTitle} (#{a.shareCode})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Học sinh báo danh theo danh sách lớp hoặc nhập tên tự do */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <label className="block text-xs font-bold text-slate-800">
                        1. Chọn tên của em trong Danh sách Lớp ({selectedClassroom?.name})
                      </label>
                      <select
                        value={selectedStudentIdForExam}
                        onChange={(e) => setSelectedStudentIdForExam(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                      >
                        <option value="">-- Chọn học sinh trong danh sách lớp --</option>
                        {selectedClassroom?.students.map((s) => (
                          <option key={s.id} value={s.id}>
                            [{s.studentCode}] {s.fullName} ({s.gender})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <label className="block text-xs font-bold text-slate-800">
                        2. Hoặc nhập Họ và tên nếu làm tự do qua Link / QR
                      </label>
                      <input
                        type="text"
                        value={guestStudentNameInput}
                        onChange={(e) => setGuestStudentNameInput(e.target.value)}
                        placeholder="Nhập họ và tên của em..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleStartStudentExamSession(null)}
                      className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-md cursor-pointer"
                    >
                      🚀 Bắt Đầu Làm Bài Ngay ({activeExamForStudent?.questionCount || 0} câu)
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Thanh trạng thái phòng thi dính trên cùng */}
                  <div className="sticky top-14 z-20 bg-slate-900 text-white rounded-2xl p-4 shadow-lg flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-300">
                        {practiceMistakeOnlyIds
                          ? `🔁 Chế độ: Luyện lại ${practiceMistakeOnlyIds.length} câu làm sai`
                          : activeExamForStudent?.title}
                      </div>
                      <div className="text-sm font-bold">
                        Đã làm:{" "}
                        {Object.keys(studentMcqAnswers).length +
                          Object.keys(studentTfAnswers).length +
                          Object.keys(studentShortAnswers).filter((k) => studentShortAnswers[k]?.trim())
                            .length}{" "}
                        / {questionsToDisplayInStudentPortal.length} câu
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {activeAssignment?.autoMonitorAntiCheat && (
                        <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-400/30 font-semibold">
                          🛡️ Rời tab: {tabSwitchWarnings} lần
                        </span>
                      )}
                      <div className="px-3.5 py-1.5 rounded-xl bg-blue-600 font-mono font-extrabold text-sm">
                        ⏱ {formatTimeMmSs(remainingSeconds)}
                      </div>
                      {!examSessionSubmitted ? (
                        <button
                          type="button"
                          onClick={handleSubmitStudentExamSession}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold text-xs cursor-pointer"
                        >
                          ✅ Nộp Bài & Chấm Điểm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExamSessionStarted(false)}
                          className="px-4 py-2 rounded-xl bg-white text-slate-900 font-bold text-xs cursor-pointer"
                        >
                          ← Quay lại cổng
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Thẻ Báo cáo Điểm số sau khi nộp bài */}
                  {examSessionSubmitted && latestSubmissionResult && (
                    <div className="bg-white rounded-2xl border-2 border-emerald-500 p-6 shadow-md space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                            🎉 Đã chấm điểm tự động chuẩn Azota 3 Phần
                          </span>
                          <h3 className="text-xl font-extrabold text-slate-900 mt-1">
                            Học sinh: {latestSubmissionResult.submission.studentName} (
                            {latestSubmissionResult.submission.studentCode})
                          </h3>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {latestSubmissionResult.submission.teacherRemark}
                          </p>
                        </div>

                        <div className="text-center px-6 py-3 rounded-2xl bg-emerald-600 text-white">
                          <div className="text-xs uppercase font-bold opacity-90">Tổng điểm</div>
                          <div className="text-3xl font-black">
                            {latestSubmissionResult.submission.score10} / 10
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                          <div className="text-blue-700 font-semibold">Phần I (Trắc nghiệm 4 lựa chọn)</div>
                          <div className="text-base font-extrabold text-blue-950">
                            {latestSubmissionResult.submission.part1Score} điểm (
                            {latestSubmissionResult.submission.correctMcqCount}/
                            {latestSubmissionResult.submission.totalMcqCount} câu)
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                          <div className="text-indigo-700 font-semibold">Phần II (Đúng/Sai lũy tiến)</div>
                          <div className="text-base font-extrabold text-indigo-950">
                            {latestSubmissionResult.submission.part2Score} điểm
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                          <div className="text-emerald-700 font-semibold">Phần III (Trả lời ngắn)</div>
                          <div className="text-base font-extrabold text-emerald-950">
                            {latestSubmissionResult.submission.part3Score} điểm
                          </div>
                        </div>
                      </div>

                      {/* Nút Làm lại các câu sai (`PracticeMistakeStart` của Azota) */}
                      {(() => {
                        const wrongIds = latestSubmissionResult.breakdown
                          .filter((b) => !b.isFullyCorrect)
                          .map((b) => b.questionId);
                        if (wrongIds.length === 0) return null;
                        return (
                          <div className="flex items-center justify-between p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                            <span className="text-xs font-bold text-amber-900">
                              ⚠️ Em còn {wrongIds.length} câu chưa đạt điểm tối đa. Em có muốn luyện lại riêng các câu sai này không?
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStartStudentExamSession(wrongIds)}
                              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
                            >
                              🔁 Làm lại {wrongIds.length} câu sai
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Danh sách câu hỏi cho học sinh tích chọn */}
                  <div className="space-y-4">
                    {questionsToDisplayInStudentPortal.map((q, idx) => (
                      <div
                        key={q.id}
                        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold">
                            Câu {idx + 1} (Gốc: Câu {q.rawIndex})
                          </span>
                          <span className="text-xs font-semibold text-slate-500">
                            {q.partGroupTitle}
                          </span>
                        </div>

                        <p className="text-sm text-slate-900 font-medium whitespace-pre-line leading-relaxed">
                          {q.content}
                        </p>

                        {q.imageUrls?.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {q.imageUrls.map((url, uIdx) => (
                              <img
                                key={uIdx}
                                src={url}
                                alt="Hình minh họa"
                                className="max-h-48 rounded-lg border border-slate-200"
                              />
                            ))}
                          </div>
                        )}

                        {/* Tương tác Phần I: Chọn A, B, C, D */}
                        {q.format === "mcq" && q.options && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            {q.options.map((opt) => {
                              const picked = studentMcqAnswers[q.id] === opt.id;
                              const showAns = examSessionSubmitted;
                              const isRight = opt.id === q.correctOptionId;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={examSessionSubmitted}
                                  onClick={() =>
                                    setStudentMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                                  }
                                  className={`p-3 rounded-xl border text-left text-xs flex items-start gap-2.5 transition cursor-pointer ${
                                    showAns && isRight
                                      ? "bg-emerald-50 border-emerald-500 text-emerald-950 font-bold"
                                      : showAns && picked && !isRight
                                      ? "bg-rose-50 border-rose-500 text-rose-950 font-bold"
                                      : picked
                                      ? "bg-blue-50 border-blue-600 text-blue-950 font-bold"
                                      : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                                  }`}
                                >
                                  <span
                                    className={`w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${
                                      picked
                                        ? "bg-blue-600 text-white"
                                        : "bg-white border border-slate-300 text-slate-700"
                                    }`}
                                  >
                                    {opt.id}
                                  </span>
                                  <span className="leading-snug">{opt.text}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Tương tác Phần II: Chọn Đúng / Sai cho từng ý a, b, c, d */}
                        {q.format === "true_false" && q.statements && (
                          <div className="space-y-2 pt-1">
                            {q.statements.map((st) => {
                              const currentVal = studentTfAnswers[q.id]?.[st.id];
                              return (
                                <div
                                  key={st.id}
                                  className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                >
                                  <div>
                                    <b className="text-blue-700 mr-1.5">{st.id})</b>
                                    <span>{st.text}</span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={examSessionSubmitted}
                                      onClick={() =>
                                        setStudentTfAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: { ...(prev[q.id] || {}), [st.id]: true },
                                        }))
                                      }
                                      className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                                        currentVal === true
                                          ? "bg-emerald-600 text-white border-emerald-600"
                                          : "bg-white text-slate-700 border-slate-300"
                                      }`}
                                    >
                                      Đúng
                                    </button>
                                    <button
                                      type="button"
                                      disabled={examSessionSubmitted}
                                      onClick={() =>
                                        setStudentTfAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: { ...(prev[q.id] || {}), [st.id]: false },
                                        }))
                                      }
                                      className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                                        currentVal === false
                                          ? "bg-rose-600 text-white border-rose-600"
                                          : "bg-white text-slate-700 border-slate-300"
                                      }`}
                                    >
                                      Sai
                                    </button>
                                    {examSessionSubmitted && (
                                      <span className="text-[11px] font-bold text-slate-600">
                                        (ĐA: {st.isTrue ? "Đúng" : "Sai"})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Tương tác Phần III: Điền đáp số trả lời ngắn */}
                        {q.format === "short_answer" && (
                          <div className="pt-1 flex flex-wrap items-center gap-3">
                            <input
                              type="text"
                              disabled={examSessionSubmitted}
                              value={studentShortAnswers[q.id] || ""}
                              onChange={(e) =>
                                setStudentShortAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.value,
                                }))
                              }
                              placeholder="Nhập đáp số (VD: 8,49 hoặc -17)..."
                              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
                            />
                            {examSessionSubmitted && (
                              <span className="text-xs font-bold text-emerald-700">
                                ✓ Đáp số chuẩn: {q.shortAnswerValue}
                              </span>
                            )}
                          </div>
                        )}

                        {examSessionSubmitted && q.explanation && (
                          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-slate-800 whitespace-pre-line">
                            <b className="text-blue-800">💡 Lời giải chi tiết:</b>
                            <div className="mt-1">{q.explanation}</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =====================================================================
              TAB 7: BẢNG ĐIỂM LỚP HỌC & PHIẾU TÔ TRẮC NGHIỆM OMR (`gradebook_omr`)
             ===================================================================== */}
          {activeTab === "gradebook_omr" && (
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    📊 Bảng Điểm Lớp Học, Thống Kê Phổ Điểm & Phiếu Tô Trắc Nghiệm OMR
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tương ứng với `/api/ExamPageResult/ListResults`, `/api/ExamPageResult/GetExamClassroomFrequencyMark` & `/vi/admin/AnswerSheet/dashboard`.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    exportClassroomGradebookToCsv({
                      classroom: selectedClassroom,
                      submissions: db.submissions,
                    })
                  }
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  📥 Xuất Toàn Bộ Bảng Điểm Ra Excel (.CSV)
                </button>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-3 font-bold">Mã HS</th>
                      <th className="py-2.5 px-3 font-bold">Họ và tên học sinh</th>
                      <th className="py-2.5 px-3 font-bold text-center">Tổng điểm</th>
                      <th className="py-2.5 px-3 font-bold text-center">Phần I (3đ)</th>
                      <th className="py-2.5 px-3 font-bold text-center">Phần II (4đ)</th>
                      <th className="py-2.5 px-3 font-bold text-center">Phần III (3đ)</th>
                      <th className="py-2.5 px-3 font-bold text-center">Thời gian</th>
                      <th className="py-2.5 px-3 font-bold text-center">Rời Tab</th>
                      <th className="py-2.5 px-3 font-bold">Nhận xét của Giáo viên</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.submissions.map((sub) => (
                      <tr key={sub.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-blue-700">
                          {sub.studentCode}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{sub.studentName}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                            {sub.score10}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold">{sub.part1Score}</td>
                        <td className="py-2.5 px-3 text-center font-semibold">{sub.part2Score}</td>
                        <td className="py-2.5 px-3 text-center font-semibold">{sub.part3Score}</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">
                          {Math.round(sub.durationSeconds / 60)} phút
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded font-bold ${
                              sub.tabSwitchCount > 0
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {sub.tabSwitchCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{sub.teacherRemark}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB: KHO TOÁN THỰC TẾ & IN-MEMORY REPOSITORY (`applied_math_explorer`)
             ===================================================================== */}
          {activeTab === "applied_math_explorer" && (
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      📐 Kho Toán Thực Tế &amp; In-Memory Repository (RAM Cache)
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Truy vấn siêu tốc 338 câu hỏi Toán thực tế Khối 10, 11, 12 qua kho lưu trữ phiên bản <code className="bg-slate-100 px-1 py-0.5 rounded text-blue-700 font-mono">toankhaisang:azota_applied_math_seed:v1</code>.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = azotaMathRepo.getPayload();
                        showToast(`Đã nạp thành công ${res.totalExams} đề và ${res.totalQuestions} câu từ RAM Repo!`);
                      }}
                      className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                    >
                      🔄 Kiểm Tra RAM Repo
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                  <input
                    type="text"
                    placeholder="🔍 Tìm kiếm theo từ khóa thực tế (vận tốc, hình học, lãi suất...)"
                    value={appliedMathQuery}
                    onChange={(e) => setAppliedMathQuery(e.target.value)}
                    className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <select
                    value={appliedMathGradeFilter}
                    onChange={(e) => setAppliedMathGradeFilter(e.target.value === "ALL" ? "ALL" : Number(e.target.value) as GradeLevel)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="ALL">Tất cả Khối (10, 11, 12)</option>
                    <option value="10">Khối 10</option>
                    <option value="11">Khối 11</option>
                    <option value="12">Khối 12</option>
                  </select>
                </div>
              </div>

              <div className="space-y-4">
                {filteredAppliedMathQuestions.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                    Không tìm thấy câu hỏi Toán thực tế phù hợp với từ khóa.
                  </div>
                ) : (
                  filteredAppliedMathQuestions.map((q, idx) => (
                    <div key={q.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">
                          Câu #{idx + 1} • {q.realWorldContext || "Ứng dụng thực tế"}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          Độ khó: {q.difficulty.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                        {q.promptLatex}
                      </div>
                      {q.optionsLatex && q.optionsLatex.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-2">
                          {q.optionsLatex.map((opt) => (
                            <div
                              key={opt.id}
                              className={`p-2.5 rounded-xl border text-xs font-medium ${
                                opt.id === q.answerKey
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-900 font-bold"
                                  : "border-slate-200 bg-slate-50 text-slate-700"
                              }`}
                            >
                              <b>{opt.id}.</b> {opt.text} {opt.id === q.answerKey && "✓"}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="p-3 rounded-xl bg-slate-50 border-l-4 border-blue-600 text-xs text-slate-700 space-y-1">
                        <div className="font-bold text-blue-900">Đáp án: {q.answerKey}</div>
                        <div className="text-slate-600 leading-relaxed"><b>Lời giải chi tiết:</b> {q.solutionLatex}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 8: TRUNG TÂM ĐỒNG BỘ LOCAL DATA & CẤU TRÚC API AZOTA (`local_data_harvester`)
             ===================================================================== */}
          {activeTab === "local_data_harvester" && (
            <div className="max-w-5xl mx-auto space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
                <h2 className="text-lg font-extrabold text-slate-900">
                  🔄 Trung Tâm Quản Lý Local Data & Bộ Kéo Dữ Liệu Azota (`harvest-azota-data.mjs`)
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Phân hệ này đã được giải mã từ <b>196 gói Angular/Webpack JS bundles</b> và{" "}
                  <b>1.559 REST API Endpoints</b> của Azota (`https://azt-teacher-api.azota.vn/api/...`). Toàn bộ dữ liệu được lưu trữ ngay trong Local Data (`azota-seed-data.json` + `LocalStorage`) để ứng dụng hoạt động tức thì mà không phụ thuộc vào kết nối ngoài.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
                    <div className="text-xs font-bold text-blue-800">Đề thi chuẩn trong Local Data</div>
                    <div className="text-2xl font-black text-blue-950 mt-1">
                      {db.examLibrary.length} bộ đề ({totalQuestionsInLocalDb} câu)
                    </div>
                    <div className="text-[11px] text-blue-700 mt-1">
                      Đã chuyển đổi MathML sang LaTeX `$...$`
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-xs font-bold text-emerald-800">Lớp học & Học sinh Local</div>
                    <div className="text-2xl font-black text-emerald-950 mt-1">
                      {db.classrooms.length} lớp ({totalStudentsInLocalDb} học sinh)
                    </div>
                    <div className="text-[11px] text-emerald-700 mt-1">
                      Bao gồm Lớp 12A (`#ryo9xp`, ID `2694109`)
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                    <div className="text-xs font-bold text-indigo-800">Danh mục Chợ Tài Liệu Azota</div>
                    <div className="text-2xl font-black text-indigo-950 mt-1">
                      366+ Đề Toán THPT
                    </div>
                    <div className="text-[11px] text-indigo-700 mt-1">
                      Khối 12 (169) • Khối 11 (87) • Khối 10 (110)
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono space-y-1.5">
                  <div className="text-emerald-400 font-bold">
                    # Lệnh kéo thêm đề mới từ Azota API về Local Data (`azota-seed-data.json`):
                  </div>
                  <div>node harvest-azota-data.mjs</div>
                  <div className="text-slate-400">
                    # Hoặc truyền ExchangeToken / BearerToken mới từ trình duyệt đang đăng nhập Azota:
                  </div>
                  <div>
                    node harvest-azota-data.mjs --token=&quot;eyJhbGciOiJFUzUxMi...&quot; --grades=10,11,12 --subject=40
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default AzotaTeacherClassroomLMS;
