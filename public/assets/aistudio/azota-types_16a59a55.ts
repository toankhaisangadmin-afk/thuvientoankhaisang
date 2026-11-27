/**
 * Bộ Kiểu Dữ Liệu Quy Chuẩn: Azota Teacher LMS & Standard Exam Library (v1.0 — REA Deep-Engineered)
 * Tích hợp vào dự án toankhaisang.app (Zero-Conflict Namespace & 100% tương thích với vinatest-types.ts)
 *
 * Nguồn phân tích:
 * - 196 gói Angular/Webpack JS bundles của https://azota.vn/vi/admin/dashboard-welcome
 * - 1.559 REST API Endpoints trên https://azt-teacher-api.azota.vn/api/...
 */

export type AzotaDocumentType =
  | "exam"          // typeEnum = 0: Đề thi chuẩn (3 phần hoặc trắc nghiệm/tự luận)
  | "lecture"       // typeEnum = 1: Bài giảng
  | "homework"      // typeEnum = 2: Bài tập giao cho lớp
  | "teaching_plan" // typeEnum = 3: Giáo án / Kế hoạch bài dạy
  | "reference";    // typeEnum = 4: Tài liệu tham khảo / Chuyên đề

/**
 * 10 Mã loại câu hỏi gốc trong AnswerTypeService của Azota (main.js):
 * - 1: oneChoiceAnswer (Trắc nghiệm 1 đáp án đúng — Phần I)
 * - 2: multipleChoiceAnswer (Trắc nghiệm nhiều đáp án đúng)
 * - 3: essayAnswer (Tự luận / Trả lời ngắn mở)
 * - 4: fillAnswer (Điền khuyết / Trả lời ngắn chấm tự động — Phần III)
 * - 5: trueFalseAnswer (Đúng/Sai 4 mệnh đề a, b, c, d — Phần II)
 * - 8: interactAnswer
 * - 9: sortAnswer
 * - 10: matchingAnswer
 * - 11: dragDropAnswer
 * - 12: multipleFillAnswer
 */
export type AzotaRawAnswerType = 1 | 2 | 3 | 4 | 5 | 8 | 9 | 10 | 11 | 12;

/**
 * 4 Cấp độ nhận thức (Question/GetTags của Azota):
 * - 1: NB (Nhận biết) -> 'nhan_biet'
 * - 2: TH (Thông hiểu) -> 'thong_hieu'
 * - 3: VD (Vận dụng) -> 'van_dung'
 * - 4: VDC (Vận dụng cao) -> 'van_dung_cao'
 */
export type AzotaDifficultyLevel = "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";

export type AzotaNormalizedQuestionFormat = "mcq" | "true_false" | "short_answer" | "essay";

export interface AzotaSubjectItem {
  id: number;          // VD: 40 = Môn Toán
  name: string;        // "Toán"
  key: string;         // "azt_auto_lang_math"
  tagName: string | null; // "mon_toan"
}

export interface AzotaGradeTaxonomy {
  gradeId: number;     // 1..12
  gradeName: string;   // "Khối 10", "Khối 11", "Khối 12"
  subjects: AzotaSubjectItem[];
}

export interface AzotaExamPurpose {
  id: number;          // 1..13 (VD: 1=Ôn tập chương, 2=Giữa kỳ I, 3=Cuối kỳ I, 6=Giữa kỳ II, 7=Cuối kỳ II, 9=Thi tốt nghiệp THPT)
  code: string;
  description: string; // "Thi tốt nghiệp THPT", "Ôn tập theo chương bài", ...
  semester: 1 | 2 | 3;
  levelIds: string | null;
}

export interface AzotaQuestionOption {
  id: "A" | "B" | "C" | "D";
  text: string;        // Chuỗi đã chuyển đổi từ MathML sang LaTeX ($...$) + HTML sạch
  rawHtml?: string;    // Chuỗi HTML/MathML nguyên bản từ Azota
}

export interface AzotaTrueFalseStatement {
  id: "a" | "b" | "c" | "d";
  key: "A" | "B" | "C" | "D";
  text: string;        // Nội dung mệnh đề chuẩn LaTeX ($...$)
  isTrue: boolean;     // true nếu key nằm trong answerResult của Azota
  explanation?: string;
}

