import React, { useState } from "react";
import {
  BookOpen,
  ClipboardCheck,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import { MathRenderer, QuestionImage } from "../../vinatest/MathRenderer";
import { downloadEurekaExamAsWordDoc } from "../eureka-repository";
import type { EurekaExamDocument } from "../eureka-types";

interface EurekaExamLibraryViewProps {
  exams: EurekaExamDocument[];
  totalCount: number;
  loadingList: boolean;
  loadingDetail: boolean;
  selectedExam: EurekaExamDocument | null;
  searchQuery: string;
  gradeFilter: "ALL" | 10 | 11 | 12;
  onSearchChange: (val: string) => void;
  onGradeFilterChange: (grade: "ALL" | 10 | 11 | 12) => void;
  onRefresh: () => void;
  onSelectExam: (exam: EurekaExamDocument) => void;
  onConfigureAssignment: (exam: EurekaExamDocument) => void;
  onStartStudentExam: (exam: EurekaExamDocument) => void;
  onSyncToArena?: (exam: EurekaExamDocument) => void;
}

export const EurekaExamLibraryView: React.FC<EurekaExamLibraryViewProps> = ({
  exams,
  totalCount,
  loadingList,
  loadingDetail,
  selectedExam,
  searchQuery,
  gradeFilter,
  onSearchChange,
  onGradeFilterChange,
  onRefresh,
  onSelectExam,
  onConfigureAssignment,
  onStartStudentExam,
  onSyncToArena,
}) => {
  const [showSolutions, setShowSolutions] = useState(true);

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm đề thi trong Kho Thư viện Chuẩn hóa..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0">
          {(["ALL", 12, 11, 10] as const).map((g) => (
            <button
              key={String(g)}
              type="button"
              onClick={() => onGradeFilterChange(g)}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                gradeFilter === g
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {g === "ALL" ? "Tất cả khối" : `Khối ${g}`}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loadingList}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
          <span>Đồng bộ ({totalCount})</span>
        </button>
      </div>

      {/* Master-Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 max-h-[760px] overflow-y-auto">
          {loadingList && exams.length === 0 ? (
            <div className="space-y-2 p-2">
              <div className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : exams.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Không tìm thấy đề thi phù hợp trong Kho Chuẩn hóa.
            </div>
          ) : (
            exams.map((ex) => {
              const active = selectedExam?.id === ex.id;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onSelectExam(ex)}
                  className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                    active
                      ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/30"
                      : "border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                    {ex.title}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>Khối {ex.gradeLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ex.subjectName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{ex.questionCount} câu</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{ex.durationMinutes}p</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Preview */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          {!selectedExam ? (
            <div className="py-16 text-center space-y-2">
              <BookOpen className="h-9 w-9 mx-auto text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Chọn một đề thi từ danh sách bên trái để xem chi tiết
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nội dung câu hỏi, công thức LaTeX và đáp án được tải trực tiếp từ Kho Thư viện Chuẩn hóa.
              </p>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {selectedExam.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>Khối {selectedExam.gradeLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedExam.subjectName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedExam.purposeName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {selectedExam.questionCount} câu ({selectedExam.partCounts.part1Mcq} TN /{" "}
                        {selectedExam.partCounts.part2TrueFalse} ĐS /{" "}
                        {selectedExam.partCounts.part3ShortAnswer} TLN)
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingDetail || selectedExam.questions.length === 0}
                    onClick={() => onStartStudentExam(selectedExam)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Thi thử trực tuyến</span>
                  </button>
                  <button
                    type="button"
                    disabled={loadingDetail || selectedExam.questions.length === 0}
                    onClick={() => onConfigureAssignment(selectedExam)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    <span>Cấu hình Giao bài</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedExam.questions.length === 0}
                    onClick={() => downloadEurekaExamAsWordDoc(selectedExam, showSolutions)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Xuất Word (.doc)</span>
                  </button>
                  {onSyncToArena && selectedExam.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSyncToArena(selectedExam)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Đồng bộ Đấu trường</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSolutions((v) => !v)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap ml-auto cursor-pointer"
                  >
                    {showSolutions ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showSolutions ? "Ẩn đáp án" : "Hiện đáp án"}</span>
                  </button>
                </div>
              </div>

              {loadingDetail ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Đang tải chi tiết câu hỏi từ Kho Thư viện...</span>
                </div>
              ) : selectedExam.questions.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Đề thi này chưa có câu hỏi chi tiết.
                </div>
              ) : (
                <div className="space-y-4">
                  {selectedExam.questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-blue-700 dark:text-blue-400">
                          Câu {idx + 1} · {q.partGroupTitle}
                        </span>
                        <span>{q.topic || q.chapter}</span>
                      </div>

                      <div className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                        <MathRenderer text={q.content} />
                      </div>

                      {q.imageUrls && q.imageUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {q.imageUrls.map((url, uIdx) => (
                            <QuestionImage key={`${q.id}-img-${uIdx}`} src={url} alt={`Hình câu ${idx + 1}`} />
                          ))}
                        </div>
                      )}

                      {q.format === "mcq" && q.options && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt) => {
                            const isRight = showSolutions && q.correctOptionId === opt.id;
                            return (
                              <div
                                key={opt.id}
                                className={`rounded-lg border px-3 py-2 text-sm ${
                                  isRight
                                    ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium"
                                    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                                }`}
                              >
                                <span className="font-semibold mr-1.5">{opt.id}.</span>
                                <MathRenderer text={opt.text} />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.format === "true_false" && q.statements && (
                        <div className="space-y-1.5">
                          {q.statements.map((st) => (
                            <div
                              key={st.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm flex items-start justify-between gap-3"
                            >
                              <div>
                                <span className="font-semibold mr-1.5">{st.id})</span>
                                <MathRenderer text={st.text} />
                              </div>
                              {showSolutions && (
                                <span
                                  className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                                    st.isTrue
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-rose-700 dark:text-rose-400"
                                  }`}
                                >
                                  {st.isTrue ? "Đúng" : "Sai"}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {q.format === "short_answer" && showSolutions && (
                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          Đáp số chuẩn: <span className="font-mono">{q.shortAnswerValue || "—"}</span>
                        </div>
                      )}

                      {showSolutions && q.explanation && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            Lời giải:{" "}
                          </span>
                          <MathRenderer text={q.explanation} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
