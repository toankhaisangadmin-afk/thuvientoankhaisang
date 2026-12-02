import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  FileDown,
  FileText,
  Loader2,
  Play,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  fetchLibraryExamDetailEdge,
  queryLibraryExamsEdge,
  queryLibraryQuestionsEdge,
} from "../../adapters/cloudflareEdgeClient";
import type { CanonicalExamRecord, LibraryCatalogSummary } from "../../core/library-schema";
import {
  downloadExamAsWordFile,
  formatCatalogSlugTitle,
  isValidQuestionContent,
  openExamPrintablePdfWindow,
} from "../vinatest/vinatest-importer";
import type { DolExamCatalog, MultipleChoiceQuestion } from "../vinatest/vinatest-types";
import { canonicalQuestionToMcq } from "./toankhaisang-mappers";

interface CatalogDisplayItem {
  id: string;
  slug: string;
  subjectId: string;
  system: "thpt" | "dgnl";
  title: string;
  year: number | null;
  linkedQuestionCount: number;
  purposeLabel?: string;
}

const SUBJECT_ORDER = [
  "all",
  "math",
  "chemistry",
  "physics",
  "biology",
  "english",
  "dgnl",
  "literature",
  "history",
  "geography",
  "civics",
  "informatics",
  "technology",
] as const;

const SUBJECT_LABELS: Record<string, string> = {
  all: "Tất cả môn",
  math: "Toán học",
  chemistry: "Hóa học",
  physics: "Vật lý",
  biology: "Sinh học",
  english: "Tiếng Anh",
  dgnl: "ĐGNL & ĐGTD",
  literature: "Ngữ văn",
  history: "Lịch sử",
  geography: "Địa lý",
  civics: "GD KT&PL",
  informatics: "Tin học",
  technology: "Công nghệ",
};

function extractYearFromSlug(slug: string): number | null {
  const matches = slug.match(/202[0-9]/g);
  if (!matches || matches.length === 0) return null;
  return Number(matches[matches.length - 1]);
}

