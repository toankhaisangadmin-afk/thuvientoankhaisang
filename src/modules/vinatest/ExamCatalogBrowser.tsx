import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  FileDown,
  FileText,
  Play,
  Search,
} from "lucide-react";
import catalogRaw from "./dolthpt-full-exam-catalog.json";
import {
  downloadExamAsWordFile,
  formatCatalogSlugTitle,
  isValidQuestionContent,
  openExamPrintablePdfWindow,
} from "./vinatest-importer";
import type {
  CatalogExamEntry,
  DolExamCatalog,
  MultipleChoiceQuestion,
} from "./vinatest-types";

const catalog = catalogRaw as unknown as DolExamCatalog;

interface NormalizedCatalogItem extends CatalogExamEntry {
  system: "thpt" | "dgnl";
  title: string;
}

const SUBJECT_LABELS: Record<string, string> = {
  all: "Tất cả môn",
  math: "Toán học",
  physics: "Vật Lý",
  chemistry: "Hóa Học",
  biology: "Sinh Học",
  english: "Tiếng Anh",
};

export interface ExamCatalogBrowserProps {
  questions: MultipleChoiceQuestion[];
  includeSolutionsOnExport: boolean;
  onLaunchExamPractice: (subjectId: string, title: string, system: "thpt" | "dgnl") => void;
}

export const ExamCatalogBrowser: React.FC<ExamCatalogBrowserProps> = ({
  questions,
  includeSolutionsOnExport,
  onLaunchExamPractice,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [systemFilter, setSystemFilter] = useState<"all" | "thpt" | "dgnl">("all");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [page, setPage] = useState<number>(1);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const pageSize = 12;

  const allEntries = useMemo<NormalizedCatalogItem[]>(() => {
    const thpt = (catalog.thptExams || []).map((item) => ({
      ...item,
      system: "thpt" as const,
      title: formatCatalogSlugTitle(item.slug),
    }));
    const dgnl = (catalog.dgnlExams || []).map((item) => ({
      ...item,
      system: "dgnl" as const,
      title: formatCatalogSlugTitle(item.slug),
    }));
    return [...thpt, ...dgnl];
  }, []);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (systemFilter !== "all" && entry.system !== systemFilter) return false;
      if (subjectFilter !== "all" && entry.subjectId !== subjectFilter) return false;
      if (q) {
        const hay = `${entry.title} ${entry.slug}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allEntries, searchQuery, systemFilter, subjectFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredEntries.slice((safePage - 1) * pageSize, safePage * pageSize);

  function getExportQuestionsForSubject(subjectId: string): MultipleChoiceQuestion[] {
    const valid = questions.filter(
      (q) => q.subjectId === subjectId && isValidQuestionContent(q),
    );
    if (valid.length > 0) return valid;
    return questions.filter((q) => isValidQuestionContent(q));
  }

  async function handleCopyUrl(item: NormalizedCatalogItem) {
    try {
      await navigator.clipboard.writeText(item.practiceUrl || item.solutionUrl);
      setCopiedSlug(item.slug);
      setTimeout(() => setCopiedSlug(null), 1800);
    } catch {
      setCopiedSlug(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <BookOpen className="h-4 w-4 text-blue-600" />
            <span>
              Danh Mục Tổng Hợp {catalog.totalExams.toLocaleString("vi-VN")} Đề Thi Thật (THPTQG &amp;
              ĐGNL/ĐGTD)
            </span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Gồm {catalog.totalThptExams.toLocaleString("vi-VN")} đề THPT Quốc gia / Lớp 10–11–12 và{" "}
            {catalog.totalDgnlExams.toLocaleString("vi-VN")} đề ĐGNL (ĐHQG TP.HCM, HSA) &amp; ĐGTD
            Bách Khoa.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-600">
          <span>Hiển thị: {filteredEntries.length.toLocaleString("vi-VN")} đề</span>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo tên đề, mã đề (0101, 0240), tỉnh/trường, HSA, V-ACT..."
            className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={systemFilter}
            onChange={(e) => {
              setSystemFilter(e.target.value as "all" | "thpt" | "dgnl");
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="all">
              Tất cả kỳ thi ({catalog.totalExams.toLocaleString("vi-VN")})
            </option>
            <option value="thpt">
              THPT Quốc gia &amp; HK ({catalog.totalThptExams.toLocaleString("vi-VN")})
            </option>
            <option value="dgnl">
              ĐGNL / ĐGTD ({catalog.totalDgnlExams.toLocaleString("vi-VN")})
            </option>
          </select>
        </div>
        <div className="md:col-span-3">
          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            {Object.entries(SUBJECT_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Results Grid */}
      {pageItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
          Không tìm thấy đề thi nào phù hợp với từ khóa "{searchQuery}".
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pageItems.map((item) => {
            const exportPool = getExportQuestionsForSubject(item.subjectId);
            const isCopied = copiedSlug === item.slug;
            return (
              <div
                key={item.slug}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5 hover:border-blue-400 transition space-y-2.5"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span
                      className={`rounded px-2 py-0.5 ${
                        item.system === "thpt"
                          ? "bg-blue-100 text-blue-800"
                          : "bg-indigo-100 text-indigo-800"
                      }`}
                    >
                      {item.system === "thpt" ? "THPT Quốc Gia" : "ĐGNL / ĐGTD"}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                      {SUBJECT_LABELS[item.subjectId] || item.subjectId}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                    {item.title}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onLaunchExamPractice(item.subjectId, item.title, item.system)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    <Play className="h-3 w-3" />
                    <span>Luyện đề chuẩn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadExamAsWordFile(item.title, exportPool, includeSolutionsOnExport)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                  >
                    <FileText className="h-3 w-3" />
                    <span>Word (.doc)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openExamPrintablePdfWindow(item.title, exportPool, includeSolutionsOnExport)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    <FileDown className="h-3 w-3" />
                    <span>In PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    title="Sao chép đường dẫn đề gốc"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span className="text-emerald-700">Đã chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Link gốc</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs">
          <span className="text-slate-500">
            Trang <strong>{safePage}</strong> / {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              ← Trước
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Sau →
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
