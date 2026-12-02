/**
 * @tks/vnedu-parent — Extension Engine (Zero-OTP + Multi-Tenant + 2-Way Azota Sync)
 * Delegates pure grading, WHO BMI, and safe VietQR building to @tks/edu-core.
 * Zero usage of window.open / document.write.
 */

import {
  buildSafeVietQrUrl,
  calcTt22SubjectAverage,
  calcTt27CompetencyRating,
  classifyChildGrowthWhoCore,
} from "../../core/edu-engines";
import type {
  LinkedChildProfile,
  SchoolInboxMessage,
  TuitionInvoice,
  VnEduParentLocalDatabase,
  WhoGrowthClassification,
} from "./vnedu-parent-types";

export const VNEDU_PARENT_STORAGE_KEY = "toankhaisang_vnedu_parent_local_db_v1";
export const EUREKA_LMS_STORAGE_KEY = "toankhaisang_eureka_lms_local_db_v1";
export const AZOTA_LMS_STORAGE_KEY = "toankhaisang_azota_lms_local_db_v1";

export function createEmptyVnEduParentDatabase(tenantId?: string): VnEduParentLocalDatabase {
  return {
    schemaVersion: "2.0.0",
    updatedAt: new Date().toISOString(),
    tenantId: tenantId || "tks-national",
    parentAccount: {
      id: "parent-account",
      fullName: "Phụ huynh Học sinh",
      phone: "",
      email: "",
      relationship: "Người giám hộ",
      zaloNotifyEnabled: true,
      biometricLoginEnabled: false,
    },
    children: [],
    subjectGrades: [],
    inboxMessages: [],
    attendanceAndTimetables: [],
    leaveRequests: [],
    tuitionInvoices: [],
    goodChildAwards: [],
    nutritionMenus: [],
    physicalGrowthRecords: [],
    medicineTickets: [],
    pickupRegistrations: [],
  };
}

export function loadVnEduParentLocalDatabase(tenantId?: string): VnEduParentLocalDatabase {
  const emptyDb = createEmptyVnEduParentDatabase(tenantId);
  if (typeof window === "undefined") return emptyDb;

  const storageKey = tenantId
    ? `${VNEDU_PARENT_STORAGE_KEY}:${tenantId}`
    : VNEDU_PARENT_STORAGE_KEY;

  let db: VnEduParentLocalDatabase = emptyDb;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as VnEduParentLocalDatabase;
      if (parsed && Array.isArray(parsed.children) && Array.isArray(parsed.subjectGrades)) {
        db = parsed;
      }
    }
  } catch {
    db = emptyDb;
  }

  return syncParentDataWithAzotaLocalDb(db);
}

export function saveVnEduParentLocalDatabase(
  db: VnEduParentLocalDatabase,
  tenantId?: string,
): void {
  if (typeof window === "undefined") return;
  const storageKey = tenantId
    ? `${VNEDU_PARENT_STORAGE_KEY}:${tenantId}`
    : db.tenantId && db.tenantId !== "tks-national"
      ? `${VNEDU_PARENT_STORAGE_KEY}:${db.tenantId}`
      : VNEDU_PARENT_STORAGE_KEY;
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...db,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage quota warning
  }
}

export function resetVnEduParentLocalDatabaseToSeed(
  tenantId?: string,
): VnEduParentLocalDatabase {
  const emptyDb = createEmptyVnEduParentDatabase(tenantId);
  saveVnEduParentLocalDatabase(emptyDb, tenantId);
  return emptyDb;
}

