/**
 * @tks/vnedu-parent — Multi-Tenant K-12 & Preschool Parent Connect Types
 * Aligned with @tks/edu-core so National Hub, Individual Schools, Centers,
 * and Communities can share or isolate data without ID conflicts.
 */

import type {
  GradingStandard,
  OrgType,
  SchoolStage,
} from "../../core/edu-types";
import type { WhoGrowthClassification } from "../../core/edu-engines";

export type { SchoolStage, WhoGrowthClassification, GradingStandard, OrgType };

export type CardColorTheme = "teal" | "purple" | "amber" | "blue";

export interface LinkedChildProfile {
  id: string;
  tenantId?: string;
  studentCode: string;
  fullName: string;
  gender: "Nam" | "Nữ";
  dateOfBirth: string;
  avatarUrl?: string;
  stage: SchoolStage;
  cardTheme: CardColorTheme;
  classId: string;
  classCodeHash: string;
  className: string;
  schoolName: string;
  schoolYear: string;
  homeroomTeacherName: string;
  homeroomTeacherPhone: string;
  attendanceRatePct: number;
  overallGpa10: number;
  conductTitle: string;
  unreadMessagesCount: number;
  unpaidTuitionVnd: number;
}

export type CompetencyStarRating = 3 | 2 | 1;

export interface SubjectGradeRecord {
  id: string;
  childId: string;
  semester: "HK1" | "HK2" | "CA_NAM";
  schoolYear: string;
  subjectId: string;
  subjectName: string;
  teacherName: string;
  gradingStandard?: GradingStandard;
  starRating: CompetencyStarRating;
  ratingLabel: "Hoàn thành tốt" | "Hoàn thành" | "Cần cố gắng" | "Giỏi" | "Khá";
  regularScores: number[];
  midtermScore: number | null;
  finalScore: number | null;
  averageScore: number;
  teacherComment: string;
  weakMicroSkills?: string[];
  recommendedPracticeExamId?: string;
}

export type MessageChannelType = "OTT" | "SMS" | "AI_ALERT";
export type MessageCategoryType =
  | "grade_announcement"
  | "attendance_alert"
  | "tuition_notice"
  | "school_news"
  | "teacher_chat";

export interface SchoolInboxMessage {
  id: string;
  idempotencyKey: string;
  childId: string;
  channel: MessageChannelType;
  category: MessageCategoryType;
  senderName: string;
  title: string;
  content: string;
  createdAt: string;
  dateLabel: string;
  timeLabel: string;
  isRead: boolean;
  actionLinkTab?: string;
}

export type AttendanceStatus = "present" | "late" | "excused_absent" | "unexcused_absent";

export interface DailyAttendanceAndTimetable {
  id: string;
  childId: string;
  date: string;
  dayOfWeekLabel: string;
  status: AttendanceStatus;
  checkInTime?: string;
  checkOutTime?: string;
  teacherDailyNote?: string;
  classPhotos?: string[];
  periods: Array<{
    periodIndex: number;
    timeRange: string;
    subjectName: string;
    lessonTopic: string;
    roomOrNote?: string;
  }>;
}

export interface LeaveRequestTicket {
  id: string;
  childId: string;
  childName: string;
  className: string;
  fromDate: string;
  toDate: string;
  session: "CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU";
  reasonCategory:
    | "Ốm / Sốt / Khám bệnh"
    | "Việc gia đình"
    | "Tham gia kỳ thi / Sự kiện"
    | "Lý do khác";
  reasonDetail: string;
  parentPhone: string;
  createdAt: string;
  approvalStatus: "approved" | "pending" | "rejected";
  approvedByTeacher?: string;
}

export interface TuitionInvoiceItem {
  name: string;
  amountVnd: number;
}

export interface TuitionInvoice {
  id: string;
  childId: string;
  childName: string;
  studentCode: string;
  className: string;
  schoolName: string;
  billingMonth: string;
  dueDate: string;
  status: "unpaid" | "paid";
  paidAt?: string;
  paymentMethod?: "VietQR Napas 247" | "Ví VNPT Money" | "Thẻ ATM / Quốc tế";
  transactionRef?: string;
  bankBin: string;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  items: TuitionInvoiceItem[];
  totalAmountVnd: number;
}

export interface GoodChildWeeklyAward {
  id: string;
  childId: string;
  monthLabel: string;
  weekLabel: string;
  awardType: "gold_rosette" | "effort_medal";
  title: string;
  teacherComment: string;
}

export interface DailyNutritionMenu {
  id: string;
  childId: string;
  date: string;
  dayOfWeekLabel: string;
  totalCaloriesKcal: number;
  breakfastItems: string[];
  lunchItems: string[];
  snackItems: string[];
  nutritionistNote: string;
}

export interface PhysicalGrowthRecord {
  id: string;
  childId: string;
  measureMonth: string;
  weightKg: number;
  heightCm: number;
  bmi: number;
  classification: WhoGrowthClassification;
  healthNote: string;
}

export interface MedicineInstructionTicket {
  id: string;
  childId: string;
  date: string;
  diseaseSymptoms: string;
  medicineList: string;
  dosageTime: string;
  parentNote: string;
  nurseConfirmed: boolean;
  confirmedBy?: string;
}

export interface PickupDropoffRegistration {
  id: string;
  childId: string;
  date: string;
  pickupType:
    | "Đón đúng giờ"
    | "Đăng ký đón muộn"
    | "Đăng ký đón sớm"
    | "Nhờ người thân đón hộ";
  expectedTime: string;
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianIdCard: string;
  status: "confirmed" | "completed";
}

export interface VnEduParentLocalDatabase {
  schemaVersion: string;
  updatedAt: string;
  tenantId?: string;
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
