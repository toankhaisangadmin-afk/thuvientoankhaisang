/**
 * Bộ Kiểu Dữ Liệu Quy Chuẩn: vnEdu Connect Clone (`com.vnptit.vnedu.parent` — v1.0 5.0★ Upgraded Edition)
 * Tích hợp vào dự án toankhaisang.app (Zero-Conflict Namespace & Đồng bộ 2 chiều với Azota Teacher LMS + VinaTest Arena)
 *
 * Bao phủ đầy đủ 8 màn hình cốt lõi từ Google Play Store (`com.vnptit.vnedu.parent` v4.3.6)
 * và khắc phục triệt để 6 tử huyệt của bản gốc (2.2★ -> 5.0★):
 *  1. Multi-Child Profile Switcher (Chuyển đổi đa hồ sơ con: THPT, THCS, Tiểu học, Mầm non)
 *  2. Electronic Gradebook & Semester Retrospective (Sổ liên lạc điện tử, Bảng điểm chi tiết & Nhìn lại học kỳ)
 *  3. School & Teacher Messages Inbox (Tin nhắn OTT / SMS / AI Cảnh báo có chống trùng lặp Idempotency)
 *  4. Attendance, Timetable & Online Leave Request (Điểm danh, Thời khóa biểu 7 ngày & Đơn xin nghỉ phép trực tuyến)
 *  5. Tuition Fee & Bill Payment with Dynamic VietQR (Thanh toán học phí, tiền ăn bán trú qua mã VietQR động & Xuất biên lai PDF)
 *  6. Preschool & Primary Boarding Special Suite (Phiếu bé ngoan tuần/tháng, Nhật ký hoạt động + ảnh lớp, Thực đơn dinh dưỡng, Theo dõi chiều cao/cân nặng BMI chuẩn WHO, Đơn dặn thuốc, Đăng ký đón trả trẻ)
 */

export type SchoolStage =
  | "preschool" // Mầm non (Giao diện Vàng Cam Hươu Cao Cổ đặc biệt - Screenshot #4..#8)
  | "primary"   // Tiểu học (Giao diện Tím / Xanh - Đánh giá ★ Hoàn thành tốt + Điểm số - Screenshot #1, #2)
  | "middle"    // THCS (Giao diện Cam Vàng / Xanh - Điểm hệ 10 & Học lực - Screenshot #1, #3)
  | "high";     // THPT (Giao diện Xanh Dương - Đồng bộ trực tiếp với Lớp 12A Azota LMS & VinaTest Arena)

export type CardColorTheme = "teal" | "purple" | "amber" | "blue";

export interface LinkedChildProfile {
  id: string;                     // VD: "stu-12a-01" (Khớp trực tiếp với AzotaClassroomStudent.id)
  studentCode: string;            // VD: "HS12A01"
  fullName: string;               // VD: "Nguyễn Minh Khôi"
  gender: "Nam" | "Nữ";
  dateOfBirth: string;            // "14/03/2009"
  avatarUrl?: string;
  stage: SchoolStage;
  cardTheme: CardColorTheme;      // Màu thẻ trên màn hình Multi-Child Switcher (Screenshot #1)
  classId: string;                // VD: "2694109"
  classCodeHash: string;          // VD: "ryo9xp"
  className: string;              // VD: "Lớp 12A", "Lớp 5A", "Lớp Lá 1"
  schoolName: string;             // VD: "Trường THPT Chuyên Toán Khai Sáng"
  schoolYear: string;             // "2026 - 2027"
  homeroomTeacherName: string;    // Giáo viên chủ nhiệm
  homeroomTeacherPhone: string;
  attendanceRatePct: number;      // Tỷ lệ chuyên cần (%)
  overallGpa10: number;           // Điểm trung bình chung hệ 10
  conductTitle: string;           // "Tốt" | "Cháu ngoan Bác Hồ" | "Bé ngoan xuất sắc"
  unreadMessagesCount: number;
  unpaidTuitionVnd: number;
}

/**
 * Kết quả từng môn học trong Sổ liên lạc điện tử (Screenshot #2: Kết quả học tập)
 */
export type CompetencyStarRating = 3 | 2 | 1; // 3 sao = Hoàn thành tốt, 2 sao = Hoàn thành, 1 sao = Cần cố gắng

