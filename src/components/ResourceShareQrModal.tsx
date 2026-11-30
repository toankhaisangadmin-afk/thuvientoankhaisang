import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, QrCode, Share2, Sparkles, X } from "lucide-react";
import type { SharedResourceRecord } from "../domain/ports";

export interface ResourceShareQrModalProps {
  open: boolean;
  resource: SharedResourceRecord | null;
  onClose: () => void;
}

export const ResourceShareQrModal: React.FC<ResourceShareQrModalProps> = ({
  open,
  resource,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const shareUrl =
    resource && typeof window !== "undefined"
      ? `${window.location.origin}/?share=${encodeURIComponent(resource.shareSlug)}`
      : "";

  useEffect(() => {
    if (!open || !shareUrl) {
      setQrDataUrl("");
      return;
    }
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  if (!open || !resource) return null;

  const typeLabel =
    resource.resourceType === "lesson_plan"
      ? "Giáo án CV 5512 (Phụ lục IV)"
      : resource.resourceType === "exam_matrix"
        ? "Đề thi & Ma trận chuẩn BGD"
        : "Học liệu ôn tập";

  const colleagueInviteText = `Thầy/Cô chia sẻ "${resource.title}" (${typeLabel} · ${resource.subjectName} ${resource.gradeLevel}).\nMở xem & bấm "Nhân bản 1 chạm" về Studio Toán Khai Sáng để dùng ngay: ${shareUrl}${
    resource.googleDriveUrl ? `\nBản Google Docs/Drive: ${resource.googleDriveUrl}` : ""
  }`;

  const handleCopy = async (kind: "link" | "invite", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === "link") {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2200);
      } else {
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 2200);
      }
    } catch {
      // clipboard fallback ignored safely
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Chia sẻ tài nguyên cho đồng nghiệp và học sinh"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Share2 className="h-4.5 w-4.5 text-blue-700 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Chia Sẻ Cho Đồng Nghiệp &amp; Học Sinh
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {typeLabel} · Cho phép đồng nghiệp nhân bản 1 chạm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Đóng hộp thoại chia sẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="grid gap-4 sm:grid-cols-12 items-center">
            <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-3">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Mã QR chia sẻ ${resource.title}`}
                  className="h-40 w-40 rounded-lg object-contain"
                />
              ) : (
                <div className="h-40 w-40 flex flex-col items-center justify-center text-slate-400 gap-1">
                  <QrCode className="h-8 w-8" />
                  <span>Đang tạo mã QR...</span>
                </div>
              )}
              <span className="mt-1.5 font-mono text-[10px] font-bold text-slate-500">
                Quét Zalo / Camera để mở
              </span>
            </div>

            <div className="sm:col-span-7 space-y-2.5">
              <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                {resource.title}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {resource.summary ||
                  `${resource.subjectName} · ${resource.gradeLevel} · Tác giả: ${resource.authorName}`}
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 tabular-nums">
                <span>Lượt xem: {resource.viewCount}</span>
                <span>·</span>
                <span>Nhân bản: {resource.remixCount}</span>
              </div>
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 p-2.5 text-[11px] text-blue-900 dark:text-blue-200 flex items-start gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  Đồng nghiệp mở link này có thể xem trực tiếp hoặc bấm{" "}
                  <strong>Nhân bản về Studio</strong> để chỉnh sửa lại theo lớp của mình.
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Liên kết chia sẻ trực tiếp
            </label>
            <div className="flex gap-2">
              <input
                readOnly
                value={shareUrl}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => handleCopy("link", shareUrl)}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-700 px-3.5 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer shrink-0"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? "Đã chép" : "Chép link"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Tin nhắn mẫu gửi Nhóm Tổ Chuyên Môn / Zalo / Học sinh
              </label>
              <button
                type="button"
                onClick={() => handleCopy("invite", colleagueInviteText)}
                className="font-extrabold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {copiedInvite ? "✓ Đã chép lời mời" : "Sao chép lời mời"}
              </button>
            </div>
            <textarea
              readOnly
              rows={3}
              value={colleagueInviteText}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-[11px] text-slate-700 dark:text-slate-200"
            />
          </div>

          {resource.googleDriveUrl && (
            <a
              href={resource.googleDriveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Mở bản Google Docs / Drive đính kèm</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