function buildPageWindow(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

function mapCanonicalExamToDisplay(ex: CanonicalExamRecord): CatalogDisplayItem {
  const isDgnl = ex.purposeCode === "DGNL" || ex.subjectId === "dgnl";
  return {
    id: ex.id,
    slug: ex.slug || ex.id,
    subjectId: ex.subjectId || "math",
    system: isDgnl ? "dgnl" : "thpt",
    title: ex.title || formatCatalogSlugTitle(ex.slug || ex.id),
    year: ex.year ?? extractYearFromSlug(ex.slug || ""),
    linkedQuestionCount: ex.partSummary?.total ?? ex.questionIds?.length ?? 0,
    purposeLabel: ex.purposeLabel,
  };
}

export interface ToanKhaiSangCatalogBrowserProps {
  questions: MultipleChoiceQuestion[];
  includeSolutionsOnExport: boolean;
  onLaunchExamPractice: (
    subjectId: string,
    title: string,
    system: "thpt" | "dgnl",
    examQuestions?: MultipleChoiceQuestion[],
  ) => void;
}

export const ToanKhaiSangCatalogBrowser: React.FC<ToanKhaiSangCatalogBrowserProps> = ({
  questions,
  includeSolutionsOnExport,
  onLaunchExamPractice,
}) => {
  const [sourceMode, setSourceMode] = useState<"loading" | "cloud" | "fallback">("loading");
  const [cloudItems, setCloudItems] = useState<CatalogDisplayItem[]>([]);
  const [cloudTotal, setCloudTotal] = useState<number>(0);
  const [cloudSummary, setCloudSummary] = useState<LibraryCatalogSummary | null>(null);
  const [fallbackCatalog, setFallbackCatalog] = useState<DolExamCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [busyExamId, setBusyExamId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [systemFilter, setSystemFilter] = useState<"all" | "thpt" | "dgnl">("all");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<"default" | "newest" | "title">("default");
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(12);
  const [jumpInput, setJumpInput] = useState<string>("1");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [exportWarning, setExportWarning] = useState<string | null>(null);
  const fallbackLoadedRef = useRef(false);

  // Debounce search for smooth server-backed querying
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 260);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Query Cloudflare Library API (D1 + KV); seamlessly load fallback bundle only if DB is still unseeded (0 exams)
  useEffect(() => {
    if (sourceMode === "fallback") return;
    let active = true;
    queryLibraryExamsEdge({
      q: debouncedSearch || undefined,
      subjectId: subjectFilter,
      system: systemFilter,
      year: yearFilter === "all" ? "all" : Number(yearFilter),
      sort: sortMode,
      approvalStatus: "approved",
      includeSummary: true,
      page,
      limit: pageSize,
    })
      .then((res) => {
        if (!active) return;
        const totalAll = res.summary?.totalExams ?? res.total;
        if (totalAll > 0 || debouncedSearch || subjectFilter !== "all" || systemFilter !== "all" || yearFilter !== "all") {
          setSourceMode("cloud");
          setCloudItems(res.exams.map(mapCanonicalExamToDisplay));
          setCloudTotal(res.total);
          if (res.summary) setCloudSummary(res.summary);
          setCatalogError(null);
          return;
        }
        // D1 is unseeded on this environment — load bundled catalog fallback once
        if (!fallbackLoadedRef.current) {
          fallbackLoadedRef.current = true;
          import("../vinatest/exam-catalog-2067.json")
            .then((mod) => {
              if (!active) return;
              const data = (mod.default ?? mod) as unknown as DolExamCatalog;
              setFallbackCatalog(data);
              setSourceMode("fallback");
            })
            .catch(() => {
              if (!active) return;
              setSourceMode("cloud");
            });
        }
      })
      .catch(() => {
        if (!active) return;
        if (!fallbackLoadedRef.current) {
          fallbackLoadedRef.current = true;
          import("../vinatest/exam-catalog-2067.json")
            .then((mod) => {
              if (!active) return;
              const data = (mod.default ?? mod) as unknown as DolExamCatalog;
              setFallbackCatalog(data);
              setSourceMode("fallback");
            })
            .catch(() => {
              if (!active) return;
              setCatalogError("Không thể tải danh mục đề thi lúc này. Vui lòng thử lại.");
            });
        }
      });

    return () => {
      active = false;
    };
  }, [sourceMode, debouncedSearch, systemFilter, subjectFilter, yearFilter, sortMode, page, pageSize]);

  // Fallback local catalog transformation (only runs if cloud DB has 0 seeded exams)
  const fallbackEntries = useMemo<CatalogDisplayItem[]>(() => {
    if (sourceMode !== "fallback" || !fallbackCatalog) return [];
    const thpt = (fallbackCatalog.thptExams || []).map((item) => ({
      id: item.slug,
      slug: item.slug,
      subjectId: item.subjectId,
      system: "thpt" as const,
      title: formatCatalogSlugTitle(item.slug),
      year: extractYearFromSlug(item.slug),
      linkedQuestionCount: 0,
    }));
    const dgnl = (fallbackCatalog.dgnlExams || []).map((item) => ({
      id: item.slug,
      slug: item.slug,
      subjectId: item.subjectId,
      system: "dgnl" as const,
      title: formatCatalogSlugTitle(item.slug),
      year: extractYearFromSlug(item.slug),
      linkedQuestionCount: 0,
    }));
    return [...thpt, ...dgnl];
  }, [sourceMode, fallbackCatalog]);

  const fallbackFiltered = useMemo(() => {
    if (sourceMode !== "fallback") return [];
    const q = searchQuery.trim().toLowerCase();
    const list = fallbackEntries.filter((entry) => {
      if (systemFilter !== "all" && entry.system !== systemFilter) return false;
      if (subjectFilter !== "all" && entry.subjectId !== subjectFilter) return false;
      if (yearFilter !== "all" && String(entry.year || "") !== yearFilter) return false;
      if (q) {
        const subLabel = (SUBJECT_LABELS[entry.subjectId] || entry.subjectId).toLowerCase();
        const hay = `${entry.title} ${entry.slug} ${subLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortMode === "newest") {
      return [...list].sort((a, b) => (b.year || 0) - (a.year || 0));
    }
    if (sortMode === "title") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title, "vi"));
    }
    return list;
  }, [sourceMode, fallbackEntries, searchQuery, systemFilter, subjectFilter, yearFilter, sortMode]);

  const subjectCounts = useMemo(() => {
    if (sourceMode === "cloud" && cloudSummary) {
      return cloudSummary.bySubject;
    }
    const counts: Record<string, number> = { all: 0 };
    for (const entry of fallbackEntries) {
      if (systemFilter !== "all" && entry.system !== systemFilter) continue;
      if (yearFilter !== "all" && String(entry.year || "") !== yearFilter) continue;
      counts.all += 1;
      counts[entry.subjectId] = (counts[entry.subjectId] || 0) + 1;
    }
    return counts;
  }, [sourceMode, cloudSummary, fallbackEntries, systemFilter, yearFilter]);

  const availableYears = useMemo(() => {
    if (sourceMode === "cloud" && cloudSummary) {
      return cloudSummary.availableYears;
    }
    const set = new Set<number>();
    for (const e of fallbackEntries) {
      if (e.year) set.add(e.year);
    }
    return [...set].sort((a, b) => b - a);
  }, [sourceMode, cloudSummary, fallbackEntries]);

  const totalCatalogExams =
    sourceMode === "cloud"
      ? cloudSummary?.totalExams ?? cloudTotal
      : fallbackCatalog?.totalExams ?? fallbackEntries.length;
  const totalThptExams =
    sourceMode === "cloud"
      ? cloudSummary?.totalThptExams ?? 0
      : fallbackCatalog?.totalThptExams ?? 0;
  const totalDgnlExams =
    sourceMode === "cloud"
      ? cloudSummary?.totalDgnlExams ?? 0
      : fallbackCatalog?.totalDgnlExams ?? 0;

  const totalMatched = sourceMode === "cloud" ? cloudTotal : fallbackFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(totalMatched, startIdx + pageSize);
  const pageItems =
    sourceMode === "cloud" ? cloudItems : fallbackFiltered.slice(startIdx, endIdx);
  const pageWindow = useMemo(() => buildPageWindow(safePage, totalPages), [safePage, totalPages]);

  // Pre-index local valid practice questions strictly per subjectId (never mixes subjects)
  const questionsBySubject = useMemo(() => {
    const map: Record<string, MultipleChoiceQuestion[]> = {};
    for (const q of questions) {
      if (!isValidQuestionContent(q)) continue;
      if (!map[q.subjectId]) map[q.subjectId] = [];
      map[q.subjectId].push(q);
    }
    return map;
  }, [questions]);

  useEffect(() => {
    setJumpInput(String(safePage));
  }, [safePage]);

  function goToPage(target: number) {
    const clamped = Math.max(1, Math.min(totalPages, target));
    setPage(clamped);
    setJumpInput(String(clamped));
  }

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number.parseInt(jumpInput, 10);
    if (!Number.isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setJumpInput(String(safePage));
    }
  }

  function handlePageSizeChange(nextSize: number) {
    const currentFirstItemIndex = (safePage - 1) * pageSize;
    const nextPage = Math.floor(currentFirstItemIndex / nextSize) + 1;
    setPageSize(nextSize);
    setPage(nextPage);
  }

  function resetAllFilters() {
    setSearchQuery("");
    setDebouncedSearch("");
    setSystemFilter("all");
    setSubjectFilter("all");
    setYearFilter("all");
    setSortMode("default");
    goToPage(1);
  }

  function getExportQuestionsForSubject(subjectId: string): MultipleChoiceQuestion[] {
    return questionsBySubject[subjectId] || [];
  }

  async function resolveQuestionsForExamItem(item: CatalogDisplayItem): Promise<MultipleChoiceQuestion[]> {
    const localPool = getExportQuestionsForSubject(item.subjectId);
    if (sourceMode !== "cloud") return localPool;

    try {
      if (item.linkedQuestionCount > 0) {
        const detail = await fetchLibraryExamDetailEdge(item.id);
        if (detail.questions.length > 0) {
          return detail.questions.map(canonicalQuestionToMcq);
        }
      }
      const res = await queryLibraryQuestionsEdge({
        subjectId: item.subjectId,
        approvalStatus: "approved",
        limit: 30,
      });
      if (res.questions.length > 0) {
        const mapped = res.questions.map(canonicalQuestionToMcq);
        const seen = new Set(mapped.map((q) => q.content.trim()));
        const combined = [...mapped];
        for (const q of localPool) {
          if (!seen.has(q.content.trim())) {
            seen.add(q.content.trim());
            combined.push(q);
          }
        }
        return combined;
      }
    } catch {
      // Fallback to local subject pool on transient network error
    }
    return localPool;
  }

  async function handleLaunchItem(item: CatalogDisplayItem) {
    setBusyExamId(item.id);
    setExportWarning(null);
    try {
      const pool = await resolveQuestionsForExamItem(item);
      onLaunchExamPractice(item.subjectId, item.title, item.system, pool);
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleExportWord(item: CatalogDisplayItem) {
    setBusyExamId(item.id);
    try {
      const pool = await resolveQuestionsForExamItem(item);
      if (pool.length === 0) {
        setExportWarning(
          `Chưa có câu hỏi chuẩn cho môn ${SUBJECT_LABELS[item.subjectId] || item.subjectId} để xuất Word.`,
        );
        return;
      }
      setExportWarning(null);
      downloadExamAsWordFile(item.title, pool, includeSolutionsOnExport);
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleExportPdf(item: CatalogDisplayItem) {
    setBusyExamId(item.id);
    try {
      const pool = await resolveQuestionsForExamItem(item);
      if (pool.length === 0) {
        setExportWarning(
          `Chưa có câu hỏi chuẩn cho môn ${SUBJECT_LABELS[item.subjectId] || item.subjectId} để in PDF.`,
        );
        return;
      }
      setExportWarning(null);
      openExamPrintablePdfWindow(item.title, pool, includeSolutionsOnExport);
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleCopyUrl(item: CatalogDisplayItem) {
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://toankhaisang.app";
      await navigator.clipboard.writeText(`${origin}/?exam=${encodeURIComponent(item.slug)}`);
      setCopiedSlug(item.slug);
      setTimeout(() => setCopiedSlug(null), 1800);
    } catch {
      setCopiedSlug(null);
    }
  }

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    systemFilter !== "all" ||
    subjectFilter !== "all" ||
    yearFilter !== "all" ||
    sortMode !== "default";

  if (catalogError) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 text-center text-xs text-red-700 dark:text-red-300">
        {catalogError}
      </div>
    );
  }

  if (sourceMode === "loading") {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Đang đồng bộ danh mục đề thi Toán Khai Sáng...</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/50 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const renderPaginationBar = (compact = false) => (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs ${
        compact ? "" : "mt-2"
      }`}
    >
      {/* Left: Position Summary + Page Size */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
          Trang <strong className="text-slate-900 dark:text-white">{safePage}</strong> /{" "}
          {totalPages} · Đề{" "}
          <strong>
            {totalMatched === 0 ? 0 : startIdx + 1}–{endIdx}
          </strong>{" "}
          / {totalMatched.toLocaleString("vi-VN")}
        </span>
        <div className="flex items-center gap-1.5">
          <label
            htmlFor={compact ? "cat-ps-top" : "cat-ps-bot"}
            className="text-[11px] font-semibold text-slate-500 dark:text-slate-400"
          >
            Hiển thị:
          </label>
          <select
            id={compact ? "cat-ps-top" : "cat-ps-bot"}
            value={pageSize}
            onChange={(e) => handlePageSizeChange(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value={12}>12 đề/trang</option>
            <option value={24}>24 đề/trang</option>
            <option value={48}>48 đề/trang</option>
            <option value={96}>96 đề/trang</option>
          </select>
        </div>
      </div>

      {/* Center: Quick Step Controls */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => goToPage(1)}
            title="Về trang đầu tiên (Trang 1)"
            className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40 cursor-pointer"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Đầu</span>
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => goToPage(safePage - 5)}
            title="Nhảy lùi 5 trang"
            className="inline-flex h-8 items-center rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 px-2.5 font-mono font-extrabold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-40 cursor-pointer tabular-nums"
          >
            -5
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => goToPage(safePage - 1)}
            title="Trang trước"
            className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Trước</span>
          </button>

          {!compact && (
            <div className="hidden sm:flex items-center gap-1 mx-0.5">
              {pageWindow.map((item, idx) =>
                item === "ellipsis" ? (
                  <span
                    key={`el-${idx}`}
                    className="px-1.5 text-slate-400 dark:text-slate-500 select-none"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => goToPage(item)}
                    className={`min-w-8 h-8 rounded-lg px-2 font-mono text-xs font-extrabold transition cursor-pointer tabular-nums ${
                      item === safePage
                        ? "bg-blue-700 text-white shadow-xs"
                        : "border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500"
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}
            </div>
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => goToPage(safePage + 1)}
            title="Trang sau"
            className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40 cursor-pointer"
          >
            <span className="hidden md:inline">Sau</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => goToPage(safePage + 5)}
            title="Nhảy tới 5 trang"
            className="inline-flex h-8 items-center rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 px-2.5 font-mono font-extrabold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-40 cursor-pointer tabular-nums"
          >
            +5
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => goToPage(totalPages)}
            title={`Đến trang cuối (Trang ${totalPages})`}
            className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40 cursor-pointer"
          >
            <span className="hidden sm:inline">Cuối</span>
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Right: Direct Jump-to-Page Input */}
      {totalPages > 1 && (
        <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Đến trang:
          </span>
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            aria-label="Nhập số trang muốn chuyển tới"
            className="w-16 h-8 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none tabular-nums"
          />
          <button
            type="submit"
            className="h-8 rounded-lg bg-slate-900 dark:bg-blue-700 px-2.5 text-[11px] font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-600 cursor-pointer"
          >
            Đi
          </button>
        </form>
      )}
    </div>
  );

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-slate-100">
            <BookOpen className="h-4 w-4 text-blue-600" />
            <span>
              Kho Đề Thi Chuẩn Hóa Toán Khai Sáng ({totalCatalogExams.toLocaleString("vi-VN")} Đề)
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Gồm {totalThptExams.toLocaleString("vi-VN")} đề THPT Quốc gia / Lớp 10–11–12 ·{" "}
            {totalDgnlExams.toLocaleString("vi-VN")} đề ĐGNL (ĐHQG TP.HCM, HSA) &amp; ĐGTD Bách Khoa
            — đồng bộ chuẩn 12 môn học
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
          <span>Tìm thấy: {totalMatched.toLocaleString("vi-VN")} đề</span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer font-sans"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Đặt lại lọc</span>
            </button>
          )}
        </div>
      </div>

      {/* Subject Quick-Select Strip with Accurate Counts */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SUBJECT_ORDER.map((subId) => {
          const count = subjectCounts[subId] || 0;
          if (subId !== "all" && count === 0) return null;
          const active = subjectFilter === subId;
          return (
            <button
              key={subId}
              type="button"
              onClick={() => {
                setSubjectFilter(subId);
                goToPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                active
                  ? "bg-blue-700 text-white shadow-xs"
                  : "border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400"
              }`}
            >
              <span>{SUBJECT_LABELS[subId] || subId}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active ? "text-blue-100" : "text-slate-400 dark:text-slate-400"
                }`}
              >
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + System + Year + Sort Filters */}
      <div className="grid gap-2.5 md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo tên đề, mã đề (0101, 0240), tỉnh/trường, HSA, V-ACT..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setDebouncedSearch("");
                setPage(1);
              }}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="md:col-span-3">
          <select
            value={systemFilter}
            onChange={(e) => {
              setSystemFilter(e.target.value as "all" | "thpt" | "dgnl");
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="all">
              Tất cả kỳ thi ({totalCatalogExams.toLocaleString("vi-VN")})
            </option>
            <option value="thpt">
              THPT Quốc gia &amp; HK ({totalThptExams.toLocaleString("vi-VN")})
            </option>
            <option value="dgnl">
              ĐGNL / ĐGTD ({totalDgnlExams.toLocaleString("vi-VN")})
            </option>
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="all">Tất cả năm</option>
            {availableYears.map((yr) => (
              <option key={yr} value={String(yr)}>
                Năm {yr}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={sortMode}
            onChange={(e) => {
              setSortMode(e.target.value as "default" | "newest" | "title");
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="default">Thứ tự kho đề</option>
            <option value="newest">Năm mới nhất</option>
            <option value="title">Tên đề A → Z</option>
          </select>
        </div>
      </div>

      {/* Top Quick-Jump Bar + Page Scrubber */}
      {totalMatched > 0 && renderPaginationBar(true)}

      {totalPages > 4 && (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3.5 py-2 text-[11px]">
          <span className="shrink-0 font-bold text-slate-600 dark:text-slate-300">
            Thanh trượt nhanh trang:
          </span>
          <input
            type="range"
            min={1}
            max={totalPages}
            value={safePage}
            onChange={(e) => goToPage(Number(e.target.value))}
            aria-label="Thanh trượt chuyển nhanh đến trang bất kỳ"
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <span className="shrink-0 font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
            {safePage}/{totalPages}
          </span>
        </div>
      )}

      {exportWarning && (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
          <span>{exportWarning}</span>
          <button
            type="button"
            onClick={() => setExportWarning(null)}
            className="hover:underline cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Results Grid */}
      {pageItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
          <div>
            Không tìm thấy đề thi nào phù hợp với bộ lọc hiện tại
            {searchQuery ? ` ("${searchQuery}")` : ""}.
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Xem lại toàn bộ kho đề</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pageItems.map((item) => {
            const exportPool = getExportQuestionsForSubject(item.subjectId);
            const readyCount = item.linkedQuestionCount > 0 ? item.linkedQuestionCount : exportPool.length;
            const isCopied = copiedSlug === item.slug;
            const isBusy = busyExamId === item.id;
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 hover:border-blue-400 transition space-y-2.5"
              >
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span
                      className={
                        item.system === "thpt"
                          ? "text-blue-700 dark:text-blue-400"
                          : "text-indigo-700 dark:text-indigo-400"
                      }
                    >
                      {item.system === "thpt" ? "THPT Quốc Gia" : "ĐGNL / ĐGTD"}
                    </span>
                    {" · "}
                    <span className="text-slate-800 dark:text-slate-200 font-bold">
                      {SUBJECT_LABELS[item.subjectId] || item.subjectId}
                    </span>
                    {item.year ? (
                      <>
                        {" · "}
                        <span className="font-mono tabular-nums">Năm {item.year}</span>
                      </>
                    ) : null}
                    {" · "}
                    <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {readyCount} câu sẵn sàng
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                    {item.title}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleLaunchItem(item)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                    <span>Luyện đề chuẩn</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleExportWord(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
                  >
                    <FileText className="h-3 w-3" />
                    <span>Word (.doc)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleExportPdf(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 dark:text-red-300 hover:bg-red-100 disabled:opacity-60 cursor-pointer"
                  >
                    <FileDown className="h-3 w-3" />
                    <span>In PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    title="Sao chép đường dẫn đề"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span className="text-emerald-700 dark:text-emerald-400">Đã chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Link đề</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Full Pagination Bar */}
      {totalPages > 1 && renderPaginationBar(false)}
    </div>
  );
};

export const ExamCatalogBrowser = ToanKhaiSangCatalogBrowser;