export interface SubjectGradeRecord {
  id: string;
  childId: string;
  semester: "HK1" | "HK2" | "CA_NAM";
  schoolYear: string;
  subjectId: string;              // VD: "toan", "ngu-van", "tieng-anh", "vat-li"
  subjectName: string;            // "Toán", "Tiếng Việt", "Vật lí"...
  teacherName: string;
  starRating: CompetencyStarRating;
  ratingLabel: "Hoàn thành tốt" | "Hoàn thành" | "Cần cố gắng" | "Giỏi" | "Khá";
  regularScores: number[];        // Điểm thường xuyên / Miệng / 15 phút / Bài tập Azota
  midtermScore: number | null;    // Điểm giữa kỳ
  finalScore: number | null;      // Điểm cuối kỳ
  averageScore: number;           // Điểm tổng kết môn (hiển thị trong vòng tròn xanh Screenshot #2)
  teacherComment: string;         // Nhận xét của giáo viên (VD: "Kỹ năng tính toán tốt")
  weakMicroSkills?: string[];     // Các dạng toán / chủ đề con đang yếu để bấm 1 chạm mở bài ôn tập
  recommendedPracticeExamId?: string; // ID đề thi trong Azota LMS / VinaTest để phụ huynh giao con ôn lại
}

/**
 * Tin nhắn Nhà trường & Giáo viên (Screenshot #3: Tin nhắn đến — Tất cả / SMS / OTT)
 */
export type MessageChannelType = "OTT" | "SMS" | "AI_ALERT";
export type MessageCategoryType =
  | "grade_announcement"   // Báo điểm khảo sát / giữa kỳ / bài tập Azota
  | "attendance_alert"     // Báo điểm danh / nghỉ học / đi muộn
  | "tuition_notice"       // Thông báo học phí
  | "school_news"          // Thông báo chung của trường / họp phụ huynh
  | "teacher_chat";        // Trao đổi trực tiếp với GVCN

export interface SchoolInboxMessage {
  id: string;
  idempotencyKey: string;         // Khóa chống bắn trùng thông báo 2-3 lần (khắc phục tử huyệt #4 của vnEdu)
  childId: string;
  channel: MessageChannelType;    // "OTT" | "SMS" | "AI_ALERT"
  category: MessageCategoryType;
  senderName: string;             // VD: "Trường THPT Toán Khai Sáng", "GVCN Lớp 12A"
  title: string;
  content: string;                // Nội dung tin nhắn
  createdAt: string;              // ISO timestamp
  dateLabel: string;              // VD: "Hôm nay, Ngày 25/11/2026"
  timeLabel: string;              // VD: "13:30"
  isRead: boolean;
  actionLinkTab?: string;         // Điều hướng nhanh sang Bảng điểm / Học phí / Điểm danh
}

/**
 * Điểm danh, Thời khóa biểu & Đơn xin nghỉ phép trực tuyến (Screenshot #4 & #6)
 */
export type AttendanceStatus = "present" | "late" | "excused_absent" | "unexcused_absent";

export interface DailyAttendanceAndTimetable {
  id: string;
  childId: string;
  date: string;                   // "2026-11-25"
  dayOfWeekLabel: string;         // "Thứ 4"
  status: AttendanceStatus;
  checkInTime?: string;           // "06:52"
  checkOutTime?: string;          // "16:35"
  teacherDailyNote?: string;      // Nhận xét cuối ngày của cô giáo
  classPhotos?: string[];         // Ảnh hoạt động thực tế trên lớp (Screenshot #6)
  periods: Array<{
    periodIndex: number;          // Tiết 1..5
    timeRange: string;            // "07:00 - 07:45" hoặc "10:00 - 10:45"
    subjectName: string;          // "Toán", "HĐC: Kỹ năng sống"...
    lessonTopic: string;          // "Khảo sát sự biến thiên và vẽ đồ thị hàm số"
    roomOrNote?: string;
  }>;
}

export interface LeaveRequestTicket {
  id: string;
  childId: string;
  childName: string;
  className: string;
  fromDate: string;               // "2026-11-26"
  toDate: string;                 // "2026-11-26"
  session: "CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU";
  reasonCategory: "Ốm / Sốt / Khám bệnh" | "Việc gia đình" | "Tham gia kỳ thi / Sự kiện" | "Lý do khác";
  reasonDetail: string;
  parentPhone: string;
  createdAt: string;
  approvalStatus: "approved" | "pending" | "rejected";
  approvedByTeacher?: string;
}

/**
 * Hóa đơn Học phí, Tiền ăn bán trú & Thanh toán VietQR trực tuyến
 */
export interface TuitionInvoiceItem {
  name: string;                   // "Học phí tháng 11/2026", "Tiền ăn bán trú (22 ngày)", "Bảo hiểm y tế"
  amountVnd: number;
}