export interface AzotaNormalizedQuestion {
  id: string;                       // VD: "azt-q-137554365"
  azotaQuestionId: number;          // ID gốc trên Azota
  azotaDocumentId: number;          // ID đề thi gốc trên Azota
  rawIndex: number;                 // Thứ tự câu trong đề (1..N)
  partGroupId: 1 | 2 | 3;           // 1 = Phần I, 2 = Phần II (Đúng/Sai), 3 = Phần III (Trả lời ngắn)
  partGroupTitle: string;           // Tiêu đề phần
  rawAnswerType: AzotaRawAnswerType;
  format: AzotaNormalizedQuestionFormat;
  difficulty: AzotaDifficultyLevel;
  grade: "GRADE_10" | "GRADE_11" | "GRADE_12";
  subjectId: string;                // "toan-10" | "toan-11" | "toan-12"
  chapter: string;                  // Chương SGK
  topic: string;                    // Chủ đề / Bài học
  questionCategory: string;         // Dạng toán vi mô (Micro-skill)
  content: string;                  // Đề bài chuẩn hóa LaTeX ($...$)
  imageUrls: string[];              // Danh sách ảnh trích xuất từ thẻ @[]{"link":"..."}@[]
  options?: AzotaQuestionOption[];  // Cho format === 'mcq' (Phần I)
  correctOptionId?: "A" | "B" | "C" | "D";
  statements?: AzotaTrueFalseStatement[]; // Cho format === 'true_false' (Phần II)
  shortAnswerValue?: string;        // Cho format === 'short_answer' (Phần III, VD: "8,49" hoặc "8.49")
  explanation: string;              // Lời giải chi tiết chuẩn LaTeX trích từ trường `help` của Azota
  explanationImageUrls?: string[];  // Ảnh hình vẽ trong lời giải
}

export interface AzotaExamDocument {
  id: string;                       // VD: "azt-doc-10279"
  azotaId: number;                  // ID gốc (VD: 10279)
  hashId: string;                   // Mã hash chia sẻ công khai (VD: "ehjh1f", "uqq8z0")
  examHashId?: string | null;
  title: string;                    // Tên đề thi
  type: AzotaDocumentType;
  gradeLevel: 10 | 11 | 12;
  subjectId: number;                // 40 = Môn Toán
  subjectName: string;              // "Toán"
  purposeId: number | null;
  purposeName: string;              // "Thi tốt nghiệp THPT", "Ôn tập theo chương bài", ...
  authorName: string;               // Tên giáo viên đóng góp hoặc giáo viên sở hữu
  authorTenantId: number;
  totalShares: number;              // Số lượt giáo viên tải/chia sẻ trên Azota
  durationMinutes: number;          // Thời gian làm bài (mặc định 90 phút cho đề 22 câu chuẩn)
  createdAt: string;
  updatedAt: string;
  sourceOrigin: "azota_market" | "teacher_private" | "matrix_worksheet";
  questionCount: number;
  partCounts: {
    part1Mcq: number;               // Số câu Phần I (4 phương án)
    part2TrueFalse: number;         // Số câu Phần II (Đúng/Sai 4 ý)
    part3ShortAnswer: number;       // Số câu Phần III (Trả lời ngắn)
  };
  questions: AzotaNormalizedQuestion[];
}

/**
 * Thực thể Học sinh trong Lớp học của Giáo viên (tương ứng `/api/StudentManagementForTeacher/...` & `/api/StudentProfileV2/...`)
 */
export interface AzotaClassroomStudent {
  id: string;                       // VD: "stu-101"
  studentCode: string;              // Mã học sinh / SBD (VD: "HS12A001")
  fullName: string;                 // Họ và tên
  gender: "Nam" | "Nữ";
  dateOfBirth?: string;             // "15/05/2009"
  phone?: string;                   // Số điện thoại học sinh
  parentPhone?: string;             // Số điện thoại phụ huynh (nhận báo cáo Zalo)
  email?: string;
  isVerifiedAccount: boolean;       // Đã liên kết tài khoản học sinh hay làm qua Link nhanh
  completedAssignments: number;
  averageScore10: number;           // Điểm trung bình hệ 10
  lastActiveAt?: string;
}

/**
 * Thực thể Lớp học của Giáo viên (tương ứng `/api/ListClassroom/GetClassroomGroupData` & Lớp `12A` id=2694109, hashId="ryo9xp")
 */
export interface AzotaClassroom {
  id: string;                       // VD: "2694109"
  azotaClassroomId: number;         // 2694109
  hashId: string;                   // "ryo9xp"
  name: string;                     // "12A"
  schoolYear: string;               // "2026 - 2027"
  gradeLevel: 10 | 11 | 12;
  groupName: string;                // "Khối 12 - Luyện thi THPT Quốc Gia"
  allowFreeChooseName: boolean;     // Cho phép học sinh tự chọn tên trong danh sách lớp khi vào link
  showMarkTableToStudent: boolean;  // Cho phép học sinh xem bảng điểm lớp
  allowSelfRegister: boolean;       // Cho phép học sinh tự báo danh vào lớp qua mã QR / Link
  students: AzotaClassroomStudent[];
  createdAt: string;
}

/**
 * Cấu hình Giao Bài tập / Đề thi của Giáo viên (bóc tách từ `prepareApiData` trong chunk `7546.47186d13d87a52ae.js` -> `/api/DocumentConfig/SaveExamConfig`)
 */
export type AzotaWhoAllowMode =
  | "all_with_link"         // whoAllow = 0: Ai có link/QR đều được vào làm (không cần tạo tài khoản)
  | "assigned_classrooms"   // whoAllow = 1: Chỉ học sinh thuộc các lớp được chọn
  | "selected_students"     // whoAllow = 3: Chỉ các học sinh được tích chọn cụ thể (giao bài phân hóa)
  | "password_protected";   // Yêu cầu mật khẩu đề thi

