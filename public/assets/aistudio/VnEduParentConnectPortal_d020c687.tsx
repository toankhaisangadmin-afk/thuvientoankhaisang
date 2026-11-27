"use client";

import React, { useEffect, useMemo, useState } from "react";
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
import {
  buildTuitionVietQrImageUrl,
  classifyChildGrowthWho,
  exportVnEduParentDatabaseJson,
  linkNewChildByStudentCode,
  loadVnEduParentLocalDatabase,
  openPrintableTuitionReceiptWindow,
  pushDedupedInboxMessage,
  resetVnEduParentLocalDatabaseToSeed,
  saveVnEduParentLocalDatabase,
  syncParentDataWithAzotaLocalDb,
} from "./vnedu-parent-engine";

export type VnEduScreenTab =
  | "multi_child_switcher" // Screenshot #1: Chuyển đổi đa hồ sơ con
  | "home_dashboard"       // Screenshot #4: Trang chủ Tiện ích nổi bật & Tiện ích yêu thích
  | "gradebook"            // Screenshot #2: Kết quả học tập / Sổ liên lạc điện tử & Nhìn lại học kỳ
  | "messages_inbox"       // Screenshot #3: Tin nhắn đến (Tất cả / SMS / OTT / AI Cảnh báo)
  | "attendance_timetable" // Screenshot #6: Điểm danh, Thời khóa biểu 7 ngày & Đơn xin nghỉ phép
  | "tuition_payment"      // Thanh toán học phí VietQR Napas 247 & Xuất biên lai PDF
  | "preschool_suite";     // Screenshot #5, #7, #8: Phiếu bé ngoan, Thực đơn, Theo dõi BMI WHO, Dặn thuốc, Đón trả trẻ

export interface VnEduParentConnectPortalProps {
  currentUser?: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null;
  onOpenPracticeExamForChild?: (params: {
    child: LinkedChildProfile;
    examId?: string;
    weakSkill?: string;
  }) => void;
}