export interface TuitionInvoice {
  id: string;                     // VD: "INV-202611-HS12A01"
  childId: string;
  childName: string;
  studentCode: string;
  className: string;
  schoolName: string;
  billingMonth: string;           // "Tháng 11/2026"
  dueDate: string;                // "30/11/2026"
  status: "unpaid" | "paid";
  paidAt?: string;
  paymentMethod?: "VietQR Napas 247" | "Ví VNPT Money" | "Thẻ ATM / Quốc tế";
  transactionRef?: string;
  bankBin: string;                // VD: "970436" (Vietcombank) hoặc "970422" (MBBank)
  bankName: string;               // "Vietcombank"
  bankAccountNo: string;          // "1029384756"
  bankAccountName: string;        // "TRUONG THPT TOAN KHAI SANG"
  items: TuitionInvoiceItem[];
  totalAmountVnd: number;
}

/**
 * Phân hệ Mầm non & Tiểu học Bán trú (Screenshots #4, #5, #6, #7, #8)
 */
export interface GoodChildWeeklyAward {
  id: string;
  childId: string;
  monthLabel: string;             // "Tháng 11, năm 2026"
  weekLabel: string;              // "Tuần 1", "Tuần 2", "Tuần 3", "Tuần 4"
  awardType: "gold_rosette" | "effort_medal"; // Hoa bé ngoan xuất sắc vs Huy chương cố gắng (Screenshot #5)
  title: string;                  // "Danh hiệu Bé Ngoan Xuất Sắc"
  teacherComment: string;         // Nhận xét của cô giáo (VD: "Cháu tiến bộ về đi vệ sinh, ăn ngon miệng, ngủ đúng giờ")
}

export interface DailyNutritionMenu {
  id: string;
  childId: string;
  date: string;                   // "2026-11-25"
  dayOfWeekLabel: string;         // "Thứ 4 (25/11)"
  totalCaloriesKcal: number;
  breakfastItems: string[];       // Bữa sáng (Thẻ Xanh dương - Screenshot #7: Phở bò, Sữa tươi)
  lunchItems: string[];           // Bữa trưa (Thẻ Tím - Screenshot #7: Cơm, Trứng rán, Đậu sốt cà chua, Canh cua)
  snackItems: string[];           // Bữa phụ chiều (Thẻ Cam - Screenshot #7: Bún cá, Nước cam)
  nutritionistNote: string;
}

export type WhoGrowthClassification =
  | "Bình thường"
  | "Cao lớn độ 1"
  | "Cao lớn độ 2"
  | "Nguy cơ nhẹ cân"
  | "Suy dinh dưỡng thể thấp còi";

export interface PhysicalGrowthRecord {
  id: string;
  childId: string;
  measureMonth: string;           // "11/2026", "10/2026"... (Screenshot #8)
  weightKg: number;               // VD: 22.3
  heightCm: number;               // VD: 112.5
  bmi: number;
  classification: WhoGrowthClassification;
  healthNote: string;
}

export interface MedicineInstructionTicket {
  id: string;
  childId: string;
  date: string;
  diseaseSymptoms: string;        // "Ho nhẹ, sổ mũi"
  medicineList: string;           // "Siro Prospan 5ml sau ăn trưa 30 phút"
  dosageTime: string;             // "11:45 (Sau bữa trưa)"
  parentNote: string;
  nurseConfirmed: boolean;
  confirmedBy?: string;
}

export interface PickupDropoffRegistration {
  id: string;
  childId: string;
  date: string;
  pickupType: "Đón đúng giờ" | "Đăng ký đón muộn" | "Đăng ký đón sớm" | "Nhờ người thân đón hộ";
  expectedTime: string;           // "17:45"
  guardianName: string;           // "Ông ngoại: Trần Văn Hòa"
  guardianRelation: string;       // "Ông ngoại"
  guardianPhone: string;          // "0905123456"
  guardianIdCard: string;         // "048055001234"
  status: "confirmed" | "completed";
}

/**
 * Toàn bộ cấu trúc Local Database của vnEdu Connect Clone (`vnedu-parent-seed-data.json`)
 */
export interface VnEduParentLocalDatabase {
  schemaVersion: string;
  updatedAt: string;
  parentAccount: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    relationship: "Bố" | "Mẹ" | "Người giám hộ";
    avatarUrl?: string;
    zaloNotifyEnabled: boolean;
    biometricLoginEnabled: boolean;
  };
  children: LinkedChildProfile[];
  subjectGrades: SubjectGradeRecord[];
  inboxMessages: SchoolInboxMessage[];
  attendanceAndTimetables: DailyAttendanceAndTimetable[];
  leaveRequests: LeaveRequestTicket[];
  tuitionInvoices: TuitionInvoice[];
  goodChildAwards: GoodChildWeeklyAward[];
  nutritionMenus: DailyNutritionMenu[];
  physicalGrowthRecords: PhysicalGrowthRecord[];
  medicineTickets: MedicineInstructionTicket[];
  pickupRegistrations: PickupDropoffRegistration[];
}
