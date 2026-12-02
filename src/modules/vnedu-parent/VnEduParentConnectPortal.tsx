"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  GraduationCap,
  HeartPulse,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  verifyAndLinkByQrToken,
  verifyTuitionInvoiceSettlement,
} from "../../adapters/cloudflareEdgeClient";
import { LiveWorkspaceClassroomHub } from "../../components/LiveWorkspaceClassroomHub";
import { notifyParentEmbedHost } from "../../core/embed-sdk";
import { resolveGradingStandardForStage } from "../../core/edu-engines";
import {
  buildTuitionVietQrImageUrl,
  classifyChildGrowthWho,
  exportVnEduParentDatabaseJson,
  linkNewChildByStudentCode,
  loadVnEduParentLocalDatabase,
  pushDedupedInboxMessage,
  saveVnEduParentLocalDatabase,
  syncParentDataWithAzotaLocalDb,
} from "./vnedu-parent-engine";
import type {
  LeaveRequestTicket,
  LinkedChildProfile,
  MedicineInstructionTicket,
  MessageChannelType,
  PhysicalGrowthRecord,
  PickupDropoffRegistration,
  TuitionInvoice,
  VnEduParentLocalDatabase,
} from "./vnedu-parent-types";

export type VnEduScreenTab =
  | "multi_child_switcher"
  | "home_dashboard"
  | "gradebook"
  | "messages_inbox"
  | "attendance_timetable"
  | "tuition_payment"
  | "preschool_suite";

export interface VnEduParentConnectPortalProps {
  currentUser?: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null;
  tenantId?: string;
  compactEmbed?: boolean;
  onOpenPracticeExamForChild?: (params: {
    child: LinkedChildProfile;
    examId?: string;
    weakSkill?: string;
  }) => void;
}

