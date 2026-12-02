import type { UserProfileDoc } from "../modules/vinatest/vinatest-types";

export type MemberAccessStatus = "pending" | "approved" | "revoked";
export type MemberPlanTier = "free" | "paid";
export type IdentityVerificationStatus =
  | "unverified"
  | "pending_review"
  | "verified"
  | "rejected";

export type FeatureAccessTier = "free" | "paid" | "disabled";

export type TeacherFeatureKey =
  | "teacher_std_library"
  | "teacher_exam_bank"
  | "teacher_classroom_basic"
  | "teacher_import_legacy"
  | "teacher_ai_lesson_5512"
  | "teacher_ai_remix"
  | "teacher_ai_grading"
  | "teacher_ai_admin_report"
  | "teacher_export_docx_pdf"
  | "teacher_workspace_sync";

export type StudentFeatureKey =
  | "student_catalog_browse"
  | "student_practice_basic"
  | "student_classroom_join"
  | "student_mock_exam_timed"
  | "student_peer_help"
  | "student_ai_dual_grade"
  | "student_ai_socratic_tutor"
  | "student_custom_matrix"
  | "student_spaced_vault"
  | "student_pvp_battle";

export type FeatureKey = TeacherFeatureKey | StudentFeatureKey;

export interface FeatureCatalogEntry {
  key: FeatureKey;
  role: "teacher" | "student";
  label: string;
  description: string;
  category: string;
  defaultTier: FeatureAccessTier;
}

export interface FeatureEntitlementConfig {
  version: number;
  updatedAt: string;
  updatedBy?: string;
  teacher: Record<TeacherFeatureKey, FeatureAccessTier>;
  student: Record<StudentFeatureKey, FeatureAccessTier>;
}

export const TEACHER_FEATURE_CATALOG: ReadonlyArray<FeatureCatalogEntry> = [
  {
    key: "teacher_std_library",
    role: "teacher",
    label: "Kho Đề Chuẩn hóa v2 & Duyệt Kho 2.067 đề",
    description: "Tra cứu, lọc đề thi và câu hỏi chuẩn hóa theo chương trình GDPT 2018.",
    category: "Kho học liệu",
    defaultTier: "free",
  },
  {
    key: "teacher_exam_bank",
    role: "teacher",
    label: "Biên soạn & Đóng gói Đề thi 3 phần",
    description: "Tạo câu hỏi mới, duyệt đáp án chuẩn và đóng gói bộ đề 12-4-6.",
    category: "Biên soạn",
    defaultTier: "free",
  },
  {
    key: "teacher_classroom_basic",
    role: "teacher",
    label: "Lớp học 2 chiều, Giao bài & Eureka LMS",
    description: "Quản lý danh sách lớp, giao bài tập về nhà và theo dõi học sinh nộp bài.",
    category: "Lớp học",
    defaultTier: "free",
  },
  {
    key: "teacher_import_legacy",
    role: "teacher",
    label: "Nạp Đề cũ Đa định dạng (Word / JSON / CSV)",
    description: "Chuẩn hóa hàng loạt đề thi cũ và đẩy trực tiếp lên thư viện Cloudflare D1.",
    category: "Kho học liệu",
    defaultTier: "paid",
  },
  {
    key: "teacher_ai_lesson_5512",
    role: "teacher",
    label: "AI Soạn Giáo án Công văn 5512",
    description: "Tự động tạo kế hoạch bài dạy 4 hoạt động chuẩn BGDĐT kèm câu hỏi nhanh.",
    category: "Trợ lý AI",
    defaultTier: "paid",
  },
  {
    key: "teacher_ai_remix",
    role: "teacher",
    label: "AI Biến đổi tham số & Phối trộn liên chủ đề",
    description: "Sinh biến thể câu hỏi mới tương đương hoặc chuyển đổi dạng MCQ / Đúng-Sai.",
    category: "Trợ lý AI",
    defaultTier: "paid",
  },
  {
    key: "teacher_ai_grading",
    role: "teacher",
    label: "AI Chấm bài liên hoàn & Gợi ý nhận xét",
    description: "Đối chiếu bài làm học sinh với đáp án chuẩn và tạo nhận xét chi tiết.",
    category: "Trợ lý AI",
    defaultTier: "paid",
  },
  {
    key: "teacher_ai_admin_report",
    role: "teacher",
    label: "AI Báo cáo BGH / Tổ CM & Học bạ số TT70/89",
    description: "Tổng hợp báo cáo chất lượng lớp học và xuất sổ điểm chuẩn Thông tư.",
    category: "Báo cáo & Học bạ",
    defaultTier: "paid",
  },
  {
    key: "teacher_export_docx_pdf",
    role: "teacher",
    label: "Xuất đề Word (.doc) & PDF A4 chuẩn in ấn",
    description: "Tải về bản in đề thi và phiếu đáp án tách biệt kèm công thức LaTeX.",
    category: "Xuất bản",
    defaultTier: "paid",
  },
  {
    key: "teacher_workspace_sync",
    role: "teacher",
    label: "Đồng bộ Google Classroom, Docs & Sheets",
    description: "Đẩy bài tập, điểm số và tài liệu trực tiếp sang Google Workspace của trường.",
    category: "Tích hợp",
    defaultTier: "paid",
  },
];

