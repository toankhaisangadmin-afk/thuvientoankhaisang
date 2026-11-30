import React, { useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  CopyPlus,
  ExternalLink,
  FileText,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import type { LessonPlan5512, SharedResourceRecord } from "../domain/ports";
import { MathRenderer } from "../modules/vinatest/MathRenderer";

export interface SharedResourceViewerModalProps {
  resource: SharedResourceRecord | null;
  loading: boolean;
  onClose: () => void;
  onRemixToStudio: (resource: SharedResourceRecord) => Promise<void>;
}

export const SharedResourceViewerModal: React.FC<SharedResourceViewerModalProps> = ({
  resource,
  loading,
  onClose,
  onRemixToStudio,
}) => {
  const [remixBusy, setRemixBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!loading && !resource) return null;

  const handleRemix = async () => {
    if (!resource) return;
    setRemixBusy(true);
    setErrMsg(null);
    try {
      await onRemixToStudio(resource);
      setDoneMsg("Đã nhân bản tài nguyên về Studio của bạn!");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Không thể nhân bản tài nguyên.");
    } finally {
      setRemixBusy(false);
    }
  };

  const lp =
    resource?.resourceType === "lesson_plan"
      ? (resource.payload as Partial<LessonPlan5512>)
      : null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Xem tài nguyên được đồng nghiệp chia sẻ"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                {loading ? "Đang tải tài nguyên chia sẻ..." : resource?.title}
              </h3>
              {resource && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  GV chia sẻ: {resource.authorName} · {resource.subjectName} · {resource.gradeLevel}{" "}
                  · {resource.viewCount} lượt xem · {resource.remixCount} lượt nhân bản
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {loading && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-8 text-center font-bold text-slate-500">
              Đang tải dữ liệu từ Cloudflare Edge...
            </div>
          )}

          {doneMsg && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 font-bold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{doneMsg}</span>
            </div>
          )}

          {errMsg && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-3 font-bold text-red-900">
              {errMsg}
            </div>
          )}

          {!loading && resource && (
            <>
              {resource.summary && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-slate-700 dark:text-slate-200 leading-relaxed">
                  {resource.summary}
                </div>
              )}

              {lp && lp.objectives && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-4 space-y-1.5">
                    <div className="font-extrabold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                      <FileText className="h-4 w-4" />
                      <span>Mục tiêu bài dạy chuẩn Công văn 5512 (Phụ lục IV)</span>
                    </div>
                    <div>
                      <strong>• Kiến thức: </strong>
                      <MathRenderer text={lp.objectives.knowledge || ""} />
                    </div>
                    <div>
                      <strong>• Năng lực: </strong>
                      <MathRenderer text={lp.objectives.competencies || ""} />
                    </div>
                    <div>
                      <strong>• Phẩm chất: </strong>
                      <MathRenderer text={lp.objectives.qualities || ""} />
                    </div>
                  </div>

                  {lp.activities && (
                    <div className="grid gap-3 md:grid-cols-2">
                      {(
                        [
                          ["1. Khởi động", lp.activities.khoiDong],
                          ["2. Hình thành kiến thức", lp.activities.hinhThanhKienThuc],
                          ["3. Luyện tập", lp.activities.luyenTap],
                          ["4. Vận dụng", lp.activities.vanDung],
                        ] as const
                      ).map(([label, st]) =>
                        st ? (
                          <div
                            key={label}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between font-extrabold text-slate-900 dark:text-slate-100">
                              <span>{label}</span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {st.durationMin}p
                              </span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              <MathRenderer text={st.content || ""} />
                            </div>
                          </div>
                        ) : null,
                      )}
                    </div>
                  )}
                </div>
              )}

              {resource.resourceType === "exam_matrix" &&
                Array.isArray(resource.payload?.questions) && (
                  <div className="space-y-2.5">
                    <div className="font-extrabold text-slate-900 dark:text-slate-100">
                      Danh sách câu hỏi trong đề ({resource.payload.questions.length} câu):
                    </div>
                    {(
                      resource.payload.questions as Array<{
                        id?: string;
                        content?: string;
                        format?: string;
                      }>
                    )
                      .slice(0, 8)
                      .map((q, idx) => (
                        <div
                          key={q.id || idx}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3"
                        >
                          <span className="font-extrabold text-blue-700 mr-1.5">
                            Câu {idx + 1}:
                          </span>
                          <MathRenderer text={q.content || ""} />
                        </div>
                      ))}
                  </div>
                )}

              {resource.googleDriveUrl && (
                <a
                  href={resource.googleDriveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-extrabold text-blue-700 dark:text-blue-400 underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Mở tài liệu Google Docs / Drive gốc</span>
                </a>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-700 px-5 py-3.5 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Tạo 1 lần · Dùng cả Tổ chuyên môn</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Đóng
            </button>
            {resource && resource.allowRemix && (
              <button
                type="button"
                disabled={remixBusy}
                onClick={handleRemix}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {remixBusy ? (
                  <Wand2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CopyPlus className="h-3.5 w-3.5" />
                )}
                <span>
                  {remixBusy ? "Đang nhân bản..." : "Nhân bản về Studio của tôi (1 chạm)"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