export const VnEduParentConnectPortal: React.FC<VnEduParentConnectPortalProps> = ({
  currentUser,
  tenantId = "tks-national",
  compactEmbed = false,
  onOpenPracticeExamForChild,
}) => {
  const [db, setDb] = useState<VnEduParentLocalDatabase>(() =>
    loadVnEduParentLocalDatabase(tenantId),
  );
  const [activeTab, setActiveTab] = useState<VnEduScreenTab>("home_dashboard");
  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => db.children[0]?.id || "",
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Zero-OTP Child Linking (Student Code + QR Invite Token)
  const [linkMode, setLinkMode] = useState<"qr_token" | "manual_code">("qr_token");
  const [qrInviteInput, setQrInviteInput] = useState<string>("");
  const [linkStudentCode, setLinkStudentCode] = useState<string>("");
  const [linkClassCode, setLinkClassCode] = useState<string>("");
  const [linkStudentName, setLinkStudentName] = useState<string>("");
  const [linkingBusy, setLinkingBusy] = useState(false);

  // Gradebook filters
  const [selectedSemester, setSelectedSemester] = useState<"HK1" | "HK2" | "CA_NAM">("HK1");
  const [showSemesterRetrospectiveModal, setShowSemesterRetrospectiveModal] =
    useState<boolean>(false);

  // Inbox filters
  const [messageFilterChannel, setMessageFilterChannel] = useState<"ALL" | MessageChannelType>(
    "ALL",
  );
  const [chatMessageInput, setChatMessageInput] = useState<string>("");

  // Leave request form
  const [leaveFromDate, setLeaveFromDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [leaveToDate, setLeaveToDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [leaveSession, setLeaveSession] = useState<"CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU">(
    "CA_NGAY",
  );
  const [leaveReasonCategory, setLeaveReasonCategory] = useState<
    LeaveRequestTicket["reasonCategory"]
  >("Ốm / Sốt / Khám bệnh");
  const [leaveReasonDetail, setLeaveReasonDetail] = useState<string>("");

  // Tuition verification & React printable receipt modal
  const [verifyingInvoiceId, setVerifyingInvoiceId] = useState<string | null>(null);
  const [txRefDraftByInvoice, setTxRefDraftByInvoice] = useState<Record<string, string>>({});
  const [receiptModalInvoice, setReceiptModalInvoice] = useState<TuitionInvoice | null>(null);

  // Preschool & Boarding Suite
  const [preschoolSubTab, setPreschoolSubTab] = useState<
    "good_child" | "nutrition_menu" | "physical_growth" | "medicine_pickup"
  >("good_child");
  const [newWeightKg, setNewWeightKg] = useState<number>(0);
  const [newHeightCm, setNewHeightCm] = useState<number>(0);
  const [newMeasureMonth, setNewMeasureMonth] = useState<string>("");

  // Medicine & Pickup
  const [medSymptoms, setMedSymptoms] = useState<string>("");
  const [medList, setMedList] = useState<string>("");
  const [medTime, setMedTime] = useState<string>("11:30 (Sau bữa trưa)");
  const [pickupType, setPickupType] =
    useState<PickupDropoffRegistration["pickupType"]>("Đăng ký đón muộn");
  const [pickupTime, setPickupTime] = useState<string>("17:30");
  const [pickupGuardianName, setPickupGuardianName] = useState<string>("");
  const [pickupGuardianPhone, setPickupGuardianPhone] = useState<string>("");

  // Parent Quick Insight Drawer
  const [showFloatingAiBot, setShowFloatingAiBot] = useState<boolean>(false);

  useEffect(() => {
    saveVnEduParentLocalDatabase(db, tenantId);
  }, [db, tenantId]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((c) => (c === msg ? null : c));
    }, 4500);
  };

  const activeChild = useMemo(
    () => db.children.find((c) => c.id === selectedChildId) || db.children[0],
    [db.children, selectedChildId],
  );

  const isPreschoolTheme = activeChild?.stage === "preschool";
  const gradingStandard = activeChild
    ? resolveGradingStandardForStage(activeChild.stage)
    : "tt22_score10";

  const childGrades = useMemo(
    () =>
      db.subjectGrades.filter(
        (g) =>
          g.childId === activeChild?.id &&
          (selectedSemester === "CA_NAM" || g.semester === selectedSemester),
      ),
    [db.subjectGrades, activeChild, selectedSemester],
  );

  const childMessages = useMemo(
    () =>
      db.inboxMessages.filter(
        (m) =>
          m.childId === activeChild?.id &&
          (messageFilterChannel === "ALL" || m.channel === messageFilterChannel),
      ),
    [db.inboxMessages, activeChild, messageFilterChannel],
  );

  const childTimetable = useMemo(
    () =>
      db.attendanceAndTimetables.find((a) => a.childId === activeChild?.id) ||
      db.attendanceAndTimetables[0],
    [db.attendanceAndTimetables, activeChild],
  );

  const childInvoices = useMemo(
    () => db.tuitionInvoices.filter((inv) => inv.childId === activeChild?.id),
    [db.tuitionInvoices, activeChild],
  );

  const childAwards = useMemo(
    () =>
      db.goodChildAwards.filter((a) => a.childId === activeChild?.id).length > 0
        ? db.goodChildAwards.filter((a) => a.childId === activeChild?.id)
        : db.goodChildAwards,
    [db.goodChildAwards, activeChild],
  );

  const childMenus = useMemo(
    () =>
      db.nutritionMenus.filter((m) => m.childId === activeChild?.id).length > 0
        ? db.nutritionMenus.filter((m) => m.childId === activeChild?.id)
        : db.nutritionMenus,
    [db.nutritionMenus, activeChild],
  );

  const childGrowthRecords = useMemo(
    () =>
      db.physicalGrowthRecords.filter((r) => r.childId === activeChild?.id).length > 0
        ? db.physicalGrowthRecords.filter((r) => r.childId === activeChild?.id)
        : db.physicalGrowthRecords,
    [db.physicalGrowthRecords, activeChild],
  );

  const handleManualSyncWithAzota = () => {
    const synced = syncParentDataWithAzotaLocalDb(db);
    setDb(synced);
    showToast("Đã đồng bộ tức thời bảng điểm & bài nộp mới nhất từ Eureka LMS!");
  };

  const handleLinkChildByCode = () => {
    const res = linkNewChildByStudentCode({
      db,
      studentCodeInput: linkStudentCode,
      classCodeInput: linkClassCode,
      fallbackFullName: linkStudentName,
      tenantId,
    });
    setDb(res.updatedDb);
    if (res.linkedChild) {
      setSelectedChildId(res.linkedChild.id);
      notifyParentEmbedHost({
        type: "CHILD_SELECTED",
        tenantId,
        payload: { studentCode: res.linkedChild.studentCode },
      });
    }
    showToast(res.message);
  };

  const handleLinkByQrToken = async () => {
    if (!qrInviteInput.trim()) {
      showToast("Vui lòng dán mã mời QR từ giáo viên chủ nhiệm.");
      return;
    }
    setLinkingBusy(true);
    try {
      const verified = await verifyAndLinkByQrToken(qrInviteInput.trim());
      const res = linkNewChildByStudentCode({
        db,
        studentCodeInput: verified.studentCode,
        classCodeInput: verified.classCodeHash,
        fallbackFullName: verified.studentName,
        tenantId: verified.tenantId,
      });
      setDb(res.updatedDb);
      if (res.linkedChild) {
        setSelectedChildId(res.linkedChild.id);
        notifyParentEmbedHost({
          type: "CHILD_SELECTED",
          tenantId: verified.tenantId,
          payload: { studentCode: verified.studentCode },
        });
      }
      setQrInviteInput("");
      showToast(res.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Mã mời QR chưa hợp lệ hoặc đã hết hạn.");
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleSubmitLeaveRequest = () => {
    if (!activeChild) return;
    if (!leaveReasonDetail.trim()) {
      showToast("Vui lòng nhập lý do xin nghỉ học cụ thể để GVCN nắm thông tin!");
      return;
    }
    const ticket: LeaveRequestTicket = {
      id: `leave-${Date.now()}`,
      childId: activeChild.id,
      childName: activeChild.fullName,
      className: activeChild.className,
      fromDate: leaveFromDate,
      toDate: leaveToDate,
      session: leaveSession,
      reasonCategory: leaveReasonCategory,
      reasonDetail: leaveReasonDetail.trim(),
      parentPhone: db.parentAccount.phone,
      createdAt: new Date().toISOString(),
      approvalStatus: "pending",
      approvedByTeacher: activeChild.homeroomTeacherName,
    };

    const nextWithMsg = pushDedupedInboxMessage(
      {
        ...db,
        leaveRequests: [ticket, ...db.leaveRequests],
      },
      {
        id: `msg-leave-${ticket.id}`,
        idempotencyKey: `leave-${ticket.id}`,
        childId: activeChild.id,
        channel: "OTT",
        category: "attendance_alert",
        senderName: activeChild.homeroomTeacherName,
        title: "Đã tiếp nhận Đơn xin nghỉ phép trực tuyến",
        content: `Đơn xin nghỉ phép của em ${activeChild.fullName} (${activeChild.className}) ngày ${leaveFromDate} (${leaveSession}) đang chờ GVCN xác nhận. Lý do: ${leaveReasonCategory} - ${leaveReasonDetail.trim()}.`,
        createdAt: new Date().toISOString(),
        dateLabel: new Date().toLocaleDateString("vi-VN"),
        timeLabel: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        isRead: false,
      },
    );

    setDb(nextWithMsg);
    setLeaveReasonDetail("");
    showToast(`Đã gửi đơn xin nghỉ phép cho ${activeChild.fullName} tới ${activeChild.homeroomTeacherName}!`);
  };

  const handleVerifyPayInvoice = async (invoice: TuitionInvoice) => {
    setVerifyingInvoiceId(invoice.id);
    try {
      const txRef = (txRefDraftByInvoice[invoice.id] || "").trim() || undefined;
      const verified = await verifyTuitionInvoiceSettlement({
        invoiceId: invoice.id,
        studentCode: invoice.studentCode,
        amountVnd: invoice.totalAmountVnd,
        transactionRef: txRef,
      });

      const updatedInvoices = db.tuitionInvoices.map((inv) =>
        inv.id === invoice.id
          ? {
              ...inv,
              status: "paid" as const,
              paidAt: verified.settledAt,
              paymentMethod: "VietQR Napas 247" as const,
              transactionRef: verified.transactionRef,
            }
          : inv,
      );

      const updatedChildren = db.children.map((c) => {
        if (c.id !== invoice.childId) return c;
        const remaining = updatedInvoices
          .filter((i) => i.childId === c.id && i.status === "unpaid")
          .reduce((s, i) => s + i.totalAmountVnd, 0);
        return { ...c, unpaidTuitionVnd: remaining };
      });

      setDb((prev) => ({
        ...prev,
        tuitionInvoices: updatedInvoices,
        children: updatedChildren,
      }));
      notifyParentEmbedHost({
        type: "RESIZE",
        tenantId,
        payload: {
          event: "tuition_settled",
          invoiceId: invoice.id,
          transactionRef: verified.transactionRef,
        },
      });
      showToast(
        `Đã đối soát & xác nhận thanh toán hóa đơn ${invoice.id} (${invoice.totalAmountVnd.toLocaleString("vi-VN")}đ)!`,
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : "Chưa ghi nhận giao dịch từ ngân hàng. Vui lòng quét VietQR hoặc liên hệ Tài vụ đối soát.",
      );
    } finally {
      setVerifyingInvoiceId(null);
    }
  };

  const handleAddGrowthRecord = () => {
    if (!activeChild) return;
    const result = classifyChildGrowthWho(newWeightKg, newHeightCm);
    const rec: PhysicalGrowthRecord = {
      id: `grw-${Date.now()}`,
      childId: activeChild.id,
      measureMonth: newMeasureMonth,
      weightKg: newWeightKg,
      heightCm: newHeightCm,
      bmi: result.bmi,
      classification: result.classification,
      healthNote: result.healthNote,
    };
    setDb((prev) => ({
      ...prev,
      physicalGrowthRecords: [rec, ...prev.physicalGrowthRecords],
    }));
    showToast(
      `Đã lưu chỉ số tháng ${newMeasureMonth}: ${newWeightKg}kg / ${newHeightCm}cm (${result.classification})!`,
    );
  };

  const handleSubmitMedicineTicket = () => {
    if (!activeChild || !medList.trim()) {
      showToast("Vui lòng nhập tên thuốc và liều lượng dặn cô giáo!");
      return;
    }
    const ticket: MedicineInstructionTicket = {
      id: `med-${Date.now()}`,
      childId: activeChild.id,
      date: new Date().toISOString().slice(0, 10),
      diseaseSymptoms: medSymptoms.trim() || "Theo dõi sức khỏe",
      medicineList: medList.trim(),
      dosageTime: medTime,
      parentNote: "Nhờ cô giáo cho cháu uống đúng giờ giúp gia đình.",
      nurseConfirmed: false,
      confirmedBy: `Đang gửi tới ${activeChild.homeroomTeacherName}`,
    };
    setDb((prev) => ({
      ...prev,
      medicineTickets: [ticket, ...prev.medicineTickets],
    }));
    setMedSymptoms("");
    setMedList("");
    showToast(`Đã gửi đơn dặn thuốc cho ${activeChild.homeroomTeacherName}!`);
  };

  const handleSubmitPickupRegistration = () => {
    if (!activeChild) return;
    const reg: PickupDropoffRegistration = {
      id: `pick-${Date.now()}`,
      childId: activeChild.id,
      date: new Date().toISOString().slice(0, 10),
      pickupType,
      expectedTime: pickupTime,
      guardianName: pickupGuardianName.trim() || currentUser?.displayName || db.parentAccount.fullName,
      guardianRelation:
        pickupType === "Nhờ người thân đón hộ" ? "Người thân được ủy quyền" : "Bố/Mẹ",
      guardianPhone: pickupGuardianPhone.trim() || db.parentAccount.phone,
      guardianIdCard: "Đã xác thực tài khoản",
      status: "confirmed",
    };
    setDb((prev) => ({
      ...prev,
      pickupRegistrations: [reg, ...prev.pickupRegistrations],
    }));
    setPickupGuardianName("");
    setPickupGuardianPhone("");
    showToast(`Đã đăng ký "${pickupType}" lúc ${pickupTime} cho bé ${activeChild.fullName}!`);
  };

  const handleSwitchChild = (child: LinkedChildProfile) => {
    setSelectedChildId(child.id);
    setActiveTab("home_dashboard");
    notifyParentEmbedHost({
      type: "CHILD_SELECTED",
      tenantId,
      payload: {
        studentCode: child.studentCode,
        stage: child.stage,
      },
    });
    showToast(`Đã chuyển sang hồ sơ của ${child.fullName} (${child.className})!`);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col relative">
      {/* Main portal wrapper hidden when printing official receipt */}
      <div className={receiptModalInvoice ? "print:hidden" : ""}>
        {toastMsg && (
          <div className="fixed bottom-20 md:bottom-6 right-4 z-50 max-w-md bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3 print:hidden">
            <Bell className="h-4 w-4 text-amber-400 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold leading-snug">{toastMsg}</p>
          </div>
        )}

        {/* Quick Insight Assistant */}
        {!compactEmbed && (
          <button
            type="button"
            onClick={() => setShowFloatingAiBot((p) => !p)}
            title="Phân tích nhanh học tập"
            className="fixed right-4 bottom-20 md:bottom-6 z-40 min-h-[44px] px-3.5 py-2 rounded-full bg-blue-700 hover:bg-blue-800 text-white shadow-xl border border-white/20 flex items-center gap-1.5 cursor-pointer print:hidden"
          >
            <Sparkles className="h-4 w-4" />
            <span className="text-xs font-extrabold">Gợi ý AI</span>
          </button>
        )}

        {showFloatingAiBot && activeChild && (
          <div className="fixed right-4 bottom-36 md:bottom-20 z-40 w-80 sm:w-96 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-blue-200 dark:border-blue-800 overflow-hidden print:hidden">
            <div className="bg-blue-700 text-white px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold">Tổng hợp Học tập &amp; Lộ trình Bù lỗ hổng</div>
                <div className="text-[10px] text-blue-100">
                  {activeChild.fullName} ({activeChild.className})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFloatingAiBot(false)}
                className="text-white/80 hover:text-white p-1 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-300">
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 space-y-1">
                <p>
                  • Chuyên cần: <strong className="font-mono tabular-nums">{activeChild.attendanceRatePct}%</strong>
                </p>
                <p>
                  • Điểm trung bình: <strong className="font-mono tabular-nums">{activeChild.overallGpa10}/10</strong> ({activeChild.conductTitle})
                </p>
                <p>
                  • Gợi ý trọng tâm: Ôn tập lại chủ đề{" "}
                  <strong>{childGrades[0]?.weakMicroSkills?.[0] || "Cực trị & Ứng dụng"}</strong> trong 10 phút.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowFloatingAiBot(false);
                    onOpenPracticeExamForChild?.({
                      child: activeChild,
                      examId: childGrades[0]?.recommendedPracticeExamId || "azt-doc-10279",
                      weakSkill: childGrades[0]?.weakMicroSkills?.[0] || "Toán thực tế",
                    });
                  }}
                  className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                >
                  Giao con ôn tập ngay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFloatingAiBot(false);
                    setActiveTab("gradebook");
                  }}
                  className="min-h-[40px] py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold cursor-pointer"
                >
                  Xem điểm
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top Header */}
        <header
          className={`${
            isPreschoolTheme
              ? "bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950"
              : "bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-700 text-white"
          } px-4 pt-4 pb-5 shadow-md print:hidden`}
        >
          <div className="max-w-6xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-base shadow-sm ${
                    isPreschoolTheme
                      ? "bg-white text-amber-700"
                      : "bg-white/15 text-white border border-white/25"
                  }`}
                >
                  <GraduationCap className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold opacity-95">
                    <span>
                      Xin chào, {currentUser?.displayName || db.parentAccount.fullName}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold ${
                        isPreschoolTheme
                          ? "bg-amber-950/15 text-amber-950"
                          : "bg-emerald-400/20 text-emerald-100 border border-emerald-300/30"
                      }`}
                    >
                      Xác thực Gmail / Mã QR (Zero-OTP)
                    </span>
                  </div>
                  <h1 className="text-base sm:text-xl font-black tracking-tight">
                    Sổ Liên Lạc Điện Tử K-12 &amp; Mầm Non · Toán Khai Sáng
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualSyncWithAzota}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                    isPreschoolTheme
                      ? "bg-white/90 hover:bg-white text-slate-900 shadow-xs"
                      : "bg-white/15 hover:bg-white/25 text-white border border-white/20"
                  }`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Đồng bộ Eureka LMS</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("messages_inbox")}
                  aria-label="Hộp thư thông báo"
                  className={`relative min-h-[40px] min-w-[40px] p-2.5 rounded-xl cursor-pointer flex items-center justify-center ${
                    isPreschoolTheme
                      ? "bg-white/90 text-slate-900"
                      : "bg-white/15 text-white border border-white/20"
                  }`}
                >
                  <Bell className="h-4 w-4" />
                  {activeChild && activeChild.unreadMessagesCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center font-mono tabular-nums">
                      {activeChild.unreadMessagesCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {activeChild && (
              <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl p-4 shadow-lg border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-xs shrink-0 ${
                      activeChild.cardTheme === "teal"
                        ? "bg-teal-600"
                        : activeChild.cardTheme === "purple"
                          ? "bg-purple-600"
                          : activeChild.cardTheme === "amber"
                            ? "bg-amber-600"
                            : "bg-blue-700"
                    }`}
                  >
                    <GraduationCap className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base sm:text-lg font-black">{activeChild.fullName}</h2>
                      <span className="text-xs px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono font-bold border border-blue-200 dark:border-blue-800">
                        {activeChild.studentCode}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold">
                        {activeChild.conductTitle}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      <strong>{activeChild.className}</strong> ({activeChild.schoolYear}) ·{" "}
                      {activeChild.schoolName} · GVCN: <strong>{activeChild.homeroomTeacherName}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right hidden md:block pr-3 border-r border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Điểm TB · Chuyên cần
                    </div>
                    <div className="text-sm font-black text-blue-700 dark:text-blue-400 font-mono tabular-nums">
                      {activeChild.overallGpa10.toFixed(2)}đ · {activeChild.attendanceRatePct}%
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab("multi_child_switcher")}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <Users className="h-4 w-4" />
                    <span>Chọn con ({db.children.length})</span>
                  </button>
                </div>
              </div>
            )}

            <nav className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: "home_dashboard" as VnEduScreenTab, label: "Trang chủ" },
                {
                  id: "multi_child_switcher" as VnEduScreenTab,
                  label: `Hồ sơ con (${db.children.length})`,
                },
                { id: "gradebook" as VnEduScreenTab, label: "Bảng điểm" },
                {
                  id: "messages_inbox" as VnEduScreenTab,
                  label: `Tin nhắn (${childMessages.length})`,
                },
                { id: "attendance_timetable" as VnEduScreenTab, label: "Lịch học & Lớp Live" },
                { id: "tuition_payment" as VnEduScreenTab, label: "Học phí VietQR" },
                { id: "preschool_suite" as VnEduScreenTab, label: "Bán trú & Mầm non" },
              ].map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-slate-900 text-white shadow-sm"
                        : isPreschoolTheme
                          ? "bg-white/80 text-slate-900 hover:bg-white"
                          : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
          {/* SCREEN 1: MULTI-CHILD SWITCHER + ZERO-OTP QR INVITE LINKING */}
          {activeTab === "multi_child_switcher" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                <div>
                  <h2 className="text-lg font-extrabold">Chọn hồ sơ học sinh đang theo dõi</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Hỗ trợ liên thông đầy đủ 4 cấp học: Mầm non, Tiểu học (TT27), THCS &amp; THPT (TT22).
                  </p>
                </div>

                <div className="space-y-3">
                  {db.children.map((child) => {
                    const isSelected = child.id === activeChild?.id;
                    const bgMap: Record<LinkedChildProfile["cardTheme"], string> = {
                      teal: "from-teal-600 to-emerald-700",
                      purple: "from-purple-600 to-indigo-700",
                      amber: "from-amber-500 to-orange-600",
                      blue: "from-blue-600 to-indigo-700",
                    };
                    return (
                      <div
                        key={child.id}
                        onClick={() => handleSwitchChild(child)}
                        className={`p-4 rounded-2xl bg-gradient-to-r ${bgMap[child.cardTheme]} text-white shadow-md cursor-pointer transition hover:-translate-y-0.5 flex items-center justify-between gap-4 ${
                          isSelected ? "ring-4 ring-slate-900/30 dark:ring-white/40" : ""
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-black">{child.fullName}</h3>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/20 font-mono font-bold">
                              {child.studentCode}
                            </span>
                          </div>
                          <p className="text-xs text-white/90 font-medium">
                            {child.className} · {child.schoolName}
                          </p>
                          <div className="text-[11px] text-white/90 flex items-center gap-3 font-mono tabular-nums">
                            <span>ĐTB: <strong>{child.overallGpa10}</strong></span>
                            <span>Chuyên cần: <strong>{child.attendanceRatePct}%</strong></span>
                            <span>{child.conductTitle}</span>
                          </div>
                        </div>

                        <span className="shrink-0 px-3 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-xs">
                          {isSelected ? "✓ Đang xem" : "Chọn xem"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold">
                    Xác thực Zero-OTP · Không tốn phí SMS
                  </span>
                  <h3 className="text-base font-extrabold mt-1.5">
                    Liên kết thêm hồ sơ con mới
                  </h3>
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setLinkMode("qr_token")}
                    className={`min-h-[38px] rounded-lg font-extrabold cursor-pointer flex items-center justify-center gap-1.5 ${
                      linkMode === "qr_token"
                        ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Mã mời QR Giáo viên</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkMode("manual_code")}
                    className={`min-h-[38px] rounded-lg font-extrabold cursor-pointer ${
                      linkMode === "manual_code"
                        ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    Mã HS + Mã Lớp
                  </button>
                </div>

                {linkMode === "qr_token" ? (
                  <div className="space-y-3 text-xs">
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      Dán mã mời QR do Giáo viên chủ nhiệm hoặc Quản trị trường cấp từ hệ thống
                      để liên kết tức thì mà không cần xác thực OTP.
                    </p>
                    <input
                      type="text"
                      value={qrInviteInput}
                      onChange={(e) => setQrInviteInput(e.target.value)}
                      placeholder="VD: QR-INV-..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 font-mono font-bold"
                    />
                    <button
                      type="button"
                      disabled={linkingBusy}
                      onClick={handleLinkByQrToken}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {linkingBusy ? "Đang xác thực mã mời..." : "Xác thực Mã QR & Liên kết Con"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block font-bold mb-1">Mã Học Sinh</label>
                      <input
                        type="text"
                        value={linkStudentCode}
                        onChange={(e) => setLinkStudentCode(e.target.value)}
                        placeholder="VD: HS12A02, HS11A01..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Mã Lớp Học (hashId)</label>
                      <input
                        type="text"
                        value={linkClassCode}
                        onChange={(e) => setLinkClassCode(e.target.value)}
                        placeholder="VD: ryo9xp"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Họ và tên học sinh</label>
                      <input
                        type="text"
                        value={linkStudentName}
                        onChange={(e) => setLinkStudentName(e.target.value)}
                        placeholder="Nhập họ và tên học sinh..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleLinkChildByCode}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Liên kết hồ sơ con ngay
                    </button>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
                  <div className="font-bold">Sao lưu dữ liệu Sổ liên lạc</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => exportVnEduParentDatabaseJson(db)}
                      className="flex-1 min-h-[38px] py-1.5 px-3 rounded-lg bg-slate-900 dark:bg-blue-700 text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Tải bản sao JSON</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* EMPTY STATE WHEN NO CHILD IS LINKED */}
          {!activeChild && activeTab !== "multi_child_switcher" && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400">
                <Users className="h-6 w-6" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Chưa có hồ sơ học sinh nào được liên kết
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                Phụ huynh vui lòng dán mã mời QR từ giáo viên chủ nhiệm hoặc nhập Mã học sinh để bắt đầu theo dõi bảng điểm, chuyên cần và học phí thực tế.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("multi_child_switcher")}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <QrCode className="h-4 w-4" />
                <span>Liên kết hồ sơ con ngay</span>
              </button>
            </div>
          )}

          {/* SCREEN 2: HOME DASHBOARD */}
          {activeTab === "home_dashboard" && activeChild && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold">Tiện ích nổi bật cho Phụ huynh</h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Đang xem: <strong>{activeChild.fullName}</strong> ({activeChild.className})
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
                  {[
                    {
                      title: "Lịch học & Live",
                      desc: "Meet / Zoom & Nghỉ phép",
                      icon: Calendar,
                      color: "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800",
                      onClick: () => setActiveTab("attendance_timetable"),
                    },
                    {
                      title: "Tin nhắn đến",
                      desc: `${activeChild.unreadMessagesCount} tin mới`,
                      icon: MessageCircle,
                      color: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
                      onClick: () => setActiveTab("messages_inbox"),
                    },
                    {
                      title: activeChild.stage === "preschool" ? "Đón trả trẻ" : "Bảng điểm",
                      desc:
                        activeChild.stage === "preschool"
                          ? "Đăng ký người đón"
                          : `ĐTB: ${activeChild.overallGpa10}đ`,
                      icon: BookOpen,
                      color: "bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
                      onClick: () =>
                        activeChild.stage === "preschool"
                          ? (setPreschoolSubTab("medicine_pickup"), setActiveTab("preschool_suite"))
                          : setActiveTab("gradebook"),
                    },
                    {
                      title: activeChild.stage === "preschool" ? "Sức khỏe & Thực đơn" : "Bán trú & BMI",
                      desc: "Theo dõi WHO & 3 bữa",
                      icon: HeartPulse,
                      color: "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
                      onClick: () => {
                        setPreschoolSubTab(
                          activeChild.stage === "preschool" ? "good_child" : "physical_growth",
                        );
                        setActiveTab("preschool_suite");
                      },
                    },
                    {
                      title: "Học phí VietQR",
                      desc:
                        activeChild.unpaidTuitionVnd > 0
                          ? `${(activeChild.unpaidTuitionVnd / 1000).toLocaleString("vi-VN")}k chờ đóng`
                          : "Đã hoàn tất",
                      icon: CreditCard,
                      color: "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
                      onClick: () => setActiveTab("tuition_payment"),
                    },
                  ].map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={item.onClick}
                        className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 bg-white dark:bg-slate-900 flex flex-col items-center text-center group cursor-pointer transition hover:-translate-y-0.5"
                      >
                        <div
                          className={`w-12 h-12 rounded-2xl border ${item.color} flex items-center justify-center mb-2.5`}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="font-extrabold text-xs sm:text-sm">{item.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-extrabold text-sm">Điểm số &amp; Đánh giá mới nhất</h4>
                    <button
                      type="button"
                      onClick={() => setActiveTab("gradebook")}
                      className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Xem toàn bộ →
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {childGrades.slice(0, 3).map((g) => (
                      <div
                        key={g.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-extrabold text-xs sm:text-sm">{g.subjectName}</div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
                            {"★".repeat(g.starRating)} {g.ratingLabel}
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {g.teacherComment}
                          </p>
                        </div>
                        <div className="w-12 h-12 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0 font-mono tabular-nums">
                          {g.averageScore}đ
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-extrabold text-sm">Thông báo OTT / SMS mới nhất</h4>
                    <button
                      type="button"
                      onClick={() => setActiveTab("messages_inbox")}
                      className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Tất cả tin nhắn →
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {childMessages.slice(0, 3).map((m) => (
                      <div
                        key={m.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-extrabold text-blue-700 dark:text-blue-400">
                            {m.senderName}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 font-bold font-mono tabular-nums">
                            {m.channel} · {m.timeLabel}
                          </span>
                        </div>
                        <div className="text-xs font-bold">{m.title}</div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                          {m.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SCREEN 3: ELECTRONIC GRADEBOOK */}
          {activeTab === "gradebook" && activeChild && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs font-extrabold text-blue-900 dark:text-blue-200">
                    {activeChild.className} ({activeChild.schoolYear}) ·{" "}
                    {gradingStandard === "tt27_competency"
                      ? "Chuẩn TT27 Tiểu học"
                      : gradingStandard === "preschool_milestone"
                        ? "Đánh giá Mầm non"
                        : "Chuẩn TT22 THCS/THPT"}
                  </div>
                  <select
                    value={selectedSemester}
                    onChange={(e) =>
                      setSelectedSemester(e.target.value as "HK1" | "HK2" | "CA_NAM")
                    }
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold"
                  >
                    <option value="HK1">Học kỳ 1</option>
                    <option value="HK2">Học kỳ 2</option>
                    <option value="CA_NAM">Cả năm</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowSemesterRetrospectiveModal((p) => !p)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border-2 border-blue-600 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-extrabold cursor-pointer"
                >
                  Nhìn lại học kỳ 1
                </button>
              </div>

              {showSemesterRetrospectiveModal && (
                <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-2xl p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black">
                        TỔNG KẾT HỌC KỲ 1
                      </span>
                      <h3 className="text-xl font-black mt-1">
                        Hành trình học tập của {activeChild.fullName} ({activeChild.className})
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSemesterRetrospectiveModal(false)}
                      className="text-white/80 hover:text-white text-sm font-bold cursor-pointer"
                    >
                      Đóng ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="p-3.5 rounded-xl bg-white/10">
                      <div className="text-xs text-blue-200">Điểm TB Học kỳ</div>
                      <div className="text-2xl font-black text-amber-300 font-mono tabular-nums">
                        {activeChild.overallGpa10.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/10">
                      <div className="text-xs text-blue-200">Tỷ lệ Chuyên cần</div>
                      <div className="text-2xl font-black text-emerald-300 font-mono tabular-nums">
                        {activeChild.attendanceRatePct}%
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/10">
                      <div className="text-xs text-blue-200">Danh hiệu</div>
                      <div className="text-base font-black text-white mt-1">
                        {activeChild.conductTitle}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/10">
                      <div className="text-xs text-blue-200">Môn dẫn đầu</div>
                      <div className="text-base font-black text-white mt-1">
                        Toán học &amp; Tiếng Anh
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {childGrades.map((g) => (
                  <div
                    key={g.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="bg-emerald-600 text-white px-4 py-2.5 flex items-center justify-between">
                        <span className="font-extrabold text-sm">{g.subjectName}</span>
                        <span className="text-xs bg-white/20 px-2.5 py-0.5 rounded-full font-bold">
                          GV: {g.teacherName}
                        </span>
                      </div>

                      <div className="p-4 flex items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-extrabold">
                            <span className="text-amber-500">{"★".repeat(g.starRating)}</span>
                            <span>{g.ratingLabel}</span>
                          </div>

                          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5 pt-1 font-mono tabular-nums">
                            <div>
                              • Thường xuyên:{" "}
                              <strong>{g.regularScores.map((s) => `${s}đ`).join(" ; ")}</strong>
                            </div>
                            <div>
                              • Giữa kỳ: <strong>{g.midtermScore ?? "—"}đ</strong> · Cuối kỳ:{" "}
                              <strong>{g.finalScore ?? "—"}đ</strong>
                            </div>
                          </div>
                        </div>

                        <div className="w-16 h-16 rounded-full border-4 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 flex flex-col items-center justify-center shrink-0">
                          <span className="text-lg font-black leading-none font-mono tabular-nums">
                            {g.averageScore}đ
                          </span>
                          <span className="text-[10px] font-bold">ĐTBm</span>
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-xs text-slate-700 dark:text-slate-300">
                        <strong>Nhận xét:</strong> &ldquo;{g.teacherComment}&rdquo;
                      </div>

                      {g.weakMicroSkills && g.weakMicroSkills.length > 0 && (
                        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-700">
                          <div className="text-[11px] text-rose-700 dark:text-rose-400 font-semibold">
                            Cần ôn thêm: <strong>{g.weakMicroSkills.join(", ")}</strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenPracticeExamForChild?.({
                                child: activeChild,
                                examId: g.recommendedPracticeExamId,
                                weakSkill: g.weakMicroSkills?.[0],
                              });
                              showToast(
                                `Đã mở bài tập bổ trợ "${g.weakMicroSkills?.[0]}" cho ${activeChild.fullName}!`,
                              );
                            }}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold cursor-pointer"
                          >
                            ⚡ Cho con luyện bù ngay
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SCREEN 4: MESSAGES INBOX */}
          {activeTab === "messages_inbox" && activeChild && (
            <div className="max-w-4xl mx-auto space-y-5">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: "ALL", label: "Tất cả" },
                    { id: "OTT", label: "OTT (App Push)" },
                    { id: "SMS", label: "SMS Nhà mạng" },
                    { id: "AI_ALERT", label: "Gia sư AI báo cáo" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() =>
                        setMessageFilterChannel(tab.id as "ALL" | MessageChannelType)
                      }
                      className={`min-h-[36px] px-4 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer ${
                        messageFilterChannel === tab.id
                          ? "bg-blue-700 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDb((prev) => ({
                      ...prev,
                      inboxMessages: prev.inboxMessages.map((m) =>
                        m.childId === activeChild.id ? { ...m, isRead: true } : m,
                      ),
                      children: prev.children.map((c) =>
                        c.id === activeChild.id ? { ...c, unreadMessagesCount: 0 } : c,
                      ),
                    }));
                    showToast("Đã đánh dấu đọc tất cả tin nhắn!");
                  }}
                  className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  ✓ Đánh dấu đã đọc tất cả
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                {childMessages.map((msg) => (
                  <div
                    key={msg.id}
                    onClick={() => {
                      setDb((prev) => ({
                        ...prev,
                        inboxMessages: prev.inboxMessages.map((m) =>
                          m.id === msg.id ? { ...m, isRead: true } : m,
                        ),
                      }));
                    }}
                    className={`p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer flex items-start gap-3 ${
                      !msg.isRead ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
                    }`}
                  >
                    <span
                      className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${
                        !msg.isRead ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"
                      }`}
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-xs sm:text-sm">{msg.senderName}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-black ${
                            msg.channel === "OTT"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                              : msg.channel === "SMS"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300"
                          }`}
                        >
                          {msg.channel}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {msg.dateLabel} · {msg.timeLabel}
                        </span>
                      </div>
                      <div className="text-xs font-bold">{msg.title}</div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {msg.content}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                <div className="text-xs font-extrabold">
                  Nhắn tin trực tiếp cho GVCN: {activeChild.homeroomTeacherName}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={chatMessageInput}
                    onChange={(e) => setChatMessageInput(e.target.value)}
                    placeholder="Nhập nội dung trao đổi với giáo viên chủ nhiệm..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!chatMessageInput.trim()) return;
                      const next = pushDedupedInboxMessage(db, {
                        id: `msg-chat-${Date.now()}`,
                        idempotencyKey: `chat-${Date.now()}`,
                        childId: activeChild.id,
                        channel: "OTT",
                        category: "teacher_chat",
                        senderName: `Phụ huynh gửi ${activeChild.homeroomTeacherName}`,
                        title: "Tin nhắn trao đổi từ Phụ huynh",
                        content: chatMessageInput.trim(),
                        createdAt: new Date().toISOString(),
                        dateLabel: new Date().toLocaleDateString("vi-VN"),
                        timeLabel: new Date().toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        }),
                        isRead: true,
                      });
                      setDb(next);
                      setChatMessageInput("");
                      showToast(`Đã gửi tin nhắn tới ${activeChild.homeroomTeacherName}!`);
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Gửi</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* SCREEN 5: ATTENDANCE, TIMETABLE, LIVE CLASSES & LEAVE REQUEST */}
          {activeTab === "attendance_timetable" && activeChild && (
            <div className="space-y-6">
              {/* Live Online Classes (Google Meet / Zoom / Livestream) for this learner */}
              <LiveWorkspaceClassroomHub
                tenantId={activeChild.tenantId || tenantId}
                classroomId={activeChild.classId || "cls-global-live"}
                classroomName={`${activeChild.className} — ${activeChild.schoolName}`}
                canManage={false}
                compact
                currentUser={{
                  uid: currentUser?.uid || activeChild.id,
                  displayName: activeChild.fullName,
                  studentCode: activeChild.studentCode,
                }}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div>
                      <h3 className="text-base font-extrabold">
                        Điểm danh &amp; Thời khóa biểu hàng ngày
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {childTimetable?.dayOfWeekLabel} · Học sinh:{" "}
                        <strong>{activeChild.fullName}</strong>
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold font-mono tabular-nums">
                      ✓ Có mặt ({childTimetable?.checkInTime} - {childTimetable?.checkOutTime})
                    </span>
                  </div>

                  <div className="space-y-3">
                    {childTimetable?.periods.map((p) => (
                      <div
                        key={p.periodIndex}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 flex items-start gap-3"
                      >
                        <div className="px-2.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-extrabold shrink-0 text-center">
                          <div>Tiết {p.periodIndex}</div>
                          <div className="text-[10px] font-mono opacity-90">{p.timeRange}</div>
                        </div>
                        <div>
                          <div className="font-extrabold text-xs sm:text-sm">{p.subjectName}</div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                            {p.lessonTopic}
                          </p>
                          {p.roomOrNote && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                              {p.roomOrNote}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {childTimetable?.teacherDailyNote && (
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs space-y-1">
                      <div className="font-extrabold text-amber-950 dark:text-amber-200">
                        Nhận xét của giáo viên trong ngày:
                      </div>
                      <p className="text-amber-900 dark:text-amber-300 leading-relaxed">
                        {childTimetable.teacherDailyNote}
                      </p>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3.5">
                    <h3 className="text-base font-extrabold">Gửi Đơn Xin Nghỉ Phép Trực Tuyến</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Chuyển trực tiếp tới GVCN <strong>{activeChild.homeroomTeacherName}</strong>.
                    </p>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block font-bold mb-1">Từ ngày</label>
                        <input
                          type="date"
                          value={leaveFromDate}
                          onChange={(e) => setLeaveFromDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">Đến ngày</label>
                        <input
                          type="date"
                          value={leaveToDate}
                          onChange={(e) => setLeaveToDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block font-bold mb-1">Buổi nghỉ</label>
                        <select
                          value={leaveSession}
                          onChange={(e) =>
                            setLeaveSession(
                              e.target.value as "CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU",
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                        >
                          <option value="CA_NGAY">Nghỉ cả ngày</option>
                          <option value="BUOI_SANG">Chỉ buổi sáng</option>
                          <option value="BUOI_CHIEU">Chỉ buổi chiều</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold mb-1">Nhóm lý do</label>
                        <select
                          value={leaveReasonCategory}
                          onChange={(e) =>
                            setLeaveReasonCategory(
                              e.target.value as LeaveRequestTicket["reasonCategory"],
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                        >
                          <option value="Ốm / Sốt / Khám bệnh">Ốm / Sốt / Khám bệnh</option>
                          <option value="Việc gia đình">Việc gia đình</option>
                          <option value="Tham gia kỳ thi / Sự kiện">Tham gia kỳ thi / Sự kiện</option>
                          <option value="Lý do khác">Lý do khác</option>
                        </select>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={leaveReasonDetail}
                      onChange={(e) => setLeaveReasonDetail(e.target.value)}
                      placeholder="Nhập lý do chi tiết..."
                      className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 text-xs"
                    />

                    <button
                      type="button"
                      onClick={handleSubmitLeaveRequest}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Gửi Đơn Xin Nghỉ Phép Cho GVCN
                    </button>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                    <h4 className="text-xs font-extrabold uppercase text-slate-500">
                      Lịch sử đơn xin nghỉ phép ({db.leaveRequests.length})
                    </h4>
                    {db.leaveRequests.map((lv) => (
                      <div
                        key={lv.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold">
                            {lv.childName} ({lv.fromDate})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                              lv.approvalStatus === "approved"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            }`}
                          >
                            {lv.approvalStatus === "approved" ? "✓ Đã duyệt" : "Đang chờ GVCN"}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          {lv.reasonCategory}: {lv.reasonDetail}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SCREEN 6: TUITION VIETQR + SERVER VERIFICATION + REACT PRINT RECEIPT */}
          {activeTab === "tuition_payment" && activeChild && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
                <h2 className="text-lg font-extrabold">
                  Thanh Toán Học Phí &amp; Khoản Thu Trực Tuyến (VietQR Napas 247)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Quét mã QR ngân hàng, nhập mã giao dịch đối soát hoặc chờ Tài vụ nhà trường xác
                  nhận tự động qua webhook, và in Biên lai PDF trực tiếp ngay trong ứng dụng.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {childInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                        <div>
                          <span className="text-xs font-mono font-bold text-slate-500">
                            #{inv.id}
                          </span>
                          <h3 className="text-base font-extrabold">
                            Học phí &amp; Bán trú — {inv.billingMonth}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            HS: <strong>{inv.childName}</strong> ({inv.studentCode} · {inv.className})
                          </p>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                            inv.status === "paid"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                          }`}
                        >
                          {inv.status === "paid" ? "✓ ĐÃ THANH TOÁN" : "CHỜ THANH TOÁN"}
                        </span>
                      </div>

                      <div className="space-y-2 text-xs">
                        {inv.items.map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between py-1.5 border-b border-dashed border-slate-200 dark:border-slate-700"
                          >
                            <span className="text-slate-700 dark:text-slate-300">{item.name}</span>
                            <span className="font-bold font-mono tabular-nums">
                              {item.amountVnd.toLocaleString("vi-VN")} ₫
                            </span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between pt-2 text-sm font-black text-blue-700 dark:text-blue-400 font-mono tabular-nums">
                          <span>TỔNG CỘNG:</span>
                          <span>{inv.totalAmountVnd.toLocaleString("vi-VN")} ₫</span>
                        </div>
                      </div>

                      {inv.status === "unpaid" && (
                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                          <div className="flex flex-col sm:flex-row items-center gap-4">
                            <img
                              src={buildTuitionVietQrImageUrl(inv)}
                              alt="VietQR Học phí"
                              className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1.5 object-contain shrink-0"
                            />
                            <div className="text-xs space-y-1">
                              <div className="font-extrabold">Quét mã VietQR bằng App Ngân hàng</div>
                              <div>• Ngân hàng: <strong>{inv.bankName}</strong></div>
                              <div>• Số TK: <strong className="font-mono">{inv.bankAccountNo}</strong></div>
                              <div>• Chủ TK: <strong>{inv.bankAccountName}</strong></div>
                              <div>
                                • Nội dung:{" "}
                                <code className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-900 dark:text-blue-300 font-bold">
                                  HOCPHI {inv.studentCode}
                                </code>
                              </div>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={txRefDraftByInvoice[inv.id] || ""}
                            onChange={(e) =>
                              setTxRefDraftByInvoice((prev) => ({
                                ...prev,
                                [inv.id]: e.target.value,
                              }))
                            }
                            placeholder="Nhập mã giao dịch ngân hàng để đối soát (tùy chọn)..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setReceiptModalInvoice(inv)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Xem &amp; In Biên lai PDF</span>
                      </button>
                      {inv.status === "unpaid" && (
                        <button
                          type="button"
                          disabled={verifyingInvoiceId === inv.id}
                          onClick={() => handleVerifyPayInvoice(inv)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {verifyingInvoiceId === inv.id
                              ? "Đang đối soát..."
                              : "Đối soát & Xác nhận Giao dịch"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SCREEN 7 & 8: PRESCHOOL & BOARDING SUITE */}
          {activeTab === "preschool_suite" && activeChild && (
            <div className="space-y-5">
              <div className="bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 text-slate-950 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-950/15 font-black uppercase">
                    Chuyên biệt Mầm non &amp; Bán trú K-12
                  </span>
                  <h2 className="text-lg sm:text-xl font-black mt-0.5">
                    Sổ Sức Khỏe, Thực Đơn Dinh Dưỡng &amp; Đón Trả — {activeChild.fullName}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 bg-white/85 p-1.5 rounded-xl">
                  {[
                    { id: "good_child", label: "Phiếu bé ngoan" },
                    { id: "nutrition_menu", label: "Thực đơn 3 bữa" },
                    { id: "physical_growth", label: "Chiều cao & BMI WHO" },
                    { id: "medicine_pickup", label: "Dặn thuốc & Đón trẻ" },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        setPreschoolSubTab(
                          st.id as
                            | "good_child"
                            | "nutrition_menu"
                            | "physical_growth"
                            | "medicine_pickup",
                        )
                      }
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                        preschoolSubTab === st.id
                          ? "bg-slate-900 text-white"
                          : "text-slate-800 hover:bg-white"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {preschoolSubTab === "good_child" && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {childAwards.map((aw) => (
                    <div
                      key={aw.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-800 p-5 space-y-3 text-center"
                    >
                      <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300 uppercase">
                        {aw.weekLabel} · {aw.monthLabel}
                      </div>
                      <h4 className="font-black text-base">{aw.title}</h4>
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900 text-xs text-slate-700 dark:text-slate-300 text-left">
                        <strong>Nhận xét của cô giáo:</strong>
                        <p className="mt-1 leading-relaxed">&ldquo;{aw.teacherComment}&rdquo;</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {preschoolSubTab === "nutrition_menu" && (
                <div className="space-y-4">
                  {childMenus.map((menu) => (
                    <div
                      key={menu.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-extrabold text-base">
                          Thực đơn dinh dưỡng — {menu.dayOfWeekLabel}
                        </h3>
                        <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold font-mono tabular-nums">
                          {menu.totalCaloriesKcal} Kcal
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="p-4 rounded-2xl bg-blue-600 text-white space-y-2">
                          <div className="flex items-center justify-between font-black text-sm">
                            <span>Bữa sáng</span>
                            <span className="text-xs opacity-80 font-mono">07:30</span>
                          </div>
                          <ul className="text-xs space-y-1 font-medium">
                            {menu.breakfastItems.map((it, i) => (
                              <li key={i}>• {it}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="p-4 rounded-2xl bg-purple-600 text-white space-y-2">
                          <div className="flex items-center justify-between font-black text-sm">
                            <span>Bữa trưa</span>
                            <span className="text-xs opacity-80 font-mono">11:00</span>
                          </div>
                          <ul className="text-xs space-y-1 font-medium">
                            {menu.lunchItems.map((it, i) => (
                              <li key={i}>• {it}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="p-4 rounded-2xl bg-orange-500 text-white space-y-2">
                          <div className="flex items-center justify-between font-black text-sm">
                            <span>Bữa phụ chiều</span>
                            <span className="text-xs opacity-80 font-mono">14:30</span>
                          </div>
                          <ul className="text-xs space-y-1 font-medium">
                            {menu.snackItems.map((it, i) => (
                              <li key={i}>• {it}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-950 dark:text-emerald-200">
                        <strong>Tư vấn dinh dưỡng tại nhà:</strong> {menu.nutritionistNote}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {preschoolSubTab === "physical_growth" && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                    <h3 className="font-extrabold text-base">
                      Lịch Sử Đo Chiều Cao &amp; Cân Nặng (Chuẩn WHO)
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-700 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200">
                            <th className="py-2.5 px-3 font-extrabold">Tháng</th>
                            <th className="py-2.5 px-3 font-extrabold">Cân / Cao</th>
                            <th className="py-2.5 px-3 font-extrabold">BMI</th>
                            <th className="py-2.5 px-3 font-extrabold">Phân loại WHO</th>
                            <th className="py-2.5 px-3 font-extrabold">Ghi chú</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {childGrowthRecords.map((rec) => (
                            <tr key={rec.id}>
                              <td className="py-2.5 px-3 font-mono font-bold tabular-nums">
                                {rec.measureMonth}
                              </td>
                              <td className="py-2.5 px-3 font-extrabold font-mono tabular-nums">
                                {rec.weightKg} kg / {rec.heightCm} cm
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums">{rec.bmi}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full font-extrabold ${
                                    rec.classification === "Bình thường"
                                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                      : rec.classification.startsWith("Cao lớn")
                                        ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                                        : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                  }`}
                                >
                                  {rec.classification}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                {rec.healthNote}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 text-xs">
                    <h4 className="font-extrabold text-sm">Cập nhật chỉ số đo mới</h4>
                    <div>
                      <label className="block font-bold mb-1">Tháng đo (MM/YYYY)</label>
                      <input
                        type="text"
                        value={newMeasureMonth}
                        onChange={(e) => setNewMeasureMonth(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold mb-1">Cân nặng (kg)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={newWeightKg}
                          onChange={(e) => setNewWeightKg(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">Chiều cao (cm)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={newHeightCm}
                          onChange={(e) => setNewHeightCm(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono font-bold"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddGrowthRecord}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold cursor-pointer"
                    >
                      Phân Tích WHO &amp; Lưu Sổ Sức Khỏe
                    </button>
                  </div>
                </div>
              )}

              {preschoolSubTab === "medicine_pickup" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3.5">
                    <h3 className="font-extrabold text-base">
                      Gửi Đơn Dặn Thuốc Cho Cô Giáo &amp; Y Tế Trường
                    </h3>
                    <input
                      type="text"
                      value={medSymptoms}
                      onChange={(e) => setMedSymptoms(e.target.value)}
                      placeholder="Triệu chứng của bé (VD: Ho nhẹ, sổ mũi)..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                    />
                    <input
                      type="text"
                      value={medList}
                      onChange={(e) => setMedList(e.target.value)}
                      placeholder="Tên thuốc & Liều lượng..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                    />
                    <input
                      type="text"
                      value={medTime}
                      onChange={(e) => setMedTime(e.target.value)}
                      placeholder="Khung giờ uống..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                    />
                    <button
                      type="button"
                      onClick={handleSubmitMedicineTicket}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold cursor-pointer"
                    >
                      Gửi Đơn Dặn Thuốc
                    </button>

                    <div className="space-y-2 pt-2">
                      {db.medicineTickets.map((mt) => (
                        <div
                          key={mt.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        >
                          <div className="font-bold">
                            {mt.date}: {mt.medicineList} ({mt.dosageTime})
                          </div>
                          <div className="text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                            {mt.confirmedBy}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3.5">
                    <h3 className="font-extrabold text-base">
                      Đăng Ký Đón Muộn / Ủy Quyền Người Thân Đón Trẻ
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      <select
                        value={pickupType}
                        onChange={(e) =>
                          setPickupType(
                            e.target.value as PickupDropoffRegistration["pickupType"],
                          )
                        }
                        className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-semibold"
                      >
                        <option value="Đăng ký đón muộn">Đăng ký đón muộn</option>
                        <option value="Đăng ký đón sớm">Đăng ký đón sớm</option>
                        <option value="Nhờ người thân đón hộ">Nhờ người thân đón hộ</option>
                      </select>
                      <input
                        type="text"
                        value={pickupTime}
                        onChange={(e) => setPickupTime(e.target.value)}
                        placeholder="Giờ đón dự kiến (17:30)..."
                        className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono"
                      />
                    </div>
                    <input
                      type="text"
                      value={pickupGuardianName}
                      onChange={(e) => setPickupGuardianName(e.target.value)}
                      placeholder="Họ tên người đón..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600"
                    />
                    <input
                      type="text"
                      value={pickupGuardianPhone}
                      onChange={(e) => setPickupGuardianPhone(e.target.value)}
                      placeholder="Số điện thoại người đón..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSubmitPickupRegistration}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer"
                    >
                      Xác Nhận Đăng Ký Đón Trẻ
                    </button>

                    <div className="space-y-2 pt-2">
                      {db.pickupRegistrations.map((pk) => (
                        <div
                          key={pk.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        >
                          <div className="font-bold">
                            {pk.pickupType} ({pk.expectedTime}) — {pk.guardianName}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">
                            SĐT: {pk.guardianPhone} · Trạng thái: <strong>Đã ghi nhận</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Safe In-App React Printable Receipt Modal (@media print ready, zero window.open / document.write) */}
      {receiptModalInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white text-slate-900 p-6 shadow-2xl space-y-5 print:border-none print:shadow-none print:max-w-none">
            <div className="flex items-start justify-between border-b-2 border-blue-800 pb-3">
              <div>
                <div className="text-base font-black uppercase text-blue-900">
                  {receiptModalInvoice.schoolName}
                </div>
                <div className="text-xs text-slate-600">
                  Hệ thống Sổ Liên Lạc Điện Tử · Toán Khai Sáng
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-black uppercase">BIÊN LAI HỌC PHÍ ĐIỆN TỬ</div>
                <div className="text-xs font-mono font-bold text-slate-700">
                  #{receiptModalInvoice.id}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div>
                <strong>Học sinh:</strong> {receiptModalInvoice.childName} (
                {receiptModalInvoice.studentCode})
              </div>
              <div>
                <strong>Lớp:</strong> {receiptModalInvoice.className}
              </div>
              <div>
                <strong>Kỳ thanh toán:</strong> {receiptModalInvoice.billingMonth}
              </div>
              <div>
                <strong>Trạng thái:</strong>{" "}
                <span
                  className={`font-extrabold ${
                    receiptModalInvoice.status === "paid" ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {receiptModalInvoice.status === "paid" ? "ĐÃ THANH TOÁN" : "CHỜ THANH TOÁN"}
                </span>
              </div>
              {receiptModalInvoice.paidAt && (
                <div className="sm:col-span-2 font-mono text-[11px] text-slate-600">
                  Thời gian: {new Date(receiptModalInvoice.paidAt).toLocaleString("vi-VN")} · Mã GD:{" "}
                  {receiptModalInvoice.transactionRef || "VIETQR247"}
                </div>
              )}
            </div>

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-3 py-2 text-center w-12">STT</th>
                  <th className="border border-slate-300 px-3 py-2 text-left">Nội dung khoản thu</th>
                  <th className="border border-slate-300 px-3 py-2 text-right w-40">Số tiền (VNĐ)</th>
                </tr>
              </thead>
              <tbody>
                {receiptModalInvoice.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="border border-slate-300 px-3 py-2 text-center font-mono">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 px-3 py-2">{it.name}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right font-bold font-mono tabular-nums">
                      {it.amountVnd.toLocaleString("vi-VN")} ₫
                    </td>
                  </tr>
                ))}
                <tr className="bg-blue-50 font-black text-sm">
                  <td colSpan={2} className="border border-slate-300 px-3 py-2.5 text-right">
                    TỔNG CỘNG:
                  </td>
                  <td className="border border-slate-300 px-3 py-2.5 text-right text-blue-800 font-mono tabular-nums">
                    {receiptModalInvoice.totalAmountVnd.toLocaleString("vi-VN")} ₫
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-4 pt-4 text-center text-xs">
              <div>
                <strong>PHỤ HUYNH HỌC SINH</strong>
                <div className="italic text-slate-500 mt-1">(Xác nhận điện tử)</div>
              </div>
              <div>
                <strong>PHÒNG TÀI VỤ NHÀ TRƯỜNG</strong>
                <div className="italic text-slate-500 mt-1">(Đối soát tự động)</div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 print:hidden">
              <button
                type="button"
                onClick={() => setReceiptModalInvoice(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Printer className="h-4 w-4" />
                <span>In / Lưu PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VnEduParentConnectPortal;