export function exportVnEduParentDatabaseJson(db: VnEduParentLocalDatabase): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([JSON.stringify(db, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `toankhaisang-vnedu-parent-db-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Idempotent OTT/SMS notification push (prevents duplicate alerts)
 */
export function pushDedupedInboxMessage(
  db: VnEduParentLocalDatabase,
  newMsg: SchoolInboxMessage,
): VnEduParentLocalDatabase {
  const exists = db.inboxMessages.some(
    (m) => m.idempotencyKey === newMsg.idempotencyKey || m.id === newMsg.id,
  );
  if (exists) return db;

  const updatedMessages = [newMsg, ...db.inboxMessages];
  const updatedChildren = db.children.map((c) => {
    if (c.id !== newMsg.childId) return c;
    const unread = updatedMessages.filter((m) => m.childId === c.id && !m.isRead).length;
    return { ...c, unreadMessagesCount: unread };
  });

  return {
    ...db,
    inboxMessages: updatedMessages,
    children: updatedChildren,
  };
}

/**
 * 2-way sync with Eureka LMS local submissions
 */
export function syncParentDataWithAzotaLocalDb(
  currentDb: VnEduParentLocalDatabase,
): VnEduParentLocalDatabase {
  if (typeof window === "undefined") return currentDb;
  try {
    const rawLms =
      window.localStorage.getItem(EUREKA_LMS_STORAGE_KEY) ||
      window.localStorage.getItem(AZOTA_LMS_STORAGE_KEY);
    if (!rawLms) return currentDb;
    const lmsDb = JSON.parse(rawLms) as {
      submissions?: Array<{
        id: string;
        assignmentId: string;
        examId: string;
        classroomId: string;
        studentId: string;
        studentName: string;
        studentCode: string;
        submittedAt: string;
        score10: number;
        part1Score: number;
        part2Score: number;
        part3Score: number;
        teacherRemark?: string;
      }>;
    };

    if (!lmsDb?.submissions || !Array.isArray(lmsDb.submissions)) {
      return currentDb;
    }

    let nextDb = { ...currentDb };

    for (const sub of lmsDb.submissions) {
      const matchedChild = nextDb.children.find(
        (c) =>
          c.id === sub.studentId ||
          c.studentCode.toUpperCase() === String(sub.studentCode || "").toUpperCase(),
      );
      if (!matchedChild) continue;

      const idempKey = `eureka-sub-${sub.id}-${matchedChild.id}`;
      nextDb = pushDedupedInboxMessage(nextDb, {
        id: `msg-eureka-${sub.id}`,
        idempotencyKey: idempKey,
        childId: matchedChild.id,
        channel: "OTT",
        category: "grade_announcement",
        senderName: matchedChild.schoolName,
        title: `Kết quả bài thi trực tuyến Eureka LMS (${sub.score10}/10đ)`,
        content: `Học sinh ${matchedChild.fullName} (${matchedChild.className}) vừa hoàn thành bài thi trên Eureka LMS đạt ${sub.score10}/10 điểm (Phần I: ${sub.part1Score}đ | Phần II Đúng/Sai: ${sub.part2Score}đ | Phần III Trả lời ngắn: ${sub.part3Score}đ). Nhận xét GV: ${sub.teacherRemark || "Đã ghi nhận vào sổ điểm điện tử."}`,
        createdAt: sub.submittedAt || new Date().toISOString(),
        dateLabel: new Date(sub.submittedAt || Date.now()).toLocaleDateString("vi-VN"),
        timeLabel: new Date(sub.submittedAt || Date.now()).toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        isRead: false,
        actionLinkTab: "gradebook",
      });

      nextDb = {
        ...nextDb,
        subjectGrades: nextDb.subjectGrades.map((g) => {
          if (g.childId !== matchedChild.id || !g.subjectId.startsWith("toan")) return g;
          const scores = g.regularScores.includes(sub.score10)
            ? g.regularScores
            : [...g.regularScores, sub.score10];
          const newAvg = calcTt22SubjectAverage(
            scores,
            g.midtermScore ?? sub.score10,
            g.finalScore ?? sub.score10,
          );
          const rating = calcTt27CompetencyRating(newAvg);
          return {
            ...g,
            regularScores: scores,
            averageScore: newAvg,
            starRating: rating.starRating,
            ratingLabel: rating.label,
            teacherComment: sub.teacherRemark || g.teacherComment,
          };
        }),
      };
    }

    return nextDb;
  } catch {
    return currentDb;
  }
}

export function linkNewChildByStudentCode(params: {
  db: VnEduParentLocalDatabase;
  studentCodeInput: string;
  classCodeInput: string;
  fallbackFullName?: string;
  tenantId?: string;
}): {
  updatedDb: VnEduParentLocalDatabase;
  linkedChild: LinkedChildProfile | null;
  message: string;
} {
  const { db, studentCodeInput, classCodeInput, fallbackFullName, tenantId } = params;
  const code = studentCodeInput.trim().toUpperCase();
  const clsHash = classCodeInput.trim().replace(/^#/, "").toLowerCase();

  if (!code) {
    return {
      updatedDb: db,
      linkedChild: null,
      message: "Vui lòng nhập Mã học sinh (ví dụ: HS12A02 hoặc HS11A01)!",
    };
  }

  const alreadyLinked = db.children.find((c) => c.studentCode.toUpperCase() === code);
  if (alreadyLinked) {
    return {
      updatedDb: db,
      linkedChild: alreadyLinked,
      message: `Học sinh ${alreadyLinked.fullName} (${alreadyLinked.studentCode}) đã được liên kết sẵn trong tài khoản của bạn!`,
    };
  }

  let foundName = fallbackFullName?.trim() || "";
  let foundClassName = clsHash ? `Lớp #${clsHash}` : "Chưa phân lớp";
  let foundClassId = clsHash || `cls-${Date.now()}`;
  let foundChildId = `stu-linked-${Date.now()}`;
  let foundGpa = 0;

  if (typeof window !== "undefined") {
    try {
      const rawLms =
        window.localStorage.getItem(EUREKA_LMS_STORAGE_KEY) ||
        window.localStorage.getItem(AZOTA_LMS_STORAGE_KEY);
      if (rawLms) {
        const lmsDb = JSON.parse(rawLms) as {
          classrooms?: Array<{
            id: string;
            hashId: string;
            name: string;
            students: Array<{
              id: string;
              studentCode: string;
              fullName: string;
              averageScore10: number;
            }>;
          }>;
        };
        for (const cls of lmsDb.classrooms || []) {
          const st = cls.students.find((s) => s.studentCode.toUpperCase() === code);
          if (st) {
            foundName = st.fullName;
            foundClassName = `Lớp ${cls.name}`;
            foundClassId = cls.id;
            foundChildId = st.id;
            foundGpa = st.averageScore10 || 0;
            break;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  if (!foundName) {
    foundName = `Học sinh ${code}`;
  }

  const newChild: LinkedChildProfile = {
    id: foundChildId,
    tenantId: tenantId || db.tenantId || "tks-national",
    studentCode: code,
    fullName: foundName,
    gender: "Nữ",
    dateOfBirth: "",
    stage: "high",
    cardTheme: "blue",
    classId: foundClassId,
    classCodeHash: clsHash || "",
    className: foundClassName,
    schoolName: "Hệ thống Giáo dục Toán Khai Sáng",
    schoolYear: "2026 - 2027",
    homeroomTeacherName: "Giáo viên chủ nhiệm",
    homeroomTeacherPhone: "",
    attendanceRatePct: 100,
    overallGpa10: foundGpa,
    conductTitle: "Đang cập nhật",
    unreadMessagesCount: 0,
    unpaidTuitionVnd: 0,
  };

  const nextDb: VnEduParentLocalDatabase = {
    ...db,
    children: [...db.children, newChild],
  };

  return {
    updatedDb: nextDb,
    linkedChild: newChild,
    message: `Liên kết thành công hồ sơ học sinh "${newChild.fullName}" (${newChild.studentCode} — ${newChild.className})!`,
  };
}

export function buildTuitionVietQrImageUrl(invoice: TuitionInvoice): string {
  return buildSafeVietQrUrl({
    bankBin: invoice.bankBin,
    bankAccountNo: invoice.bankAccountNo,
    bankAccountName: invoice.bankAccountName,
    amountVnd: invoice.totalAmountVnd,
    studentCode: invoice.studentCode,
    billingMonth: invoice.billingMonth,
  });
}

export function classifyChildGrowthWho(
  weightKg: number,
  heightCm: number,
): {
  bmi: number;
  classification: WhoGrowthClassification;
  healthNote: string;
} {
  return classifyChildGrowthWhoCore(weightKg, heightCm);
}