export const STUDENT_FEATURE_CATALOG: ReadonlyArray<FeatureCatalogEntry> = [
  {
    key: "student_catalog_browse",
    role: "student",
    label: "Duyệt Kho 2.067 Đề & Ôn theo Chuyên đề",
    description: "Tìm đề theo tỉnh/năm/khối lớp và luyện tập các chuyên đề trọng tâm.",
    category: "Kho đề & Ôn tập",
    defaultTier: "free",
  },
  {
    key: "student_practice_basic",
    role: "student",
    label: "Làm bài & Chấm điểm theo Đáp án chuẩn Thầy/Cô",
    description: "Chấm điểm tự động chính xác theo đáp án chuẩn hóa và xem lời giải chi tiết.",
    category: "Luyện tập",
    defaultTier: "free",
  },
  {
    key: "student_classroom_join",
    role: "student",
    label: "Tham gia Lớp học & Làm bài Thầy/Cô giao",
    description: "Nhập mã lớp học, làm bài kiểm tra định kỳ và xem bảng điểm cá nhân.",
    category: "Lớp học",
    defaultTier: "free",
  },
  {
    key: "student_mock_exam_timed",
    role: "student",
    label: "Thi thử 90 phút & Phòng thi CBT Zen",
    description: "Mô phỏng phòng thi THPT thực chiến có đồng hồ đếm ngược và nháp tay.",
    category: "Phòng thi",
    defaultTier: "free",
  },
  {
    key: "student_peer_help",
    role: "student",
    label: "Hỏi bài & Kèm cặp 1-1 cùng Thầy/TNV",
    description: "Gửi câu hỏi vướng mắc để nhận gợi ý từng bước từ giáo viên và bạn giỏi.",
    category: "Cộng đồng",
    defaultTier: "free",
  },
  {
    key: "student_ai_dual_grade",
    role: "student",
    label: "AI Chấm điểm đối chiếu 2 bản & Lời khen/động viên",
    description: "So sánh điểm Đáp án Thầy/Cô với Giám khảo AI kèm nhận xét khích lệ.",
    category: "Trợ lý AI",
    defaultTier: "paid",
  },
  {
    key: "student_ai_socratic_tutor",
    role: "student",
    label: "Gia sư AI Socratic 3 nấc & Hỏi đáp theo câu",
    description: "Gợi mở tư duy từng bước thay vì chép đáp án, hỗ trợ hỏi đáp liên tục.",
    category: "Trợ lý AI",
    defaultTier: "paid",
  },
  {
    key: "student_custom_matrix",
    role: "student",
    label: "Tạo đề Ma trận Tùy biến (12-4-6 / Luyện lỗ hổng)",
    description: "Tự sinh đề thi theo cấu trúc ma trận và độ khó mục tiêu 8+ / 9+.",
    category: "Luyện tập nâng cao",
    defaultTier: "paid",
  },
  {
    key: "student_spaced_vault",
    role: "student",
    label: "Thư viện cá nhân & Nhắc ôn giãn cách 1·3·7·14·30 ngày",
    description: "Lưu câu hay sai vào kho riêng và ôn lại đúng chu kỳ trí nhớ dài hạn.",
    category: "Ghi nhớ",
    defaultTier: "paid",
  },
  {
    key: "student_pvp_battle",
    role: "student",
    label: "Đấu trường Đối kháng & Leo hạng",
    description: "Thi đấu tốc độ trực tiếp và tích lũy XP/Sao thưởng nâng cao.",
    category: "Đấu trường",
    defaultTier: "paid",
  },
];

export const ALL_FEATURE_CATALOG: ReadonlyArray<FeatureCatalogEntry> = [
  ...TEACHER_FEATURE_CATALOG,
  ...STUDENT_FEATURE_CATALOG,
];

export function buildDefaultFeatureEntitlements(): FeatureEntitlementConfig {
  const teacher = {} as Record<TeacherFeatureKey, FeatureAccessTier>;
  for (const item of TEACHER_FEATURE_CATALOG) {
    teacher[item.key as TeacherFeatureKey] = item.defaultTier;
  }
  const student = {} as Record<StudentFeatureKey, FeatureAccessTier>;
  for (const item of STUDENT_FEATURE_CATALOG) {
    student[item.key as StudentFeatureKey] = item.defaultTier;
  }
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    teacher,
    student,
  };
}

export const DEFAULT_FEATURE_ENTITLEMENTS: FeatureEntitlementConfig =
  buildDefaultFeatureEntitlements();

function clampTier(val: unknown, fallback: FeatureAccessTier): FeatureAccessTier {
  if (val === "free" || val === "paid" || val === "disabled") return val;
  return fallback;
}

