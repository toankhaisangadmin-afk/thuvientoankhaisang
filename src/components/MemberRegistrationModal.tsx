import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock3,
  GraduationCap,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import type { User as FirebaseUser } from "firebase/auth";
import type { UserProfileDoc } from "../modules/vinatest/vinatest-types";
import { submitMemberRegistration } from "../services/firestoreEcosystem";
import { registerMemberProfileEdge } from "../adapters/cloudflareEdgeClient";

export interface MemberRegistrationModalProps {
  open: boolean;
  blocking?: boolean;
  firebaseUser: FirebaseUser | null;
  userProfile: UserProfileDoc | null;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onClose?: () => void;
  onSubmitted?: () => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      remove: (id: string) => void;
    };
  }
}

export const MemberRegistrationModal: React.FC<MemberRegistrationModalProps> = ({
  open,
  blocking = false,
  firebaseUser,
  userProfile,
  onGoogleSignIn,
  onSignOut,
  onClose,
  onSubmitted,
}) => {
  const [role, setRole] = useState<"student" | "teacher">(
    userProfile?.registeredRole === "teacher" || userProfile?.personaMode === "teacher"
      ? "teacher"
      : "student",
  );
  const [displayName, setDisplayName] = useState(
    userProfile?.displayName || firebaseUser?.displayName || "",
  );
  const [schoolName, setSchoolName] = useState(userProfile?.schoolName || "");
  const [gradeOrSubject, setGradeOrSubject] = useState(userProfile?.gradeOrSubject || "");
  const [phone, setPhone] = useState("");
  const [nationalOrTeacherCode, setNationalOrTeacherCode] = useState("");
  const [verificationDetail, setVerificationDetail] = useState(
    userProfile?.identityNote || "",
  );
  const [turnstileToken, setTurnstileToken] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const turnstileHostRef = useRef<HTMLDivElement | null>(null);

  const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || "").trim();

  useEffect(() => {
    if (!open) return;
    if (!displayName && (userProfile?.displayName || firebaseUser?.displayName)) {
      setDisplayName(userProfile?.displayName || firebaseUser?.displayName || "");
    }
    if (!schoolName && userProfile?.schoolName) {
      setSchoolName(userProfile.schoolName);
    }
    if (!gradeOrSubject && userProfile?.gradeOrSubject) {
      setGradeOrSubject(userProfile.gradeOrSubject);
    }
  }, [open, firebaseUser, userProfile, displayName, schoolName, gradeOrSubject]);

  useEffect(() => {
    if (!open || !turnstileSiteKey || !turnstileHostRef.current) return;
    let widgetId: string | null = null;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileHostRef.current || !window.turnstile) return;
      turnstileHostRef.current.innerHTML = "";
      widgetId = window.turnstile.render(turnstileHostRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": () => setTurnstileToken(""),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]',
      );
      if (existing) {
        existing.addEventListener("load", mountWidget, { once: true });
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = mountWidget;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [open, turnstileSiteKey]);

  if (!open) return null;

  const emailVerified = Boolean(firebaseUser?.emailVerified);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setDoneMsg(null);

    if (!firebaseUser) {
      setErrorMsg("Vui lòng đăng nhập tài khoản Google Gmail trước khi hoàn tất đăng ký.");
      return;
    }
    if (!firebaseUser.emailVerified) {
      setErrorMsg(
        "Gmail của bạn chưa được Google xác minh (emailVerified). Vui lòng dùng tài khoản Google đã xác thực.",
      );
      return;
    }
    const cleanName = displayName.trim();
    const cleanSchool = schoolName.trim();
    const cleanGradeOrSub = gradeOrSubject.trim();
    const cleanPhone = phone.trim();
    const cleanCode = nationalOrTeacherCode.trim();
    const cleanDetail = verificationDetail.trim();

    if (cleanName.length < 2) {
      setErrorMsg("Vui lòng nhập đầy đủ Họ và tên thật.");
      return;
    }
    if (cleanSchool.length < 3) {
      setErrorMsg(
        role === "teacher"
          ? "Vui lòng nhập tên Trường / Đơn vị giảng dạy."
          : "Vui lòng nhập tên Trường đang theo học.",
      );
      return;
    }
    if (cleanGradeOrSub.length < 2) {
      setErrorMsg(
        role === "teacher"
          ? "Vui lòng nhập Bộ môn / Khối lớp phụ trách."
          : "Vui lòng nhập Khối lớp đang học (VD: Lớp 12A1).",
      );
      return;
    }
    if (!/^[0-9+\s.-]{8,16}$/.test(cleanPhone)) {
      setErrorMsg("Số điện thoại liên hệ chưa đúng định dạng (8–15 chữ số).");
      return;
    }
    if (cleanCode.length < 3) {
      setErrorMsg(
        role === "teacher"
          ? "Vui lòng nhập Mã giáo viên / Mã định danh (hoặc 4 số cuối CCCD)."
          : "Vui lòng nhập Mã học sinh (hoặc 4 số cuối CCCD / mã lớp).",
      );
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg("Vui lòng hoàn tất bước xác thực người dùng thật (Cloudflare Turnstile).");
      return;
    }

    setSubmitting(true);
    try {
      await submitMemberRegistration({
        uid: firebaseUser.uid,
        email: firebaseUser.email || "",
        emailVerified: firebaseUser.emailVerified,
        displayName: cleanName,
        role,
        schoolName: cleanSchool,
        gradeOrSubject: cleanGradeOrSub,
        phone: cleanPhone,
        nationalOrTeacherCode: cleanCode,
        verificationDetail:
          cleanDetail ||
          `${role === "teacher" ? "Giáo viên" : "Học sinh"} tại ${cleanSchool} (${cleanGradeOrSub})`,
      });

      await registerMemberProfileEdge({
        displayName: cleanName,
        role,
        schoolName: cleanSchool,
        gradeOrSubject: cleanGradeOrSub,
        phone: cleanPhone,
        nationalOrTeacherCode: cleanCode,
        verificationDetail:
          cleanDetail ||
          `${role === "teacher" ? "Giáo viên" : "Học sinh"} tại ${cleanSchool} (${cleanGradeOrSub})`,
        turnstileToken: turnstileToken || undefined,
      }).catch(() => {
        // Firestore profile is primary source of truth; edge mirror syncs non-fatally if local/offline
      });

      setDoneMsg(
        "Đã gửi hồ sơ xác thực danh tính! Quản trị viên Toán Khai Sáng sẽ xét duyệt và cấp quyền truy cập cho bạn.",
      );
      if (onSubmitted) onSubmitted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể gửi hồ sơ đăng ký.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 overflow-y-auto"
    >
      <div className="my-auto w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-blue-700 text-white">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                Đăng Ký Thành Viên &amp; Xác Thực Danh Tính
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Xác thực qua Google Gmail Auth + hồ sơ người dùng thật để Quản trị viên cấp quyền truy cập.
              </p>
            </div>
          </div>
          {!blocking && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại đăng ký"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Step 1: Google Gmail Verification */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <div className="font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <span>Bước 1: Xác thực Google Gmail</span>
              {emailVerified && <BadgeCheck className="h-4 w-4 text-emerald-600" />}
            </div>
            {firebaseUser ? (
              <div className="text-slate-600 dark:text-slate-300">
                <strong className="font-mono">{firebaseUser.email}</strong>{" "}
                <span
                  className={
                    emailVerified
                      ? "font-bold text-emerald-700 dark:text-emerald-400"
                      : "font-bold text-red-600 dark:text-red-400"
                  }
                >
                  · {emailVerified ? "Đã xác minh Gmail (Google Auth)" : "Chưa xác minh email"}
                </span>
              </div>
            ) : (
              <div className="text-slate-500 dark:text-slate-400">
                Bắt buộc đăng nhập bằng tài khoản Google Gmail đã xác minh.
              </div>
            )}
          </div>

          {!firebaseUser ? (
            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              <span>Xác thực Google Gmail</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đổi Gmail khác</span>
            </button>
          )}
        </div>

        {/* Step 2: Role + Real-Identity Form */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="block font-extrabold text-slate-800 dark:text-slate-200">
              Bước 2: Chọn vai trò đăng ký
            </label>
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  id: "student" as const,
                  title: "Học sinh",
                  desc: "Luyện đề 2.067 câu, nộp bài & xem thống kê tiến bộ cá nhân",
                },
                {
                  id: "teacher" as const,
                  title: "Giáo viên",
                  desc: "Soạn giáo án CV 5512, tạo đề, quản lý lớp & chấm bài",
                },
              ].map((opt) => {
                const selected = role === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRole(opt.id)}
                    className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                      selected
                        ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/50 text-blue-950 dark:text-blue-100"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between font-extrabold text-sm">
                      <span className="inline-flex items-center gap-1.5">
                        <GraduationCap className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                        <span>{opt.title}</span>
                      </span>
                      {selected && <CheckCircle2 className="h-4 w-4 text-blue-700 dark:text-blue-400" />}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                Họ và tên thật *
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="VD: Nguyễn Minh Khang"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                Số điện thoại liên hệ *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="VD: 0912345678"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                {role === "teacher" ? "Trường / Đơn vị công tác *" : "Trường đang theo học *"}
              </label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder={
                  role === "teacher" ? "VD: THPT Chuyên Lê Hồng Phong" : "VD: THPT Nguyễn Thượng Hiền"
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                {role === "teacher" ? "Bộ môn / Khối giảng dạy *" : "Khối lớp đang học *"}
              </label>
              <input
                type="text"
                required
                value={gradeOrSubject}
                onChange={(e) => setGradeOrSubject(e.target.value)}
                placeholder={role === "teacher" ? "VD: Toán THPT · Khối 12" : "VD: Lớp 12A1"}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block font-bold text-slate-700 dark:text-slate-200">
              {role === "teacher"
                ? "Mã giáo viên / Mã định danh công tác (hoặc 4 số cuối CCCD) *"
                : "Mã học sinh / Mã lớp (hoặc 4 số cuối CCCD) *"}
            </label>
            <input
              type="text"
              required
              value={nationalOrTeacherCode}
              onChange={(e) => setNationalOrTeacherCode(e.target.value)}
              placeholder={
                role === "teacher"
                  ? "VD: GV-TOAN-2026 hoặc 4 số cuối CCCD"
                  : "VD: HS-12A1-08 hoặc 4 số cuối CCCD"
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="block font-bold text-slate-700 dark:text-slate-200">
              Thông tin / Minh chứng xác thực người dùng thật (tùy chọn)
            </label>
            <textarea
              rows={2}
              value={verificationDetail}
              onChange={(e) => setVerificationDetail(e.target.value)}
              placeholder={
                role === "teacher"
                  ? "VD: Email công vụ @edu.vn, link danh sách tổ Toán trường hoặc lời nhắn gửi Ban Quản trị"
                  : "VD: Họ tên GVCN Toán đang theo học, hoặc mục tiêu kỳ thi THPT / ĐGNL"
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {turnstileSiteKey && (
            <div className="space-y-1">
              <div className="font-bold text-slate-700 dark:text-slate-200">
                Xác thực chống bot (Cloudflare Turnstile)
              </div>
              <div ref={turnstileHostRef} />
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs font-semibold text-red-800 dark:text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {doneMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{doneMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Thông tin liên hệ được lưu tách biệt an toàn trong vùng bảo vệ riêng tư.
            </span>
            <div className="flex items-center gap-2">
              {blocking && firebaseUser && (
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  Đăng xuất
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || !firebaseUser || !emailVerified}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{submitting ? "Đang gửi hồ sơ..." : "Gửi hồ sơ xác thực danh tính"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface PendingOrRevokedGateCardProps {
  mode: "pending" | "revoked" | "suspended";
  displayName: string;
  email: string | null;
  userProfile: UserProfileDoc | null;
  onEditRegistration: () => void;
  onRefreshStatus: () => void;
  onSignOut: () => Promise<void>;
}

export const PendingOrRevokedGateCard: React.FC<PendingOrRevokedGateCardProps> = ({
  mode,
  displayName,
  email,
  userProfile,
  onEditRegistration,
  onRefreshStatus,
  onSignOut,
}) => {
  const isBlocked = mode === "revoked" || mode === "suspended";
  return (
    <div className="mx-auto max-w-2xl p-6">
      <div
        className={`rounded-3xl border bg-white dark:bg-slate-900 p-7 space-y-5 ${
          isBlocked
            ? "border-red-200 dark:border-red-900"
            : "border-amber-200 dark:border-amber-800"
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${
              isBlocked
                ? "bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
            }`}
          >
            {isBlocked ? <ShieldAlert className="h-6 w-6" /> : <Clock3 className="h-6 w-6" />}
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quản trị truy cập · Toán Khai Sáng
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {mode === "revoked"
                ? "Tài khoản đã bị thu hồi quyền truy cập"
                : mode === "suspended"
                  ? "Tài khoản đang tạm khóa bởi Quản trị viên"
                  : "Hồ sơ đang chờ Quản trị viên xét duyệt"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isBlocked ? (
                <>
                  Tài khoản <strong>{displayName}</strong> ({email || userProfile?.uid}) hiện không còn
                  quyền truy cập các phân hệ học tập và biên soạn. Vui lòng liên hệ Ban Quản trị Toán Khai
                  Sáng nếu đây là nhầm lẫn.
                </>
              ) : (
                <>
                  Cảm ơn <strong>{displayName}</strong> đã xác thực Google Gmail và gửi thông tin danh
                  tính thật. Sau khi Quản trị viên duyệt tài khoản, không gian học tập / giảng dạy cá nhân
                  hóa và các tính năng theo gói sẽ tự động mở khóa.
                </>
              )}
            </p>
          </div>
        </div>

        {userProfile && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 grid gap-2 sm:grid-cols-2 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Vai trò đăng ký: </span>
              <strong className="text-slate-900 dark:text-slate-100">
                {userProfile.registeredRole === "teacher" || userProfile.personaMode === "teacher"
                  ? "Giáo viên"
                  : "Học sinh"}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Gmail xác thực: </span>
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {email || "Đã đăng nhập"}
              </strong>
            </div>
            {userProfile.schoolName && (
              <div>
                <span className="text-slate-500 dark:text-slate-400">Trường / Đơn vị: </span>
                <strong className="text-slate-900 dark:text-slate-100">{userProfile.schoolName}</strong>
              </div>
            )}
            {userProfile.gradeOrSubject && (
              <div>
                <span className="text-slate-500 dark:text-slate-400">Khối / Môn: </span>
                <strong className="text-slate-900 dark:text-slate-100">
                  {userProfile.gradeOrSubject}
                </strong>
              </div>
            )}
            <div>
              <span className="text-slate-500 dark:text-slate-400">Xác minh danh tính: </span>
              <strong className="text-slate-900 dark:text-slate-100">
                {userProfile.identityStatus === "verified"
                  ? "Đã xác minh"
                  : userProfile.identityStatus === "rejected"
                    ? "Cần bổ sung minh chứng"
                    : "Đang chờ kiểm tra"}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Gói dịch vụ: </span>
              <strong className="text-slate-900 dark:text-slate-100">
                {userProfile.planTier === "paid" ? "Đóng phí (Pro)" : "Miễn phí"}
              </strong>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
          {!isBlocked && (
            <>
              <button
                type="button"
                onClick={onEditRegistration}
                className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer"
              >
                Cập nhật hồ sơ danh tính
              </button>
              <button
                type="button"
                onClick={onRefreshStatus}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Kiểm tra lại trạng thái</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-2 text-xs font-extrabold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    </div>
  );
};