export const VnEduParentConnectPortal: React.FC<VnEduParentConnectPortalProps> = ({
  currentUser,
  onOpenPracticeExamForChild,
}) => {
  const [db, setDb] = useState<VnEduParentLocalDatabase>(() => loadVnEduParentLocalDatabase());
  const [activeTab, setActiveTab] = useState<VnEduScreenTab>("home_dashboard");
  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => db.children[0]?.id || "stu-12a-01"
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // State cho Liên kết thêm hồ sơ con mới (Khắc phục lỗi "Chưa liên kết với học sinh nào")
  const [linkStudentCode, setLinkStudentCode] = useState<string>("HS12A02");
  const [linkClassCode, setLinkClassCode] = useState<string>("ryo9xp");
  const [linkStudentName, setLinkStudentName] = useState<string>("Trần Ngọc Bảo Trâm");

  // State cho Sổ liên lạc điện tử (Screenshot #2)
  const [selectedSemester, setSelectedSemester] = useState<"HK1" | "HK2" | "CA_NAM">("HK1");
  const [showSemesterRetrospectiveModal, setShowSemesterRetrospectiveModal] =
    useState<boolean>(false);

  // State cho Tin nhắn đến (Screenshot #3: Tất cả / SMS / OTT)
  const [messageFilterChannel, setMessageFilterChannel] = useState<"ALL" | MessageChannelType>(
    "ALL"
  );
  const [chatMessageInput, setChatMessageInput] = useState<string>("");

  // State cho Đơn xin nghỉ phép trực tuyến
  const [leaveFromDate, setLeaveFromDate] = useState<string>("2026-11-26");
  const [leaveToDate, setLeaveToDate] = useState<string>("2026-11-26");
  const [leaveSession, setLeaveSession] = useState<"CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU">(
    "CA_NGAY"
  );
  const [leaveReasonCategory, setLeaveReasonCategory] = useState<
    LeaveRequestTicket["reasonCategory"]
  >("Ốm / Sốt / Khám bệnh");
  const [leaveReasonDetail, setLeaveReasonDetail] = useState<string>("");

  // State cho Phân hệ Mầm non & Bán trú (Screenshots #5, #7, #8)
  const [preschoolSubTab, setPreschoolSubTab] = useState<
    "good_child" | "nutrition_menu" | "physical_growth" | "medicine_pickup"
  >("good_child");
  const [newWeightKg, setNewWeightKg] = useState<number>(19.6);
  const [newHeightCm, setNewHeightCm] = useState<number>(110.5);
  const [newMeasureMonth, setNewMeasureMonth] = useState<string>("12/2026");

  // Đơn dặn thuốc & Đón trả trẻ
  const [medSymptoms, setMedSymptoms] = useState<string>("");
  const [medList, setMedList] = useState<string>("");
  const [medTime, setMedTime] = useState<string>("11:30 (Sau bữa trưa)");
  const [pickupType, setPickupType] =
    useState<PickupDropoffRegistration["pickupType"]>("Đăng ký đón muộn");
  const [pickupTime, setPickupTime] = useState<string>("17:30");
  const [pickupGuardianName, setPickupGuardianName] = useState<string>("");
  const [pickupGuardianPhone, setPickupGuardianPhone] = useState<string>("");

  // Modal Trợ lý AI nổi (Floating Chatbot Robot trong Screenshot #4)
  const [showFloatingAiBot, setShowFloatingAiBot] = useState<boolean>(false);

  // Lưu thay đổi xuống LocalStorage
  useEffect(() => {
    saveVnEduParentLocalDatabase(db);
  }, [db]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((c) => (c === msg ? null : c));
    }, 4200);
  };

  const activeChild = useMemo(
    () => db.children.find((c) => c.id === selectedChildId) || db.children[0],
    [db.children, selectedChildId]
  );

  const isPreschoolTheme = activeChild?.stage === "preschool";

  const childGrades = useMemo(
    () =>
      db.subjectGrades.filter(
        (g) =>
          g.childId === activeChild?.id &&
          (selectedSemester === "CA_NAM" || g.semester === selectedSemester)
      ),
    [db.subjectGrades, activeChild, selectedSemester]
  );

  const childMessages = useMemo(
    () =>
      db.inboxMessages.filter(
        (m) =>
          m.childId === activeChild?.id &&
          (messageFilterChannel === "ALL" || m.channel === messageFilterChannel)
      ),
    [db.inboxMessages, activeChild, messageFilterChannel]
  );

  const childTimetable = useMemo(
    () =>
      db.attendanceAndTimetables.find((a) => a.childId === activeChild?.id) ||
      db.attendanceAndTimetables[0],
    [db.attendanceAndTimetables, activeChild]
  );

  const childInvoices = useMemo(
    () => db.tuitionInvoices.filter((inv) => inv.childId === activeChild?.id),
    [db.tuitionInvoices, activeChild]
  );

  const childAwards = useMemo(
    () =>
      db.goodChildAwards.filter((a) => a.childId === activeChild?.id).length > 0
        ? db.goodChildAwards.filter((a) => a.childId === activeChild?.id)
        : db.goodChildAwards,
    [db.goodChildAwards, activeChild]
  );

  const childMenus = useMemo(
    () =>
      db.nutritionMenus.filter((m) => m.childId === activeChild?.id).length > 0
        ? db.nutritionMenus.filter((m) => m.childId === activeChild?.id)
        : db.nutritionMenus,
    [db.nutritionMenus, activeChild]
  );

  const childGrowthRecords = useMemo(
    () =>
      db.physicalGrowthRecords.filter((r) => r.childId === activeChild?.id).length > 0
        ? db.physicalGrowthRecords.filter((r) => r.childId === activeChild?.id)
        : db.physicalGrowthRecords,
    [db.physicalGrowthRecords, activeChild]
  );

  // Đồng bộ điểm mới nhất từ Azota LMS LocalStorage
  const handleManualSyncWithAzota = () => {
    const synced = syncParentDataWithAzotaLocalDb(db);
    setDb(synced);
    showToast("Đã đồng bộ tức thời bảng điểm & bài nộp mới nhất từ Azota LMS!");
  };

  // Liên kết thêm con mới bằng Mã học sinh + Mã lớp
  const handleLinkChildProfile = () => {
    const res = linkNewChildByStudentCode({
      db,
      studentCodeInput: linkStudentCode,
      classCodeInput: linkClassCode,
      fallbackFullName: linkStudentName,
    });
    setDb(res.updatedDb);
    if (res.linkedChild) {
      setSelectedChildId(res.linkedChild.id);
    }
    showToast(res.message);
  };

  // Gửi đơn xin nghỉ phép trực tuyến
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
      approvalStatus: "approved",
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
        title: "Xác nhận Đơn xin nghỉ phép trực tuyến",
        content: `GVCN đã tiếp nhận và duyệt đơn xin nghỉ phép của em ${activeChild.fullName} (${activeChild.className}) ngày ${leaveFromDate} (${leaveSession}). Lý do: ${leaveReasonCategory} - ${leaveReasonDetail.trim()}.`,
        createdAt: new Date().toISOString(),
        dateLabel: "Hôm nay, Ngày 25/11/2026",
        timeLabel: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        isRead: false,
      }
    );

    setDb(nextWithMsg);
    setLeaveReasonDetail("");
    showToast(`Đã gửi đơn xin nghỉ phép cho ${activeChild.fullName} tới ${activeChild.homeroomTeacherName}!`);
  };

  // Xác nhận thanh toán học phí VietQR
  const handleConfirmPayInvoice = (invoice: TuitionInvoice) => {
    const txRef = `VIETQR${Date.now().toString().slice(-8)}`;
    const updatedInvoices = db.tuitionInvoices.map((inv) =>
      inv.id === invoice.id
        ? {
            ...inv,
            status: "paid" as const,
            paidAt: new Date().toISOString(),
            paymentMethod: "VietQR Napas 247" as const,
            transactionRef: txRef,
          }
        : inv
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
    showToast(`Thanh toán thành công hóa đơn ${invoice.id} (${invoice.totalAmountVnd.toLocaleString("vi-VN")}đ)!`);
  };

  // Thêm chỉ số đo chiều cao / cân nặng mới (Screenshot #8)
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
    showToast(`Đã lưu chỉ số tháng ${newMeasureMonth}: ${newWeightKg}kg / ${newHeightCm}cm (${result.classification})!`);
  };

  // Gửi đơn dặn thuốc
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
      nurseConfirmed: true,
      confirmedBy: `${activeChild.homeroomTeacherName} (Đã tiếp nhận)`,
    };
    setDb((prev) => ({
      ...prev,
      medicineTickets: [ticket, ...prev.medicineTickets],
    }));
    setMedSymptoms("");
    setMedList("");
    showToast(`Đã gửi đơn dặn thuốc cho ${activeChild.homeroomTeacherName}!`);
  };

  // Đăng ký đón trả trẻ
  const handleSubmitPickupRegistration = () => {
    if (!activeChild) return;
    const reg: PickupDropoffRegistration = {
      id: `pick-${Date.now()}`,
      childId: activeChild.id,
      date: new Date().toISOString().slice(0, 10),
      pickupType,
      expectedTime: pickupTime,
      guardianName: pickupGuardianName.trim() || db.parentAccount.fullName,
      guardianRelation: pickupType === "Nhờ người thân đón hộ" ? "Người thân được ủy quyền" : "Bố/Mẹ",
      guardianPhone: pickupGuardianPhone.trim() || db.parentAccount.phone,
      guardianIdCard: "048088001122",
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

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col font-sans relative">
      {/* Toast Thông báo nổi */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3">
          <span className="text-xl">🔔</span>
          <p className="text-xs sm:text-sm font-semibold leading-snug">{toastMsg}</p>
        </div>
      )}

      {/* Nút Trợ lý ảo AI nổi ở mép phải (Floating Chatbot Robot chuẩn Screenshot #4) */}
      <button
        type="button"
        onClick={() => setShowFloatingAiBot((p) => !p)}
        title="Trợ lý AI Phụ huynh vnEdu Connect"
        className="fixed right-4 bottom-24 z-40 w-13 h-13 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-xl border-2 border-white flex flex-col items-center justify-center cursor-pointer transition hover:scale-105"
      >
        <span className="text-xl leading-none">🤖</span>
        <span className="text-[9px] font-extrabold mt-0.5">AI Tư vấn</span>
      </button>

      {/* Hộp thoại Trợ lý AI Phụ huynh */}
      {showFloatingAiBot && activeChild && (
        <div className="fixed right-4 bottom-40 z-40 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-blue-200 overflow-hidden">
          <div className="bg-blue-600 text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-lg">🤖</span>
              <div>
                <div className="text-xs font-extrabold">Trợ lý AI Phụ huynh 24/7</div>
                <div className="text-[10px] text-blue-100">
                  Đang phân tích hồ sơ: {activeChild.fullName} ({activeChild.className})
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowFloatingAiBot(false)}
              className="text-white/80 hover:text-white text-sm font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
          <div className="p-4 space-y-3 text-xs text-slate-700 max-h-80 overflow-y-auto">
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-100 space-y-1">
              <div className="font-bold text-blue-900">📊 Tóm tắt tình hình học tập hôm nay:</div>
              <p>
                • Chuyên cần: <b>{activeChild.attendanceRatePct}%</b> (Đã vào lớp đúng giờ).
              </p>
              <p>
                • Điểm trung bình hiện tại: <b>{activeChild.overallGpa10}/10</b> ({activeChild.conductTitle}).
              </p>
              <p>
                • Gợi ý: Con đang có lỗ hổng nhỏ ở chuyên đề{" "}
                <b>Cực trị hàm hợp & Xác suất có điều kiện</b>. Bố/Mẹ có muốn giao ngay phiếu ôn 5 câu cho con không?
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowFloatingAiBot(false);
                  onOpenPracticeExamForChild?.({
                    child: activeChild,
                    examId: "azt-doc-10279",
                    weakSkill: "Cực trị hàm hợp",
                  });
                  showToast(`Đã gửi phiếu bài tập bổ trợ Toán cho ${activeChild.fullName}!`);
                }}
                className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
              >
                🎯 Giao con ôn tập ngay
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowFloatingAiBot(false);
                  setActiveTab("gradebook");
                }}
                className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer"
              >
                Xem điểm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TOP HEADER BAR (Tự động đổi màu Xanh K-12 hoặc Vàng Cam Hươu Cao Cổ Mầm non)
         ========================================================================= */}
      <header
        className={`${
          isPreschoolTheme
            ? "bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-900"
            : "bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-700 text-white"
        } px-4 pt-4 pb-6 shadow-md transition-colors duration-300`}
      >
        <div className="max-w-6xl mx-auto space-y-4">
          {/* Hàng trên: Lời chào Phụ huynh + Nút Đồng bộ Azota + Chuông thông báo */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-lg shadow-sm ${
                  isPreschoolTheme
                    ? "bg-white text-amber-600"
                    : "bg-white/15 text-white border border-white/25"
                }`}
              >
                {isPreschoolTheme ? "🦒" : "vnE"}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-bold opacity-90">
                    Xin chào, {currentUser?.displayName || db.parentAccount.fullName} (
                    {db.parentAccount.phone})
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold ${
                      isPreschoolTheme
                        ? "bg-amber-900/15 text-amber-950"
                        : "bg-emerald-400/20 text-emerald-200 border border-emerald-300/30"
                    }`}
                  >
                    ✓ Đã xác thực miễn phí (Zero-OTP Fee)
                  </span>
                </div>
                <h1 className="text-base sm:text-xl font-black tracking-tight">
                  vnEdu Connect 5.0★ — Sổ Liên Lạc Điện Tử & Kết Nối Nhà Trường
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleManualSyncWithAzota}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  isPreschoolTheme
                    ? "bg-white/90 hover:bg-white text-slate-900 shadow-xs"
                    : "bg-white/15 hover:bg-white/25 text-white border border-white/20"
                }`}
              >
                <span>🔄</span>
                <span>Đồng bộ điểm Azota</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("messages_inbox")}
                className={`relative p-2.5 rounded-xl cursor-pointer ${
                  isPreschoolTheme
                    ? "bg-white/90 text-slate-900"
                    : "bg-white/15 text-white border border-white/20"
                }`}
              >
                <span>🔔</span>
                {activeChild && activeChild.unreadMessagesCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center">
                    {activeChild.unreadMessagesCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Thẻ Hồ sơ Con đang chọn nổi giữa Header (Floating Child Switcher Card - Screenshot #4) */}
          {activeChild && (
            <div className="bg-white text-slate-900 rounded-2xl p-4 shadow-lg border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl font-black text-white shadow-xs ${
                    activeChild.cardTheme === "teal"
                      ? "bg-teal-500"
                      : activeChild.cardTheme === "purple"
                      ? "bg-purple-600"
                      : activeChild.cardTheme === "amber"
                      ? "bg-amber-500"
                      : "bg-blue-600"
                  }`}
                >
                  {activeChild.stage === "preschool" ? "🧒" : "🎓"}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-black text-slate-900">
                      {activeChild.fullName}
                    </h2>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-mono font-bold border border-blue-200">
                      Mã HS: {activeChild.studentCode}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold">
                      {activeChild.conductTitle}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <b>{activeChild.className}</b> ({activeChild.schoolYear}) •{" "}
                    {activeChild.schoolName} • GVCN: <b>{activeChild.homeroomTeacherName}</b>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right hidden md:block pr-2 border-r border-slate-200">
                  <div className="text-[11px] text-slate-500">Điểm TB / Chuyên cần</div>
                  <div className="text-sm font-black text-blue-700">
                    {activeChild.overallGpa10.toFixed(2)}đ • {activeChild.attendanceRatePct}%
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab("multi_child_switcher")}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <span>👨‍👩‍👧‍👦 Chọn con ({db.children.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Thanh Điều Hướng 7 Màn Hình Chính */}
          <nav className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { id: "home_dashboard" as VnEduScreenTab, icon: "🏠", label: "Trang chủ Tiện ích" },
              {
                id: "multi_child_switcher" as VnEduScreenTab,
                icon: "👨‍👩‍👧‍👦",
                label: `Chọn con (${db.children.length})`,
              },
              {
                id: "gradebook" as VnEduScreenTab,
                icon: "📊",
                label: "Kết quả học tập",
              },
              {
                id: "messages_inbox" as VnEduScreenTab,
                icon: "💬",
                label: `Tin nhắn đến (${childMessages.length})`,
              },
              {
                id: "attendance_timetable" as VnEduScreenTab,
                icon: "📅",
                label: "Điểm danh & Nghỉ phép",
              },
              {
                id: "tuition_payment" as VnEduScreenTab,
                icon: "💳",
                label: "Thanh toán Học phí",
              },
              {
                id: "preschool_suite" as VnEduScreenTab,
                icon: "🦒",
                label: "Mầm non & Bán trú (BMI/Thực đơn)",
              },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? "bg-slate-900 text-white shadow-sm"
                      : isPreschoolTheme
                      ? "bg-white/75 text-slate-900 hover:bg-white"
                      : "bg-white/15 text-white hover:bg-white/25"
                  }`}
                >
                  <span>{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* =========================================================================
          MAIN WORKSPACE CONTENT (8 MÀN HÌNH CHUẨN VNEDU CONNECT)
         ========================================================================= */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* -----------------------------------------------------------------------
            MÀN HÌNH 1: CHUYỂN ĐỔI ĐA HỒ SƠ CON (`multi_child_switcher` - Screenshot #1)
           ----------------------------------------------------------------------- */}
        {activeTab === "multi_child_switcher" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Cột trái (7/12): Danh sách thẻ màu từng con giống hệt Screenshot #1 */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Bạn muốn xem thông tin của con:
                </h2>
                <p className="text-xs text-slate-500">
                  Xem thông tin của từng con chỉ bằng một thao tác chuyển đổi (Tự động đổi giao diện theo cấp học THPT / THCS / Tiểu học / Mầm non).
                </p>
              </div>

              <div className="space-y-3">
                {db.children.map((child) => {
                  const isSelected = child.id === activeChild?.id;
                  const bgMap: Record<LinkedChildProfile["cardTheme"], string> = {
                    teal: "from-teal-500 to-emerald-600",
                    purple: "from-purple-600 to-indigo-600",
                    amber: "from-amber-500 to-orange-500",
                    blue: "from-blue-600 to-indigo-700",
                  };
                  return (
                    <div
                      key={child.id}
                      onClick={() => {
                        setSelectedChildId(child.id);
                        setActiveTab("home_dashboard");
                        showToast(`Đã chuyển sang hồ sơ của ${child.fullName} (${child.className})!`);
                      }}
                      className={`p-4 rounded-2xl bg-gradient-to-r ${
                        bgMap[child.cardTheme]
                      } text-white shadow-md cursor-pointer transition transform hover:-translate-y-0.5 flex items-center justify-between gap-4 ${
                        isSelected ? "ring-4 ring-slate-900/30" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-2xl font-black">
                          {child.stage === "preschool" ? "🦒" : "🎓"}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-black">{child.fullName}</h3>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/20 font-mono font-bold">
                              {child.studentCode}
                            </span>
                          </div>
                          <p className="text-xs text-white/90 font-medium mt-0.5">
                            {child.className} - {child.schoolName}
                          </p>
                          <div className="text-[11px] text-white/80 mt-1 flex items-center gap-3">
                            <span>⭐ ĐTB: <b>{child.overallGpa10}</b></span>
                            <span>📅 Chuyên cần: <b>{child.attendanceRatePct}%</b></span>
                            <span>🏅 {child.conductTitle}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="inline-block px-3 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-xs">
                          {isSelected ? "✓ Đang xem" : "Chọn xem →"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cột phải (5/12): Liên kết thêm con mới 1 chạm (Khắc phục lỗi "Chưa liên kết học sinh" của vnEdu) */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                  Nâng cấp 5.0★ — Khắc phục lỗi mất liên kết học sinh
                </span>
                <h3 className="text-base font-extrabold text-slate-900 mt-1">
                  🔗 Liên Kết Thêm Hồ Sơ Con Từ Lớp Học Azota LMS
                </h3>
                <p className="text-xs text-slate-500">
                  Nhập Mã Học Sinh (VD: <code>HS12A02</code>, <code>HS12A04</code>) và Mã Lớp (<code>ryo9xp</code>) để đồng bộ trực tiếp với danh sách Lớp 12A của Giáo viên.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mã Học Sinh (Cấp bởi GVCN hoặc Azota LMS)
                  </label>
                  <input
                    type="text"
                    value={linkStudentCode}
                    onChange={(e) => setLinkStudentCode(e.target.value)}
                    placeholder="VD: HS12A02, HS12A03, HS12A04..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mã Lớp Học (`hashId`)
                  </label>
                  <input
                    type="text"
                    value={linkClassCode}
                    onChange={(e) => setLinkClassCode(e.target.value)}
                    placeholder="VD: ryo9xp (Lớp 12A)"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Họ và tên học sinh (Tự động nhận diện nếu có trong Azota DB)
                  </label>
                  <input
                    type="text"
                    value={linkStudentName}
                    onChange={(e) => setLinkStudentName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleLinkChildProfile}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs cursor-pointer"
                >
                  ⚡ Liên Kết Hồ Sơ Con Ngay (Miễn Phí OTP)
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                <div className="font-bold text-slate-800">💾 Quản lý Dữ liệu Local của Phụ huynh</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => exportVnEduParentDatabaseJson(db)}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                  >
                    ⬇ Tải JSON Local
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const reset = resetVnEduParentLocalDatabaseToSeed();
                      setDb(reset);
                      showToast("Đã khôi phục dữ liệu mẫu 4 hồ sơ con chuẩn vnEdu Connect!");
                    }}
                    className="py-1.5 px-3 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold cursor-pointer"
                  >
                    Khôi phục Seed
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 2: TRANG CHỦ TIỆN ÍCH NỔI BẬT & YÊU THÍCH (`home_dashboard` - Screenshot #4)
           ----------------------------------------------------------------------- */}
        {activeTab === "home_dashboard" && activeChild && (
          <div className="space-y-6">
            {/* Cụm 1: Tiện ích nổi bật (5 icon có badge HOT đỏ chuẩn Screenshot #4) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">
                  🔥 Tiện ích nổi bật
                </h3>
                <span className="text-xs text-slate-500">
                  Hồ sơ đang xem: <b>{activeChild.fullName} ({activeChild.className})</b>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
                {[
                  {
                    title: "Đơn nghỉ phép",
                    desc: "Xin nghỉ trực tuyến",
                    icon: "📝",
                    color: "bg-blue-50 text-blue-600 border-blue-200",
                    hot: true,
                    onClick: () => setActiveTab("attendance_timetable"),
                  },
                  {
                    title: "Tin nhắn đến",
                    desc: `${activeChild.unreadMessagesCount} tin mới`,
                    icon: "💬",
                    color: "bg-emerald-50 text-emerald-600 border-emerald-200",
                    hot: true,
                    onClick: () => setActiveTab("messages_inbox"),
                  },
                  {
                    title:
                      activeChild.stage === "preschool" ? "Đón trả trẻ" : "Kết quả học tập",
                    desc:
                      activeChild.stage === "preschool"
                        ? "Đăng ký người đón"
                        : `ĐTB: ${activeChild.overallGpa10}đ`,
                    icon: activeChild.stage === "preschool" ? "🚗" : "📊",
                    color: "bg-purple-50 text-purple-600 border-purple-200",
                    hot: true,
                    onClick: () =>
                      activeChild.stage === "preschool"
                        ? (setPreschoolSubTab("medicine_pickup"), setActiveTab("preschool_suite"))
                        : setActiveTab("gradebook"),
                  },
                  {
                    title:
                      activeChild.stage === "preschool" ? "Phiếu bé ngoan" : "Thời khóa biểu",
                    desc:
                      activeChild.stage === "preschool"
                        ? "Hoa bé ngoan tuần"
                        : "Điểm danh 7 ngày",
                    icon: activeChild.stage === "preschool" ? "🏵️" : "📅",
                    color: "bg-amber-50 text-amber-600 border-amber-200",
                    hot: true,
                    onClick: () =>
                      activeChild.stage === "preschool"
                        ? (setPreschoolSubTab("good_child"), setActiveTab("preschool_suite"))
                        : setActiveTab("attendance_timetable"),
                  },
                  {
                    title: "Thanh toán",
                    desc:
                      activeChild.unpaidTuitionVnd > 0
                        ? `${(activeChild.unpaidTuitionVnd / 1000).toLocaleString("vi-VN")}k chưa đóng`
                        : "Đã hoàn tất",
                    icon: "💳",
                    color: "bg-rose-50 text-rose-600 border-rose-200",
                    hot: true,
                    onClick: () => setActiveTab("tuition_payment"),
                  },
                ].map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={item.onClick}
                    className="relative p-4 rounded-2xl border border-slate-200 hover:border-blue-500 bg-white shadow-2xs flex flex-col items-center text-center group cursor-pointer transition hover:-translate-y-0.5"
                  >
                    {item.hot && (
                      <span className="absolute top-2 right-2 text-[9px] px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-black">
                        HOT
                      </span>
                    )}
                    <div
                      className={`w-12 h-12 rounded-2xl border ${item.color} flex items-center justify-center text-2xl mb-2.5 group-hover:scale-105 transition`}
                    >
                      {item.icon}
                    </div>
                    <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Cụm 2: Tiện ích yêu thích & Chăm sóc toàn diện (Screenshot #4 Section 2) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">
                  ⭐ Tiện ích yêu thích & Chăm sóc học tập - dinh dưỡng
                </h3>
                <span className="text-xs font-bold text-blue-600">Tùy chỉnh</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {[
                  {
                    title: "Sổ điểm & Lời phê",
                    sub: "Chi tiết từng môn",
                    icon: "📖",
                    onClick: () => setActiveTab("gradebook"),
                  },
                  {
                    title: "Theo dõi phát triển",
                    sub: "Chiều cao & BMI WHO",
                    icon: "📏",
                    onClick: () => {
                      setPreschoolSubTab("physical_growth");
                      setActiveTab("preschool_suite");
                    },
                  },
                  {
                    title: "Thực đơn hàng ngày",
                    sub: "Sáng • Trưa • Phụ chiều",
                    icon: "🍲",
                    onClick: () => {
                      setPreschoolSubTab("nutrition_menu");
                      setActiveTab("preschool_suite");
                    },
                  },
                  {
                    title: "Đơn dặn thuốc Y tế",
                    sub: "Gửi cô giáo & Y tế trường",
                    icon: "💊",
                    onClick: () => {
                      setPreschoolSubTab("medicine_pickup");
                      setActiveTab("preschool_suite");
                    },
                  },
                ].map((fav, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={fav.onClick}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-left flex items-center gap-3 cursor-pointer"
                  >
                    <span className="text-2xl">{fav.icon}</span>
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">{fav.title}</div>
                      <div className="text-[11px] text-slate-500">{fav.sub}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Cụm 3: Bản tin nhanh trong ngày của con (Điểm số mới nhất + Tin nhắn mới nhất) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-slate-900 text-sm">
                    📖 Điểm số & Đánh giá môn học mới nhất
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveTab("gradebook")}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Xem toàn bộ →
                  </button>
                </div>
                <div className="space-y-2.5">
                  {childGrades.slice(0, 3).map((g) => (
                    <div
                      key={g.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                          {g.subjectName}
                        </div>
                        <div className="text-[11px] text-emerald-700 font-bold">
                          {"★".repeat(g.starRating)} {g.ratingLabel}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">{g.teacherComment}</p>
                      </div>
                      <div className="w-11 h-11 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                        {g.averageScore}đ
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-slate-900 text-sm">
                    🔔 Thông báo OTT / SMS mới nhất từ Trường
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveTab("messages_inbox")}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Tất cả tin nhắn →
                  </button>
                </div>
                <div className="space-y-2.5">
                  {childMessages.slice(0, 3).map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-extrabold text-blue-800">{m.senderName}</span>
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                          {m.channel} • {m.timeLabel}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900">{m.title}</div>
                      <p className="text-xs text-slate-600 line-clamp-2">{m.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 3: KẾT QUẢ HỌC TẬP / SỔ LIÊN LẠC ĐIỆN TỬ (`gradebook` - Screenshot #2)
           ----------------------------------------------------------------------- */}
        {activeTab === "gradebook" && activeChild && (
          <div className="space-y-5">
            {/* Bộ lọc Năm học, Học kỳ & Nút "Nhìn lại học kỳ 1" chuẩn Screenshot #2 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs font-extrabold text-blue-900">
                  {activeChild.className} ({activeChild.schoolYear})
                </div>
                <select
                  value={selectedSemester}
                  onChange={(e) =>
                    setSelectedSemester(e.target.value as "HK1" | "HK2" | "CA_NAM")
                  }
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  <option value="HK1">Học kỳ 1</option>
                  <option value="HK2">Học kỳ 2</option>
                  <option value="CA_NAM">Cả năm</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSemesterRetrospectiveModal((p) => !p)}
                  className="px-4 py-2 rounded-xl border-2 border-blue-600 text-blue-700 hover:bg-blue-50 text-xs font-extrabold cursor-pointer"
                >
                  ✨ Nhìn lại học kỳ 1
                </button>
              </div>
            </div>

            {/* Hộp Infographic "Nhìn lại học kỳ 1" khi bấm nút */}
            {showSemesterRetrospectiveModal && (
              <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black">
                      BÁO CÁO TỔNG KẾT HỌC KỲ 1 — VNEDU CONNECT
                    </span>
                    <h3 className="text-xl font-black mt-1">
                      Hành trình tỏa sáng của {activeChild.fullName} ({activeChild.className})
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
                    <div className="text-2xl font-black text-amber-300">
                      {activeChild.overallGpa10.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white/10">
                    <div className="text-xs text-blue-200">Tỷ lệ Chuyên cần</div>
                    <div className="text-2xl font-black text-emerald-300">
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
                      Toán học & Tiếng Anh
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tiêu đề mục chuẩn Screenshot #2 */}
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-blue-900">
              <span>📖</span>
              <span>CÁC MÔN HỌC VÀ HOẠT ĐỘNG GIÁO DỤC</span>
            </div>

            {/* Danh sách Thẻ điểm môn học (Thanh header xanh lá + Sao đánh giá + Vòng tròn điểm 8đ/9.35đ + Nhận xét GV) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {childGrades.map((g) => (
                <div
                  key={g.id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs flex flex-col justify-between"
                >
                  <div>
                    {/* Thanh tiêu đề môn màu xanh lá chuẩn Screenshot #2 */}
                    <div className="bg-emerald-600 text-white px-4 py-2.5 flex items-center justify-between">
                      <span className="font-extrabold text-sm">{g.subjectName}</span>
                      <span className="text-xs bg-white/20 px-2.5 py-0.5 rounded-full font-bold">
                        GV: {g.teacherName}
                      </span>
                    </div>

                    <div className="p-4 flex items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
                          <span className="text-amber-500">{"★".repeat(g.starRating)}</span>
                          <span>{g.ratingLabel}</span>
                        </div>

                        <div className="text-xs text-slate-600 space-y-0.5 pt-1">
                          <div>
                            • Điểm thường xuyên / Azota:{" "}
                            <b>{g.regularScores.map((s) => `${s}đ`).join(" ; ")}</b>
                          </div>
                          <div>
                            • Giữa kỳ: <b>{g.midtermScore ?? "—"}đ</b> &nbsp;|&nbsp; Cuối kỳ:{" "}
                            <b>{g.finalScore ?? "—"}đ</b>
                          </div>
                        </div>
                      </div>

                      {/* Vòng tròn điểm số nổi bật bên phải chuẩn Screenshot #2 */}
                      <div className="w-16 h-16 rounded-full border-4 border-emerald-500 bg-emerald-50 text-emerald-800 flex flex-col items-center justify-center shrink-0 shadow-xs">
                        <span className="text-lg font-black leading-none">
                          {g.averageScore}đ
                        </span>
                        <span className="text-[10px] font-bold">ĐTBm</span>
                      </div>
                    </div>
                  </div>

                  {/* Nhận xét của giáo viên & Cầu nối mở bài ôn tập lỗ hổng kiến thức */}
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 space-y-2">
                    <div className="text-xs text-slate-700">
                      <b className="text-slate-900">Nhận xét của GV:</b> &ldquo;{g.teacherComment}&rdquo;
                    </div>

                    {g.weakMicroSkills && g.weakMicroSkills.length > 0 && (
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70">
                        <div className="text-[11px] text-rose-700 font-semibold">
                          🎯 Cần ôn thêm: <b>{g.weakMicroSkills.join(", ")}</b>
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
                              `Đã mở Phiếu bài tập bổ trợ "${g.weakMicroSkills?.[0]}" cho ${activeChild.fullName}!`
                            );
                          }}
                          className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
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

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 4: TIN NHẮN ĐẾN NHÀ TRƯỜNG & GIÁO VIÊN (`messages_inbox` - Screenshot #3)
           ----------------------------------------------------------------------- */}
        {activeTab === "messages_inbox" && activeChild && (
          <div className="max-w-4xl mx-auto space-y-5">
            {/* Thanh Tab lọc Tất cả / SMS / OTT / AI Cảnh báo chuẩn Screenshot #3 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {[
                  { id: "ALL", label: "Tất cả" },
                  { id: "OTT", label: "OTT (App Push)" },
                  { id: "SMS", label: "SMS Nhà mạng" },
                  { id: "AI_ALERT", label: "🤖 Gia sư AI báo cáo" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setMessageFilterChannel(tab.id as "ALL" | MessageChannelType)
                    }
                    className={`px-4 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer ${
                      messageFilterChannel === tab.id
                        ? "bg-blue-600 text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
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
                      m.childId === activeChild.id ? { ...m, isRead: true } : m
                    ),
                    children: prev.children.map((c) =>
                      c.id === activeChild.id ? { ...c, unreadMessagesCount: 0 } : c
                    ),
                  }));
                  showToast("Đã đánh dấu đọc tất cả tin nhắn!");
                }}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                ✓ Đánh dấu đã đọc tất cả
              </button>
            </div>

            {/* Banner Học sinh nhận tin nhắn chuẩn Screenshot #3 */}
            <div className="p-3.5 rounded-2xl bg-blue-600 text-white text-xs sm:text-sm font-bold shadow-xs flex items-center justify-between">
              <span>Tin nhắn gửi đến học sinh: {activeChild.fullName}</span>
              <span className="text-xs bg-white/20 px-2.5 py-0.5 rounded-full">
                Chống trùng lặp Idempotency: BẬT
              </span>
            </div>

            {/* Danh sách tin nhắn */}
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
              {childMessages.map((msg) => (
                <div
                  key={msg.id}
                  onClick={() => {
                    setDb((prev) => ({
                      ...prev,
                      inboxMessages: prev.inboxMessages.map((m) =>
                        m.id === msg.id ? { ...m, isRead: true } : m
                      ),
                    }));
                  }}
                  className={`p-4 hover:bg-slate-50 transition cursor-pointer flex items-start justify-between gap-3 ${
                    !msg.isRead ? "bg-blue-50/40" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-1">
                      {!msg.isRead ? (
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
                      ) : (
                        <span className="w-2.5 h-2.5 rounded-full bg-slate-300 inline-block" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-slate-900 text-xs sm:text-sm">
                          {msg.senderName}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-black ${
                            msg.channel === "OTT"
                              ? "bg-blue-100 text-blue-800"
                              : msg.channel === "SMS"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-purple-100 text-purple-800"
                          }`}
                        >
                          {msg.channel}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {msg.dateLabel} • {msg.timeLabel}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-800">{msg.title}</div>
                      <p className="text-xs text-slate-600 leading-relaxed">{msg.content}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Khung Nhắn tin trao đổi trực tiếp với GVCN */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="text-xs font-extrabold text-slate-800">
                💬 Nhắn tin trực tiếp cho GVCN: {activeChild.homeroomTeacherName} (
                {activeChild.homeroomTeacherPhone})
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={chatMessageInput}
                  onChange={(e) => setChatMessageInput(e.target.value)}
                  placeholder="Nhập nội dung trao đổi với giáo viên chủ nhiệm..."
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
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
                      dateLabel: "Hôm nay, Ngày 25/11/2026",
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
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  Gửi tin nhắn
                </button>
              </div>
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 5: ĐIỂM DANH, THỜI KHÓA BIỂU & ĐƠN XIN NGHỈ PHÉP (`attendance_timetable`)
           ----------------------------------------------------------------------- */}
        {activeTab === "attendance_timetable" && activeChild && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Cột trái (7/12): Điểm danh & Thời khóa biểu / Hoạt động hàng ngày (Screenshot #6) */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    📅 Điểm Danh & Thời Khóa Biểu / Hoạt Động Hàng Ngày
                  </h3>
                  <p className="text-xs text-slate-500">
                    {childTimetable?.dayOfWeekLabel} • Học sinh: <b>{activeChild.fullName}</b>
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                  ✓ Có mặt ({childTimetable?.checkInTime} - {childTimetable?.checkOutTime})
                </span>
              </div>

              {/* Dải lịch 7 ngày trong tuần chuẩn Screenshot #6 */}
              <div className="grid grid-cols-7 gap-1.5 text-center text-xs">
                {[
                  { d: "23", w: "T.2" },
                  { d: "24", w: "T.3" },
                  { d: "25", w: "T.4", active: true },
                  { d: "26", w: "T.5" },
                  { d: "27", w: "T.6" },
                  { d: "28", w: "T.7" },
                  { d: "29", w: "CN" },
                ].map((day, idx) => (
                  <div
                    key={idx}
                    className={`py-2 rounded-xl border font-bold ${
                      day.active
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    <div className="text-[10px] opacity-80">{day.w}</div>
                    <div className="text-sm font-black">{day.d}</div>
                  </div>
                ))}
              </div>

              {/* Danh sách Tiết học / Khung giờ hoạt động */}
              <div className="space-y-3">
                {childTimetable?.periods.map((p) => (
                  <div
                    key={p.periodIndex}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start gap-3"
                  >
                    <div className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-extrabold shrink-0 text-center">
                      <div>Tiết {p.periodIndex}</div>
                      <div className="text-[10px] font-mono opacity-90">{p.timeRange}</div>
                    </div>
                    <div>
                      <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                        {p.subjectName}
                      </div>
                      <p className="text-xs text-slate-700 mt-0.5">{p.lessonTopic}</p>
                      {p.roomOrNote && (
                        <div className="text-[11px] text-slate-500 mt-1">{p.roomOrNote}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Nhận xét của giáo viên cuối ngày */}
              {childTimetable?.teacherDailyNote && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1">
                  <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                    <span>⭐</span>
                    <span>Nhận xét của giáo viên trong ngày:</span>
                  </div>
                  <p className="text-amber-900 leading-relaxed">
                    {childTimetable.teacherDailyNote}
                  </p>
                </div>
              )}
            </div>

            {/* Cột phải (5/12): Tạo Đơn xin nghỉ phép trực tuyến */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5">
                <h3 className="text-base font-extrabold text-slate-900">
                  📝 Gửi Đơn Xin Nghỉ Phép Trực Tuyến
                </h3>
                <p className="text-xs text-slate-500">
                  Đơn xin nghỉ có xác thực từ tài khoản Phụ huynh sẽ được chuyển ngay tới GVCN{" "}
                  <b>{activeChild.homeroomTeacherName}</b>.
                </p>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Từ ngày</label>
                    <input
                      type="date"
                      value={leaveFromDate}
                      onChange={(e) => setLeaveFromDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Đến ngày</label>
                    <input
                      type="date"
                      value={leaveToDate}
                      onChange={(e) => setLeaveToDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Buổi nghỉ</label>
                    <select
                      value={leaveSession}
                      onChange={(e) =>
                        setLeaveSession(
                          e.target.value as "CA_NGAY" | "BUOI_SANG" | "BUOI_CHIEU"
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="CA_NGAY">Nghỉ cả ngày</option>
                      <option value="BUOI_SANG">Chỉ buổi sáng</option>
                      <option value="BUOI_CHIEU">Chỉ buổi chiều</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Nhóm lý do</label>
                    <select
                      value={leaveReasonCategory}
                      onChange={(e) =>
                        setLeaveReasonCategory(
                          e.target.value as LeaveRequestTicket["reasonCategory"]
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="Ốm / Sốt / Khám bệnh">Ốm / Sốt / Khám bệnh</option>
                      <option value="Việc gia đình">Việc gia đình</option>
                      <option value="Tham gia kỳ thi / Sự kiện">Tham gia kỳ thi / Sự kiện</option>
                      <option value="Lý do khác">Lý do khác</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Lý do chi tiết gửi Giáo viên chủ nhiệm
                  </label>
                  <textarea
                    rows={3}
                    value={leaveReasonDetail}
                    onChange={(e) => setLeaveReasonDetail(e.target.value)}
                    placeholder="VD: Cháu bị sốt nhẹ sáng nay, gia đình xin phép cho cháu nghỉ để đi khám và sẽ chép bài đầy đủ..."
                    className="w-full p-3 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSubmitLeaveRequest}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs cursor-pointer"
                >
                  📤 Gửi Đơn Xin Nghỉ Phép Cho GVCN
                </button>
              </div>

              {/* Lịch sử đơn xin nghỉ phép */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <h4 className="text-xs font-extrabold uppercase text-slate-500">
                  Lịch sử đơn xin nghỉ phép ({db.leaveRequests.length})
                </h4>
                {db.leaveRequests.map((lv) => (
                  <div
                    key={lv.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        {lv.childName} ({lv.fromDate})
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                        ✓ Đã duyệt ({lv.approvedByTeacher})
                      </span>
                    </div>
                    <div className="text-slate-600">
                      {lv.reasonCategory}: {lv.reasonDetail}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 6: THANH TOÁN HỌC PHÍ VIETQR & BIÊN LAI ĐIỆN TỬ (`tuition_payment`)
           ----------------------------------------------------------------------- */}
        {activeTab === "tuition_payment" && activeChild && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  💳 Thanh Toán Học Phí & Khoản Thu Trực Tuyến (VietQR Napas 247)
                </h2>
                <p className="text-xs text-slate-500">
                  Quét mã QR ngân hàng tự động điền sẵn Mã học sinh & Nội dung nộp học phí, xuất Biên lai điện tử PDF tức thì.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {childInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <span className="text-xs font-mono font-bold text-slate-500">
                          #{inv.id}
                        </span>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Học phí & Bán trú — {inv.billingMonth}
                        </h3>
                        <p className="text-xs text-slate-500">
                          HS: <b>{inv.childName}</b> ({inv.studentCode} • {inv.className})
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                          inv.status === "paid"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {inv.status === "paid" ? "✓ ĐÃ THANH TOÁN" : "⏳ CHƯA THANH TOÁN"}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      {inv.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between py-1.5 border-b border-dashed border-slate-200"
                        >
                          <span className="text-slate-700">{item.name}</span>
                          <span className="font-bold text-slate-900">
                            {item.amountVnd.toLocaleString("vi-VN")} ₫
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between pt-2 text-sm font-black text-blue-700">
                        <span>TỔNG CỘNG:</span>
                        <span>{inv.totalAmountVnd.toLocaleString("vi-VN")} ₫</span>
                      </div>
                    </div>

                    {inv.status === "unpaid" && (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-center gap-4">
                        <img
                          src={buildTuitionVietQrImageUrl(inv)}
                          alt="VietQR Học phí"
                          className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1.5 object-contain"
                        />
                        <div className="text-xs space-y-1">
                          <div className="font-extrabold text-slate-900">
                            Quét mã VietQR bằng mọi App Ngân hàng
                          </div>
                          <div>
                            • Ngân hàng: <b>{inv.bankName}</b>
                          </div>
                          <div>
                            • Số TK: <b className="font-mono">{inv.bankAccountNo}</b>
                          </div>
                          <div>
                            • Chủ TK: <b>{inv.bankAccountName}</b>
                          </div>
                          <div>
                            • Nội dung tự động:{" "}
                            <code className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 font-bold">
                              HOCPHI {inv.studentCode}
                            </code>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openPrintableTuitionReceiptWindow(inv)}
                      className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                    >
                      🖨️ In / Xuất Biên lai PDF
                    </button>
                    {inv.status === "unpaid" && (
                      <button
                        type="button"
                        onClick={() => handleConfirmPayInvoice(inv)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs cursor-pointer"
                      >
                        ✓ Xác nhận Đã chuyển khoản
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------------
            MÀN HÌNH 7 & 8: PHÂN HỆ MẦM NON & BÁN TRÚ ĐẶC BIỆT (`preschool_suite` - Screenshots #5, #7, #8)
           ----------------------------------------------------------------------- */}
        {activeTab === "preschool_suite" && activeChild && (
          <div className="space-y-5">
            {/* Banner Vàng Cam Hươu Cao Cổ chuẩn Screenshot #4-#8 */}
            <div className="bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 text-slate-950 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-13 h-13 rounded-2xl bg-white flex items-center justify-center text-3xl shadow-xs">
                  🦒
                </div>
                <div>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-950/15 font-black uppercase">
                    Phiên bản đặc biệt Mầm non & Tiểu học Bán trú
                  </span>
                  <h2 className="text-lg sm:text-xl font-black mt-0.5">
                    Sổ Sức Khỏe, Thực Đơn Dinh Dưỡng & Phiếu Bé Ngoan — {activeChild.fullName}
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-white/80 p-1.5 rounded-xl">
                {[
                  { id: "good_child", label: "🏵️ Phiếu bé ngoan" },
                  { id: "nutrition_menu", label: "🍲 Thực đơn 3 bữa" },
                  { id: "physical_growth", label: "📏 Chiều cao & BMI WHO" },
                  { id: "medicine_pickup", label: "💊 Dặn thuốc & Đón trẻ" },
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
                          | "medicine_pickup"
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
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

            {/* SUB-TAB A: PHIẾU BÉ NGOAN TUẦN & THÁNG (Screenshot #5) */}
            {preschoolSubTab === "good_child" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {childAwards.map((aw) => (
                  <div
                    key={aw.id}
                    className="bg-white rounded-2xl border border-amber-200 p-5 shadow-xs space-y-3 text-center"
                  >
                    <div className="text-xs font-extrabold text-amber-800 uppercase">
                      {aw.weekLabel} • {aw.monthLabel}
                    </div>
                    <div className="w-20 h-20 mx-auto rounded-full bg-amber-50 border-2 border-amber-300 flex items-center justify-center text-4xl shadow-inner">
                      {aw.awardType === "gold_rosette" ? "🏵️" : "🏅"}
                    </div>
                    <h4 className="font-black text-slate-900 text-base">{aw.title}</h4>
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100 text-xs text-slate-700 text-left">
                      <b className="text-amber-950">Nhận xét của cô giáo:</b>
                      <p className="mt-1 leading-relaxed">&ldquo;{aw.teacherComment}&rdquo;</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* SUB-TAB B: THỰC ĐƠN DINH DƯỠNG HÀNG NGÀY (Screenshot #7: Bữa sáng Xanh, Bữa trưa Tím, Bữa phụ Cam) */}
            {preschoolSubTab === "nutrition_menu" && (
              <div className="space-y-4">
                {childMenus.map((menu) => (
                  <div
                    key={menu.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-extrabold text-slate-900 text-base">
                        🍲 Thực đơn dinh dưỡng — {menu.dayOfWeekLabel}
                      </h3>
                      <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                        Tổng năng lượng: {menu.totalCaloriesKcal} Kcal
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Bữa sáng - Thẻ Xanh Dương chuẩn Screenshot #7 */}
                      <div className="p-4 rounded-2xl bg-blue-600 text-white space-y-2 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="font-black text-sm">🍜 Bữa sáng</span>
                          <span className="text-xs opacity-80">07:30 - 08:00</span>
                        </div>
                        <ul className="text-xs space-y-1 font-medium">
                          {menu.breakfastItems.map((it, i) => (
                            <li key={i}>• {it}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Bữa trưa - Thẻ Tím chuẩn Screenshot #7 */}
                      <div className="p-4 rounded-2xl bg-purple-600 text-white space-y-2 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="font-black text-sm">🍱 Bữa trưa</span>
                          <span className="text-xs opacity-80">11:00 - 11:45</span>
                        </div>
                        <ul className="text-xs space-y-1 font-medium">
                          {menu.lunchItems.map((it, i) => (
                            <li key={i}>• {it}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Bữa phụ chiều - Thẻ Cam chuẩn Screenshot #7 */}
                      <div className="p-4 rounded-2xl bg-orange-500 text-white space-y-2 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="font-black text-sm">🍊 Bữa phụ chiều</span>
                          <span className="text-xs opacity-80">14:30 - 15:00</span>
                        </div>
                        <ul className="text-xs space-y-1 font-medium">
                          {menu.snackItems.map((it, i) => (
                            <li key={i}>• {it}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
                      <b>🥗 Tư vấn cân bằng dinh dưỡng bữa tối tại nhà:</b> {menu.nutritionistNote}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* SUB-TAB C: THEO DÕI PHÁT TRIỂN THỂ CHẤT CHIỀU CAO / CÂN NẶNG CHUẨN WHO (Screenshot #8) */}
            {preschoolSubTab === "physical_growth" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <h3 className="font-extrabold text-slate-900 text-base">
                    📏 Lịch Sử Đo Chiều Cao & Cân Nặng Hàng Tháng (Chuẩn WHO)
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-amber-50 text-amber-950">
                          <th className="py-2.5 px-3 font-extrabold">Tháng đo</th>
                          <th className="py-2.5 px-3 font-extrabold">Thông tin (Kg / Cm)</th>
                          <th className="py-2.5 px-3 font-extrabold">BMI</th>
                          <th className="py-2.5 px-3 font-extrabold">Phân loại thể chất WHO</th>
                          <th className="py-2.5 px-3 font-extrabold">Ghi chú Y tế</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {childGrowthRecords.map((rec) => (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono font-bold">{rec.measureMonth}</td>
                            <td className="py-2.5 px-3 font-extrabold text-slate-900">
                              {rec.weightKg} kg / {rec.heightCm} cm
                            </td>
                            <td className="py-2.5 px-3 font-mono">{rec.bmi}</td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2.5 py-0.5 rounded-full font-extrabold ${
                                  rec.classification === "Bình thường"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : rec.classification.startsWith("Cao lớn")
                                    ? "bg-blue-100 text-blue-800"
                                    : "bg-rose-100 text-rose-800"
                                }`}
                              >
                                {rec.classification}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">{rec.healthNote}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <h4 className="font-extrabold text-slate-900 text-sm">
                    ➕ Cập nhật chỉ số đo mới của bé
                  </h4>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tháng đo (MM/YYYY)
                    </label>
                    <input
                      type="text"
                      value={newMeasureMonth}
                      onChange={(e) => setNewMeasureMonth(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Cân nặng (kg)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={newWeightKg}
                        onChange={(e) => setNewWeightKg(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Chiều cao (cm)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={newHeightCm}
                        onChange={(e) => setNewHeightCm(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddGrowthRecord}
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer"
                  >
                    📏 Phân Tích WHO & Lưu Sổ Sức Khỏe
                  </button>
                </div>
              </div>
            )}

            {/* SUB-TAB D: ĐƠN DẶN THUỐC & ĐĂNG KÝ ĐÓN TRẢ TRẺ */}
            {preschoolSubTab === "medicine_pickup" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Đơn dặn thuốc */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5">
                  <h3 className="font-extrabold text-slate-900 text-base">
                    💊 Gửi Đơn Dặn Thuốc Cho Cô Giáo & Y Tế Trường
                  </h3>
                  <input
                    type="text"
                    value={medSymptoms}
                    onChange={(e) => setMedSymptoms(e.target.value)}
                    placeholder="Triệu chứng của bé (VD: Ho nhẹ, sổ mũi)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    type="text"
                    value={medList}
                    onChange={(e) => setMedList(e.target.value)}
                    placeholder="Tên thuốc & Liều lượng (VD: Siro Prospan 5ml)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    type="text"
                    value={medTime}
                    onChange={(e) => setMedTime(e.target.value)}
                    placeholder="Khung giờ uống (VD: 11:30 sau ăn trưa)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleSubmitMedicineTicket}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold cursor-pointer"
                  >
                    📤 Gửi Đơn Dặn Thuốc
                  </button>

                  <div className="space-y-2 pt-2">
                    {db.medicineTickets.map((mt) => (
                      <div
                        key={mt.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      >
                        <div className="font-bold text-slate-900">
                          {mt.date}: {mt.medicineList} ({mt.dosageTime})
                        </div>
                        <div className="text-emerald-700 font-semibold mt-0.5">
                          ✓ {mt.confirmedBy}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Đăng ký đón muộn / người thân đón hộ */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5">
                  <h3 className="font-extrabold text-slate-900 text-base">
                    🚗 Đăng Ký Đón Muộn / Ủy Quyền Người Thân Đón Trẻ
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      value={pickupType}
                      onChange={(e) =>
                        setPickupType(
                          e.target.value as PickupDropoffRegistration["pickupType"]
                        )
                      }
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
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
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <input
                    type="text"
                    value={pickupGuardianName}
                    onChange={(e) => setPickupGuardianName(e.target.value)}
                    placeholder="Họ tên người đón (VD: Bà ngoại Lê Thị Kim Tuyến)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    type="text"
                    value={pickupGuardianPhone}
                    onChange={(e) => setPickupGuardianPhone(e.target.value)}
                    placeholder="Số điện thoại người đón..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleSubmitPickupRegistration}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                  >
                    ✓ Xác Nhận Đăng Ký Đón Trẻ An Toàn
                  </button>

                  <div className="space-y-2 pt-2">
                    {db.pickupRegistrations.map((pk) => (
                      <div
                        key={pk.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      >
                        <div className="font-bold text-slate-900">
                          {pk.pickupType} ({pk.expectedTime}) — {pk.guardianName}
                        </div>
                        <div className="text-slate-600">
                          SĐT: {pk.guardianPhone} • Trạng thái: <b>Đã xác thực</b>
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
  );
};

export default VnEduParentConnectPortal;