export function normalizeFeatureEntitlementConfig(
  raw?: unknown,
): FeatureEntitlementConfig {
  const base = buildDefaultFeatureEntitlements();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const rawTeacher =
    obj.teacher && typeof obj.teacher === "object"
      ? (obj.teacher as Record<string, unknown>)
      : {};
  const rawStudent =
    obj.student && typeof obj.student === "object"
      ? (obj.student as Record<string, unknown>)
      : {};

  for (const item of TEACHER_FEATURE_CATALOG) {
    const key = item.key as TeacherFeatureKey;
    base.teacher[key] = clampTier(rawTeacher[key], item.defaultTier);
  }
  for (const item of STUDENT_FEATURE_CATALOG) {
    const key = item.key as StudentFeatureKey;
    base.student[key] = clampTier(rawStudent[key], item.defaultTier);
  }

  return {
    version: typeof obj.version === "number" && obj.version > 0 ? obj.version : 1,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
    updatedBy: typeof obj.updatedBy === "string" ? obj.updatedBy : undefined,
    teacher: base.teacher,
    student: base.student,
  };
}

export function getFeatureTierFromConfig(
  featureKey: FeatureKey,
  config?: FeatureEntitlementConfig | null,
): FeatureAccessTier {
  const normalized = config ? normalizeFeatureEntitlementConfig(config) : DEFAULT_FEATURE_ENTITLEMENTS;
  if (featureKey.startsWith("teacher_")) {
    return normalized.teacher[featureKey as TeacherFeatureKey] ?? "paid";
  }
  return normalized.student[featureKey as StudentFeatureKey] ?? "paid";
}

export function getFeatureCatalogEntry(featureKey: FeatureKey): FeatureCatalogEntry | undefined {
  return ALL_FEATURE_CATALOG.find((item) => item.key === featureKey);
}

export interface FeatureAccessEvaluation {
  allowed: boolean;
  tierRequired: FeatureAccessTier;
  userTier: MemberPlanTier;
  code?:
    | "unauthenticated"
    | "pending_approval"
    | "access_revoked"
    | "suspended"
    | "paid_required"
    | "feature_disabled";
  reason?: string;
}

export function evaluateFeatureAccess(params: {
  featureKey: FeatureKey;
  profile?: Pick<
    UserProfileDoc,
    "personaMode" | "accessStatus" | "planTier" | "accountStatus"
  > | null;
  isAdmin?: boolean;
  config?: FeatureEntitlementConfig | null;
}): FeatureAccessEvaluation {
  const tierRequired = getFeatureTierFromConfig(params.featureKey, params.config);
  const entry = getFeatureCatalogEntry(params.featureKey);
  const featureName = entry?.label || params.featureKey;

  if (params.isAdmin) {
    return {
      allowed: true,
      tierRequired,
      userTier: "paid",
    };
  }

  if (!params.profile) {
    if (tierRequired === "disabled") {
      return {
        allowed: false,
        tierRequired,
        userTier: "free",
        code: "feature_disabled",
        reason: `Tính năng "${featureName}" hiện đang tạm đóng bởi Quản trị viên.`,
      };
    }
    if (tierRequired === "paid") {
      return {
        allowed: false,
        tierRequired,
        userTier: "free",
        code: "unauthenticated",
        reason: `Tính năng "${featureName}" thuộc gói Đóng phí. Vui lòng đăng ký & đăng nhập tài khoản để sử dụng.`,
      };
    }
    return {
      allowed: true,
      tierRequired,
      userTier: "free",
    };
  }

  const userTier: MemberPlanTier = params.profile.planTier === "paid" ? "paid" : "free";

  if (params.profile.accountStatus === "suspended") {
    return {
      allowed: false,
      tierRequired,
      userTier,
      code: "suspended",
      reason: "Tài khoản của bạn hiện đang tạm khóa bởi Quản trị viên.",
    };
  }

  if (params.profile.accessStatus === "revoked") {
    return {
      allowed: false,
      tierRequired,
      userTier,
      code: "access_revoked",
      reason: "Quyền truy cập của tài khoản đã bị huỷ bởi Quản trị viên.",
    };
  }

  if (params.profile.accessStatus === "pending") {
    return {
      allowed: false,
      tierRequired,
      userTier,
      code: "pending_approval",
      reason: "Tài khoản đang chờ Quản trị viên xác thực danh tính và cấp quyền truy cập.",
    };
  }

  if (tierRequired === "disabled") {
    return {
      allowed: false,
      tierRequired,
      userTier,
      code: "feature_disabled",
      reason: `Tính năng "${featureName}" hiện đang được Quản trị viên tạm tắt.`,
    };
  }

  if (tierRequired === "paid" && userTier !== "paid") {
    return {
      allowed: false,
      tierRequired,
      userTier,
      code: "paid_required",
      reason: `"${featureName}" là tính năng thuộc gói Đóng phí (cấu hình bởi Admin). Tài khoản hiện tại đang ở gói Miễn phí.`,
    };
  }

  return {
    allowed: true,
    tierRequired,
    userTier,
  };
}