export type AzotaWhenShowResultMode =
  | "immediately"           // Xem điểm ngay sau khi nộp bài
  | "after_all_completed"   // Khi tất cả học sinh làm xong hoặc hết hạn nộp
  | "never";                // Không hiển thị điểm cho học sinh

export type AzotaWhenShowAnswerMode =
  | "immediately"           // Xem đáp án & lời giải ngay sau khi nộp
  | "after_end_time"        // Sau khi hết thời gian mở đề
  | "min_score_reached"     // Chỉ hiện đáp án khi đạt điểm tối thiểu (viewAnswerResultMinMark)
  | "never";                // Không hiện đáp án

export interface AzotaTrueFalseScoreScale {
  correct1Point: number;    // Mặc định Bộ GD&ĐT: 0.10 điểm khi đúng 1/4 ý
  correct2Point: number;    // Mặc định Bộ GD&ĐT: 0.25 điểm khi đúng 2/4 ý
  correct3Point: number;    // Mặc định Bộ GD&ĐT: 0.50 điểm khi đúng 3/4 ý
  correct4Point: number;    // Mặc định Bộ GD&ĐT: 1.00 điểm khi đúng cả 4/4 ý
}

export interface AzotaAssignmentConfig {
  id: string;                       // VD: "assign-10279-12A"
  shareCode: string;                // Mã rút gọn 6 ký tự kiểu Azota (VD: "ehjh1f")
  shareUrl: string;                 // Link gửi Zalo/QR cho học sinh làm bài ngay
  assignmentKind: "exam" | "homework"; // Đề thi tính giờ hoặc Bài tập về nhà
  examId: string;                   // Tham chiếu tới AzotaExamDocument.id
  examTitle: string;
  durationMinutes: number;          // Thời gian làm bài (0 = không giới hạn thời gian)
  startTime: string | null;         // Thời gian bắt đầu mở đề (ISO)
  endTime: string | null;           // Hạn chót nộp bài (ISO)
  password?: string;                // Mật khẩu vào thi (nếu có)
  whoAllow: AzotaWhoAllowMode;
  classroomIds: string[];           // Danh sách lớp được giao (VD: ["2694109"])
  assignedStudentIds: string[];     // Danh sách học sinh cụ thể (nếu whoAllow === 'selected_students')
  isTakeTestOnce: boolean;          // Chỉ cho phép thi 1 lần duy nhất
  mixQuestion: boolean;             // Đảo thứ tự câu hỏi và đáp án theo từng học sinh
  fixGroupOrder: boolean;           // Giữ nguyên thứ tự Phần I -> Phần II -> Phần III khi đảo đề
  autoMonitorAntiCheat: boolean;    // Giám sát chống gian lận (đếm số lần chuyển tab / thoát toàn màn hình)
  whenShowResult: AzotaWhenShowResultMode;
  whenShowAnswer: AzotaWhenShowAnswerMode;
  viewAnswerResultMinMark: number;  // Điểm tối thiểu để được xem lời giải chi tiết
  allowPracticeMistake: boolean;    // Cho phép học sinh bấm "Làm lại các câu sai" sau khi nộp bài (PracticeMistakeStart)
  trueFalseScoreScale: AzotaTrueFalseScoreScale;
  part1TotalPoints: number;         // Mặc định 3.0 điểm (12 câu x 0.25đ)
  part2TotalPoints: number;         // Mặc định 4.0 điểm (4 câu x 1.0đ lũy tiến)
  part3TotalPoints: number;         // Mặc định 3.0 điểm (6 câu x 0.5đ)
  createdAt: string;
}

/**
 * Kết quả bài làm của Học sinh (tương ứng `/api/ExamPageResult/ListResults` & `/api/FrontExamResult/SaveResult`)
 */
export interface AzotaStudentSubmission {
  id: string;
  assignmentId: string;
  examId: string;
  classroomId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  startedAt: string;
  submittedAt: string;
  durationSeconds: number;
  tabSwitchCount: number;           // Số lần rời khỏi màn hình thi (Anti-cheat log)
  score10: number;                  // Tổng điểm thang 10 (làm tròn 2 chữ số thập phân)
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctMcqCount: number;
  totalMcqCount: number;
  mcqAnswers: Record<string, "A" | "B" | "C" | "D">;
  trueFalseAnswers: Record<string, Partial<Record<"a" | "b" | "c" | "d", boolean>>>;
  shortAnswers: Record<string, string>;
  teacherRemark?: string;           // Nhận xét của giáo viên (`/api/Exam/Remark`)
}

/**
 * Cấu trúc toàn bộ gói dữ liệu Local Seed (`azota-seed-data.json`)
 */
export interface AzotaLocalDatabasePayload {
  schemaVersion: string;
  extractedAt: string;
  authenticatedTeacherProfile: {
    userId: number;
    fullName: string;
    email: string;
    role: string;
    avatarUrl: string;
  };
  gradeSubjectTaxonomy: AzotaGradeTaxonomy[];
  examPurposes: AzotaExamPurpose[];
  classrooms: AzotaClassroom[];
  examLibrary: AzotaExamDocument[];
  assignments: AzotaAssignmentConfig[];
  submissions: AzotaStudentSubmission[];
}
