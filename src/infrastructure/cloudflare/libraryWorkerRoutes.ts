/**
 * @tks/cloudflare — Standardized Library REST Gateway (D1 + KV + R2)
 * Handles /api/cf/library/* routes with parameterized SQL, RBAC ownership checks,
 * content_hash deduplication, N-N exam_question_links, and multi-format legacy ingestion.
 */

import {
  CANONICAL_SUBJECTS,
  TKS_LIBRARY_SCHEMA_VERSION,
  type CanonicalExamRecord,
  type CanonicalQuestionRecord,
  type ExamQuestionLinkRecord,
  type LegacyImportDefaults,
  type LegacyImportFormat,
  type LibraryApprovalStatus,
  type LibraryCatalogSummary,
  type LibraryImportBatchRecord,
  type LibraryQuestionFormat,
  type LibraryStatsSummary,
  type TksLibraryPackageV2,
} from "../../core/library-schema";
import {
  cleanLegacyMathText,
  computeContentFingerprint,
  computeExamPartSummary,
  gradeToSchoolStage,
  inferDifficulty,
  inferGradeNumber,
  inferPurposeCode,
  inferSubjectId,
  normalizeLegacyLibraryPayload,
  slugifyVietnamese,
} from "../../core/library-normalizer";
import type { DifficultyLevel, QuestionKind } from "../../modules/vinatest/vinatest-types";

export interface LibraryWorkerBindings {
  DB: {
    prepare(query: string): {
      bind(...values: unknown[]): {
        first<T = unknown>(colName?: string): Promise<T | null>;
        run<T = unknown>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }>;
        all<T = unknown>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }>;
      };
      first<T = unknown>(colName?: string): Promise<T | null>;
      run<T = unknown>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }>;
      all<T = unknown>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }>;
    };
    batch<T = unknown>(statements: unknown[]): Promise<Array<{ results: T[]; success: boolean; meta: Record<string, unknown> }>>;
  };
  KV: {
    get<T = unknown>(key: string, type: "json"): Promise<T | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    delete(key: string): Promise<void>;
  };
  R2: {
    put(
      key: string,
      value: string | ArrayBuffer,
      options?: { httpMetadata?: { contentType?: string } },
    ): Promise<unknown>;
  };
}

const LIB_VER_KEY = "kv:library:version";

async function getLibraryCacheVersion(kv: LibraryWorkerBindings["KV"]): Promise<string> {
  try {
    const v = await kv.get<number | string>(LIB_VER_KEY, "json");
    return v ? String(v) : "1";
  } catch {
    return "1";
  }
}

function bumpLibraryCacheVersion(
  ctx: { waitUntil(p: Promise<unknown>): void },
  kv: LibraryWorkerBindings["KV"],
  invalidateKvKeys: (ctx: { waitUntil(p: Promise<unknown>): void }, kv: LibraryWorkerBindings["KV"], keys: string[]) => void,
) {
  ctx.waitUntil(kv.put(LIB_VER_KEY, JSON.stringify(Date.now()), { expirationTtl: 86400 * 30 }).catch(() => undefined));
  invalidateKvKeys(ctx, kv, ["cache:snapshot", "cache:library:stats:v2"]);
}

let schemaMigratedInIsolate = false;

export async function ensureCanonicalLibrarySchema(db: LibraryWorkerBindings["DB"]): Promise<void> {
  if (schemaMigratedInIsolate) return;

  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS exam_question_links (
      exam_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 1,
      part_group INTEGER NOT NULL DEFAULT 1,
      points REAL NOT NULL DEFAULT 0.25,
      PRIMARY KEY (exam_id, question_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_exam_links_question ON exam_question_links(question_id)`,
    `CREATE TABLE IF NOT EXISTS library_import_batches (
      id TEXT PRIMARY KEY,
      source_format TEXT NOT NULL,
      source_name TEXT NOT NULL,
      imported_by_uid TEXT NOT NULL,
      imported_by_name TEXT NOT NULL,
      tenant_id TEXT NOT NULL DEFAULT 'tks-national',
      exams_added INTEGER NOT NULL DEFAULT 0,
      questions_added INTEGER NOT NULL DEFAULT 0,
      questions_skipped INTEGER NOT NULL DEFAULT 0,
      r2_archive_key TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
  ];

  for (const ddl of ddlStatements) {
    await db.prepare(ddl).run().catch(() => undefined);
  }

  // Safe idempotent column additions if upgrading an existing older D1 table
  const alterColumns = [
    "ALTER TABLE exams ADD COLUMN slug TEXT",
    "ALTER TABLE exams ADD COLUMN content_hash TEXT",
    "ALTER TABLE exams ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'",
    "ALTER TABLE exams ADD COLUMN author_uid TEXT NOT NULL DEFAULT 'system'",
    "ALTER TABLE exams ADD COLUMN author_name TEXT NOT NULL DEFAULT 'Thư viện Toán Khai Sáng'",
    "ALTER TABLE exams ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE exams ADD COLUMN stage TEXT NOT NULL DEFAULT 'high'",
    "ALTER TABLE exams ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'GDPT_2018'",
    "ALTER TABLE exams ADD COLUMN purpose_code TEXT NOT NULL DEFAULT 'OTHER'",
    "ALTER TABLE exams ADD COLUMN year INTEGER",
    "ALTER TABLE exams ADD COLUMN source_type TEXT NOT NULL DEFAULT 'legacy_import'",
    "ALTER TABLE exams ADD COLUMN part_counts_json TEXT NOT NULL DEFAULT '{\"mcq\":0,\"trueFalse\":0,\"shortAnswer\":0,\"essay\":0,\"total\":0}'",
    "ALTER TABLE exams ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE exams ADD COLUMN external_pdf_url TEXT",
    "ALTER TABLE exams ADD COLUMN external_word_url TEXT",
    "ALTER TABLE exams ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE exams ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE exams ADD COLUMN avg_score10 REAL",
    "ALTER TABLE exams ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE exams ADD COLUMN deleted_at TEXT",

    "ALTER TABLE questions ADD COLUMN content_hash TEXT",
    "ALTER TABLE questions ADD COLUMN legacy_id TEXT",
    "ALTER TABLE questions ADD COLUMN author_uid TEXT NOT NULL DEFAULT 'system'",
    "ALTER TABLE questions ADD COLUMN author_name TEXT NOT NULL DEFAULT 'Thư viện Toán Khai Sáng'",
    "ALTER TABLE questions ADD COLUMN parent_question_id TEXT",
    "ALTER TABLE questions ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'GDPT_2018'",
    "ALTER TABLE questions ADD COLUMN stage TEXT NOT NULL DEFAULT 'high'",
    "ALTER TABLE questions ADD COLUMN chapter TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE questions ADD COLUMN micro_skill TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE questions ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE questions ADD COLUMN question_type TEXT NOT NULL DEFAULT 'calculation'",
    "ALTER TABLE questions ADD COLUMN structured_explanation_json TEXT",
    "ALTER TABLE questions ADD COLUMN media_urls_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE questions ADD COLUMN year INTEGER",
    "ALTER TABLE questions ADD COLUMN source_label TEXT",
    "ALTER TABLE questions ADD COLUMN origin_source TEXT NOT NULL DEFAULT 'azota_seed'",
    "ALTER TABLE questions ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE questions ADD COLUMN usage_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE questions ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE questions ADD COLUMN deleted_at TEXT",
  ];

  for (const sql of alterColumns) {
    await db.prepare(sql).run().catch(() => undefined);
  }

  schemaMigratedInIsolate = true;
}

function safeParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapRowToCanonicalQuestion(row: Record<string, unknown>): CanonicalQuestionRecord {
  const format = (String(row.format || "mcq") as LibraryQuestionFormat) || "mcq";
  const parsedOpts = safeParse<unknown[]>(row.options_json, []);
  const grade = inferGradeNumber(row.grade, 12);
  return {
    id: String(row.id),
    schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
    contentHash: String(row.content_hash || computeContentFingerprint(String(row.content || row.id))),
    legacyId: row.legacy_id ? String(row.legacy_id) : undefined,
    tenantId: String(row.tenant_id || "tks-national"),
    visibilityScope: (row.visibility_scope as CanonicalQuestionRecord["visibilityScope"]) || "federated_global",
    approvalStatus: (row.approval_status as LibraryApprovalStatus) || "approved",
    authorUid: String(row.author_uid || "system"),
    authorName: String(row.author_name || "Thư viện Toán Khai Sáng"),
    parentQuestionId: row.parent_question_id ? String(row.parent_question_id) : undefined,
    curriculum: (row.curriculum as CanonicalQuestionRecord["curriculum"]) || "GDPT_2018",
    taxonomy: {
      stage: (row.stage as CanonicalQuestionRecord["taxonomy"]["stage"]) || gradeToSchoolStage(grade),
      grade,
      subjectId: String(row.subject_id || "math"),
      chapterTitle: String(row.chapter || "Tổng hợp"),
      topicTitle: String(row.topic || "Chuyên đề"),
      microSkill: String(row.micro_skill || ""),
      tags: safeParse<string[]>(row.tags_json, []),
    },
    format,
    questionType: (row.question_type as QuestionKind) || "calculation",
    difficulty: (row.difficulty as DifficultyLevel) || "thong_hieu",
    content: String(row.content || ""),
    options: format === "mcq" ? (parsedOpts as CanonicalQuestionRecord["options"]) : undefined,
    correctOptionId:
      format === "mcq" && ["A", "B", "C", "D"].includes(String(row.answer_key || "").toUpperCase())
        ? (String(row.answer_key).toUpperCase() as "A" | "B" | "C" | "D")
        : undefined,
    statements: format === "true_false" ? (parsedOpts as CanonicalQuestionRecord["statements"]) : undefined,
    shortAnswerValue: format === "short_answer" ? String(row.answer_key || "") : undefined,
    essayRubric: format === "essay" ? String(row.answer_key || "") : undefined,
    explanation: String(row.explanation || ""),
    structuredExplanation: safeParse<CanonicalQuestionRecord["structuredExplanation"]>(
      row.structured_explanation_json,
      undefined,
    ),
    mediaUrls: safeParse<string[]>(row.media_urls_json, []),
    year: typeof row.year === "number" ? row.year : undefined,
    sourceLabel: row.source_label ? String(row.source_label) : undefined,
    originSource: (row.origin_source as CanonicalQuestionRecord["originSource"]) || "vinatest",
    version: Number(row.version || 1),
    usageCount: Number(row.usage_count || 0),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

function mapRowToCanonicalExam(
  row: Record<string, unknown>,
  questionIds: string[] = [],
): CanonicalExamRecord {
  const grade = inferGradeNumber(row.grade, 12);
  const partSummary = safeParse<CanonicalExamRecord["partSummary"]>(row.part_counts_json, {
    mcq: Number(row.question_count || 0),
    trueFalse: 0,
    shortAnswer: 0,
    essay: 0,
    total: Number(row.question_count || 0),
  });
  return {
    id: String(row.id),
    slug: String(row.slug || slugifyVietnamese(String(row.title || row.id))),
    schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
    contentHash: String(row.content_hash || computeContentFingerprint(String(row.title || row.id))),
    tenantId: String(row.tenant_id || "tks-national"),
    visibilityScope: (row.visibility_scope as CanonicalExamRecord["visibilityScope"]) || "federated_global",
    approvalStatus: (row.approval_status as LibraryApprovalStatus) || "approved",
    authorUid: String(row.author_uid || "system"),
    authorName: String(row.author_name || "Thư viện Toán Khai Sáng"),
    title: String(row.title || "Đề thi Toán Khai Sáng"),
    description: String(row.description || row.purpose_label || ""),
    stage: (row.stage as CanonicalExamRecord["stage"]) || gradeToSchoolStage(grade),
    grade,
    subjectId: String(row.subject_id || "math"),
    curriculum: (row.curriculum as CanonicalExamRecord["curriculum"]) || "GDPT_2018",
    purposeCode: (row.purpose_code as CanonicalExamRecord["purposeCode"]) || inferPurposeCode(String(row.purpose_label || row.title || "")),
    purposeLabel: String(row.purpose_label || "Đề thi chuẩn hóa"),
    year: typeof row.year === "number" ? row.year : undefined,
    sourceType: (row.source_type as CanonicalExamRecord["sourceType"]) || "legacy_import",
    originSource: (row.origin_source as CanonicalExamRecord["originSource"]) || "azota",
    durationMinutes: Number(row.duration_minutes || 90),
    tags: safeParse<string[]>(row.tags_json, []),
    partSummary,
    questionIds,
    payloadR2Key: row.payload_r2_key ? String(row.payload_r2_key) : undefined,
    externalPdfUrl: row.external_pdf_url ? String(row.external_pdf_url) : undefined,
    externalWordUrl: row.external_word_url ? String(row.external_word_url) : undefined,
    version: Number(row.version || 1),
    attemptCount: Number(row.attempt_count || 0),
    avgScore10: typeof row.avg_score10 === "number" ? row.avg_score10 : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

export async function handleWorkerLibraryRoutes(params: {
  request: Request;
  pathname: string;
  url: URL;
  env: LibraryWorkerBindings;
  ctx: { waitUntil(p: Promise<unknown>): void };
  cors: Record<string, string>;
  user: { uid: string; email: string; name: string } | null;
  isAdmin: boolean;
  jsonResponse: (
    data: unknown,
    status: number,
    corsHeaders: Record<string, string>,
    extraHeaders?: Record<string, string>,
  ) => Response;
  invalidateKvKeys: (ctx: { waitUntil(p: Promise<unknown>): void }, kv: LibraryWorkerBindings["KV"], keys: string[]) => void;
}): Promise<Response | null> {
  const { request, pathname, url, env, ctx, cors, user, isAdmin, jsonResponse, invalidateKvKeys } = params;
  if (!pathname.startsWith("/api/cf/library")) return null;

  await ensureCanonicalLibrarySchema(env.DB);
  const viewerUid = user?.uid || "__anon__";
  const isPublicCacheable = !isAdmin && !user;
  const cacheVer = isPublicCacheable ? await getLibraryCacheVersion(env.KV) : "priv";

  // 1. GET /api/cf/library/stats
  if (request.method === "GET" && pathname === "/api/cf/library/stats") {
    const cacheKey = `cache:library:stats:v${cacheVer}`;
    if (isPublicCacheable) {
      const cached = await env.KV.get<LibraryStatsSummary>(cacheKey, "json");
      if (cached) {
        return jsonResponse({ ok: true, stats: cached }, 200, cors);
      }
    }

    const visFilter = isAdmin
      ? "deleted_at IS NULL"
      : "deleted_at IS NULL AND ((visibility_scope = 'federated_global' AND approval_status = 'approved') OR author_uid = ?)";
    const bindArgs = isAdmin ? [] : [viewerUid];

    const [examsTot, qTot, linkTot, batchTot, byGrade, bySub, byFmt, byDiff, byStatus, batches] =
      await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM exams WHERE ${visFilter}`).bind(...bindArgs).first<{ cnt: number }>(),
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM questions WHERE ${visFilter}`).bind(...bindArgs).first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM exam_question_links").first<{ cnt: number }>(),
        isAdmin
          ? env.DB.prepare("SELECT COUNT(*) AS cnt FROM library_import_batches").first<{ cnt: number }>()
          : Promise.resolve({ cnt: 0 }),
        env.DB.prepare(`SELECT grade, COUNT(*) AS cnt FROM questions WHERE ${visFilter} GROUP BY grade ORDER BY grade DESC`).bind(...bindArgs).all<{ grade: number; cnt: number }>(),
        env.DB.prepare(`SELECT subject_id, COUNT(*) AS cnt FROM questions WHERE ${visFilter} GROUP BY subject_id ORDER BY cnt DESC`).bind(...bindArgs).all<{ subject_id: string; cnt: number }>(),
        env.DB.prepare(`SELECT format, COUNT(*) AS cnt FROM questions WHERE ${visFilter} GROUP BY format`).bind(...bindArgs).all<{ format: string; cnt: number }>(),
        env.DB.prepare(`SELECT difficulty, COUNT(*) AS cnt FROM questions WHERE ${visFilter} GROUP BY difficulty`).bind(...bindArgs).all<{ difficulty: string; cnt: number }>(),
        env.DB.prepare(`SELECT approval_status AS status, COUNT(*) AS cnt FROM questions WHERE ${visFilter} GROUP BY approval_status`).bind(...bindArgs).all<{ status: string; cnt: number }>(),
        isAdmin
          ? env.DB.prepare("SELECT * FROM library_import_batches ORDER BY created_at DESC LIMIT 12").all<Record<string, unknown>>()
          : Promise.resolve({ results: [] as Record<string, unknown>[] }),
      ]);

    const subjectLabelMap = new Map(CANONICAL_SUBJECTS.map((s) => [s.id, s.label]));
    const stats: LibraryStatsSummary = {
      totalExams: examsTot?.cnt || 0,
      totalQuestions: qTot?.cnt || 0,
      totalLinks: linkTot?.cnt || 0,
      totalBatches: isAdmin ? batchTot?.cnt || 0 : 0,
      byGrade: (byGrade.results || []).map((r) => ({ grade: Number(r.grade || 12), count: Number(r.cnt || 0) })),
      bySubject: (bySub.results || []).map((r) => ({
        subjectId: r.subject_id,
        label: subjectLabelMap.get(r.subject_id) || r.subject_id,
        count: Number(r.cnt || 0),
      })),
      byFormat: (byFmt.results || []).map((r) => ({
        format: r.format as LibraryQuestionFormat,
        count: Number(r.cnt || 0),
      })),
      byDifficulty: (byDiff.results || []).map((r) => ({
        difficulty: r.difficulty as DifficultyLevel,
        count: Number(r.cnt || 0),
      })),
      byApprovalStatus: (byStatus.results || []).map((r) => ({
        status: (r.status || "approved") as LibraryApprovalStatus,
        count: Number(r.cnt || 0),
      })),
      recentBatches: isAdmin
        ? (batches.results || []).map((b) => ({
            id: String(b.id),
            sourceFormat: String(b.source_format) as LegacyImportFormat,
            sourceName: String(b.source_name),
            importedByUid: String(b.imported_by_uid),
            importedByName: String(b.imported_by_name),
            tenantId: String(b.tenant_id || "tks-national"),
            examsAdded: Number(b.exams_added || 0),
            questionsAdded: Number(b.questions_added || 0),
            questionsSkipped: Number(b.questions_skipped || 0),
            r2ArchiveKey: b.r2_archive_key ? String(b.r2_archive_key) : undefined,
            createdAt: String(b.created_at),
          }))
        : [],
    };

    if (!isAdmin && !user) {
      ctx.waitUntil(env.KV.put(cacheKey, JSON.stringify(stats), { expirationTtl: 60 }).catch(() => undefined));
    }
    return jsonResponse({ ok: true, stats }, 200, cors);
  }

  // 2. GET /api/cf/library/exams
  if (request.method === "GET" && pathname === "/api/cf/library/exams") {
    const q = (url.searchParams.get("q") || "").trim();
    const grade = url.searchParams.get("grade") || "all";
    const subjectId = url.searchParams.get("subjectId") || "all";
    const purposeCode = url.searchParams.get("purposeCode") || "all";
    const approvalStatus = url.searchParams.get("approvalStatus") || "all";
    const systemFilter = url.searchParams.get("system") || "all";
    const yearFilter = url.searchParams.get("year") || "all";
    const sortMode = url.searchParams.get("sort") || "default";
    const includeSummary = url.searchParams.get("includeSummary") === "1";
    const mineOnly = url.searchParams.get("mine") === "1";
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "12", 10) || 12));
    const offset = (page - 1) * limit;

    const examsCacheKey = `cache:library:exams:v${cacheVer}:${url.searchParams.toString()}`;
    if (isPublicCacheable && !mineOnly) {
      const cached = await env.KV.get<Record<string, unknown>>(examsCacheKey, "json");
      if (cached) {
        return jsonResponse(cached, 200, cors);
      }
    }

    const baseWhere: string[] = ["deleted_at IS NULL"];
    const baseBinds: unknown[] = [];

    if (mineOnly && user) {
      baseWhere.push("author_uid = ?");
      baseBinds.push(user.uid);
    } else if (!isAdmin) {
      baseWhere.push("((visibility_scope = 'federated_global' AND approval_status = 'approved') OR author_uid = ?)");
      baseBinds.push(viewerUid);
    }

    const where: string[] = [...baseWhere];
    const binds: unknown[] = [...baseBinds];

    if (grade !== "all") {
      where.push("grade = ?");
      binds.push(Number.parseInt(grade, 10));
    }
    if (subjectId !== "all") {
      where.push("subject_id = ?");
      binds.push(subjectId);
    }
    if (purposeCode !== "all") {
      where.push("purpose_code = ?");
      binds.push(purposeCode);
    }
    if (approvalStatus !== "all") {
      where.push("approval_status = ?");
      binds.push(approvalStatus);
    }
    if (systemFilter === "dgnl") {
      where.push("(purpose_code = 'DGNL' OR subject_id = 'dgnl')");
    } else if (systemFilter === "thpt") {
      where.push("(purpose_code != 'DGNL' AND subject_id != 'dgnl')");
    }
    if (yearFilter !== "all") {
      where.push("year = ?");
      binds.push(Number.parseInt(yearFilter, 10));
    }
    if (q) {
      where.push("(title LIKE ? OR slug LIKE ? OR purpose_label LIKE ? OR description LIKE ? OR author_name LIKE ?)");
      const pat = `%${q}%`;
      binds.push(pat, pat, pat, pat, pat);
    }

    const orderBy =
      sortMode === "newest"
        ? "COALESCE(year, 0) DESC, COALESCE(updated_at, created_at) DESC, id DESC"
        : sortMode === "title"
          ? "title ASC, id ASC"
          : "CASE WHEN question_count > 0 THEN 0 ELSE 1 END ASC, COALESCE(year, 0) DESC, COALESCE(updated_at, created_at) DESC, id DESC";

    const whereClause = where.join(" AND ");
    const [countRow, listRows] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM exams WHERE ${whereClause}`)
        .bind(...binds)
        .first<{ cnt: number }>(),
      env.DB.prepare(
        `SELECT * FROM exams WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
        .bind(...binds, limit, offset)
        .all<Record<string, unknown>>(),
    ]);

    let summary: LibraryCatalogSummary | undefined;
    if (includeSummary) {
      const baseSql = baseWhere.join(" AND ");
      const subWhere = [...baseWhere];
      const subBinds = [...baseBinds];
      if (systemFilter === "dgnl") {
        subWhere.push("(purpose_code = 'DGNL' OR subject_id = 'dgnl')");
      } else if (systemFilter === "thpt") {
        subWhere.push("(purpose_code != 'DGNL' AND subject_id != 'dgnl')");
      }
      if (yearFilter !== "all") {
        subWhere.push("year = ?");
        subBinds.push(Number.parseInt(yearFilter, 10));
      }
      const subSql = subWhere.join(" AND ");

      const [totRow, dgnlRow, yearsRes, bySubRes] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM exams WHERE ${baseSql}`).bind(...baseBinds).first<{ cnt: number }>(),
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM exams WHERE ${baseSql} AND (purpose_code = 'DGNL' OR subject_id = 'dgnl')`).bind(...baseBinds).first<{ cnt: number }>(),
        env.DB.prepare(`SELECT DISTINCT year FROM exams WHERE ${baseSql} AND year IS NOT NULL ORDER BY year DESC`).bind(...baseBinds).all<{ year: number }>(),
        env.DB.prepare(`SELECT subject_id, COUNT(*) AS cnt FROM exams WHERE ${subSql} GROUP BY subject_id`).bind(...subBinds).all<{ subject_id: string; cnt: number }>(),
      ]);
      const totalExamsAll = totRow?.cnt || 0;
      const totalDgnlExams = dgnlRow?.cnt || 0;
      const totalThptExams = Math.max(0, totalExamsAll - totalDgnlExams);
      const bySubject: Record<string, number> = { all: 0 };
      for (const r of bySubRes.results || []) {
        const cnt = Number(r.cnt || 0);
        bySubject[r.subject_id] = cnt;
        bySubject.all += cnt;
      }
      summary = {
        totalExams: totalExamsAll,
        totalThptExams,
        totalDgnlExams,
        availableYears: (yearsRes.results || []).map((y) => Number(y.year)).filter((y) => y > 0),
        bySubject,
      };
    }

    const payload = {
      ok: true,
      total: countRow?.cnt || 0,
      page,
      limit,
      exams: (listRows.results || []).map((r) => mapRowToCanonicalExam(r)),
      ...(summary ? { summary } : {}),
    };

    if (isPublicCacheable && !mineOnly) {
      ctx.waitUntil(env.KV.put(examsCacheKey, JSON.stringify(payload), { expirationTtl: 120 }).catch(() => undefined));
    }
    return jsonResponse(payload, 200, cors);
  }

  // 3. GET /api/cf/library/exams/:id
  if (request.method === "GET" && /^\/api\/cf\/library\/exams\/[^/]+$/.test(pathname)) {
    const examId = decodeURIComponent(pathname.slice("/api/cf/library/exams/".length));
    const examDetailCacheKey = `cache:library:exam:v${cacheVer}:${examId}`;
    if (isPublicCacheable) {
      const cached = await env.KV.get<Record<string, unknown>>(examDetailCacheKey, "json");
      if (cached) {
        return jsonResponse(cached, 200, cors);
      }
    }

    const examRow = await env.DB.prepare("SELECT * FROM exams WHERE id = ? AND deleted_at IS NULL")
      .bind(examId)
      .first<Record<string, unknown>>();

    if (!examRow) return jsonResponse({ error: "Không tìm thấy đề thi." }, 404, cors);
    const canView =
      isAdmin ||
      (examRow.visibility_scope === "federated_global" && examRow.approval_status === "approved") ||
      examRow.author_uid === viewerUid;
    if (!canView) return jsonResponse({ error: "Không có quyền truy cập đề thi này." }, 403, cors);

    const linkedRows = await env.DB.prepare(
      `SELECT q.* FROM questions q
       INNER JOIN exam_question_links l ON l.question_id = q.id
       WHERE l.exam_id = ? AND q.deleted_at IS NULL
       ORDER BY l.sort_order ASC`,
    )
      .bind(examId)
      .all<Record<string, unknown>>();

    let questionRows = linkedRows.results || [];
    if (questionRows.length === 0) {
      const fallbackRows = await env.DB.prepare(
        "SELECT * FROM questions WHERE exam_id = ? AND deleted_at IS NULL ORDER BY created_at ASC",
      )
        .bind(examId)
        .all<Record<string, unknown>>();
      questionRows = fallbackRows.results || [];
    }

    const questions = questionRows.map(mapRowToCanonicalQuestion);
    const exam = mapRowToCanonicalExam(
      examRow,
      questions.map((q) => q.id),
    );
    const detailPayload = { ok: true, exam, questions };
    if (isPublicCacheable) {
      ctx.waitUntil(env.KV.put(examDetailCacheKey, JSON.stringify(detailPayload), { expirationTtl: 300 }).catch(() => undefined));
    }
    return jsonResponse(detailPayload, 200, cors);
  }

  // 4. GET /api/cf/library/questions
  if (request.method === "GET" && pathname === "/api/cf/library/questions") {
    const q = (url.searchParams.get("q") || "").trim();
    const grade = url.searchParams.get("grade") || "all";
    const subjectId = url.searchParams.get("subjectId") || "all";
    const format = url.searchParams.get("format") || "all";
    const difficulty = url.searchParams.get("difficulty") || "all";
    const approvalStatus = url.searchParams.get("approvalStatus") || "all";
    const mineOnly = url.searchParams.get("mine") === "1";
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "15", 10) || 15));
    const offset = (page - 1) * limit;

    const qCacheKey = `cache:library:questions:v${cacheVer}:${url.searchParams.toString()}`;
    if (isPublicCacheable && !mineOnly) {
      const cached = await env.KV.get<Record<string, unknown>>(qCacheKey, "json");
      if (cached) {
        return jsonResponse(cached, 200, cors);
      }
    }

    const where: string[] = ["deleted_at IS NULL"];
    const binds: unknown[] = [];

    if (mineOnly && user) {
      where.push("author_uid = ?");
      binds.push(user.uid);
    } else if (!isAdmin) {
      where.push("((visibility_scope = 'federated_global' AND approval_status = 'approved') OR author_uid = ?)");
      binds.push(viewerUid);
    }

    if (grade !== "all") {
      where.push("grade = ?");
      binds.push(Number.parseInt(grade, 10));
    }
    if (subjectId !== "all") {
      where.push("subject_id = ?");
      binds.push(subjectId);
    }
    if (format !== "all") {
      where.push("format = ?");
      binds.push(format);
    }
    if (difficulty !== "all") {
      where.push("difficulty = ?");
      binds.push(difficulty);
    }
    if (approvalStatus !== "all") {
      where.push("approval_status = ?");
      binds.push(approvalStatus);
    }
    if (q) {
      where.push("(content LIKE ? OR chapter LIKE ? OR topic LIKE ? OR micro_skill LIKE ? OR author_name LIKE ?)");
      const pat = `%${q}%`;
      binds.push(pat, pat, pat, pat, pat);
    }

    const whereClause = where.join(" AND ");
    const [countRow, rows] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM questions WHERE ${whereClause}`)
        .bind(...binds)
        .first<{ cnt: number }>(),
      env.DB.prepare(
        `SELECT * FROM questions WHERE ${whereClause} ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`,
      )
        .bind(...binds, limit, offset)
        .all<Record<string, unknown>>(),
    ]);

    const qPayload = {
      ok: true,
      total: countRow?.cnt || 0,
      page,
      limit,
      questions: (rows.results || []).map(mapRowToCanonicalQuestion),
    };
    if (isPublicCacheable && !mineOnly) {
      ctx.waitUntil(env.KV.put(qCacheKey, JSON.stringify(qPayload), { expirationTtl: 120 }).catch(() => undefined));
    }
    return jsonResponse(qPayload, 200, cors);
  }

  // 5. GET /api/cf/library/export
  if (request.method === "GET" && pathname === "/api/cf/library/export") {
    const subjectId = url.searchParams.get("subjectId") || "all";
    const grade = url.searchParams.get("grade") || "all";

    const where: string[] = ["deleted_at IS NULL"];
    const binds: unknown[] = [];
    if (!isAdmin) {
      where.push("((visibility_scope = 'federated_global' AND approval_status = 'approved') OR author_uid = ?)");
      binds.push(viewerUid);
    }
    if (subjectId !== "all") {
      where.push("subject_id = ?");
      binds.push(subjectId);
    }
    if (grade !== "all") {
      where.push("grade = ?");
      binds.push(Number.parseInt(grade, 10));
    }

    const whereSql = where.join(" AND ");
    const [examRows, qRows, linkRows] = await Promise.all([
      env.DB.prepare(`SELECT * FROM exams WHERE ${whereSql} ORDER BY created_at DESC LIMIT 200`).bind(...binds).all<Record<string, unknown>>(),
      env.DB.prepare(`SELECT * FROM questions WHERE ${whereSql} ORDER BY created_at DESC LIMIT 1000`).bind(...binds).all<Record<string, unknown>>(),
      env.DB.prepare("SELECT * FROM exam_question_links LIMIT 2000").all<Record<string, unknown>>(),
    ]);

    const visibleExamIds = new Set((examRows.results || []).map((r) => String(r.id)));
    const visibleQuestionIds = new Set((qRows.results || []).map((r) => String(r.id)));
    const linksByExam = new Map<string, string[]>();
    const links: ExamQuestionLinkRecord[] = [];
    for (const l of linkRows.results || []) {
      const exId = String(l.exam_id);
      const qId = String(l.question_id);
      if (!visibleExamIds.has(exId) || !visibleQuestionIds.has(qId)) continue;
      if (!linksByExam.has(exId)) linksByExam.set(exId, []);
      linksByExam.get(exId)!.push(qId);
      links.push({
        examId: exId,
        questionId: qId,
        sortOrder: Number(l.sort_order || 1),
        partGroup: (Number(l.part_group || 1) as 1 | 2 | 3 | 4) || 1,
        points: Number(l.points || 0.25),
      });
    }

    const pkg: TksLibraryPackageV2 = {
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      tenantId: "tks-national",
      sourceName: "Toán Khai Sáng Canonical Export",
      exams: (examRows.results || []).map((r) => mapRowToCanonicalExam(r, linksByExam.get(String(r.id)) || [])),
      questions: (qRows.results || []).map(mapRowToCanonicalQuestion),
      links,
    };

    return jsonResponse(pkg, 200, cors, {
      "Content-Disposition": 'attachment; filename="toankhaisang-library-v2.json"',
    });
  }

  // 6. POST /api/cf/library/import (Preview + Commit Legacy Exam/Question Ingestion)
  if (request.method === "POST" && pathname === "/api/cf/library/import") {
    if (!user && !isAdmin) {
      return jsonResponse({ error: "Yêu cầu đăng nhập Giáo viên hoặc Quản trị để nạp dữ liệu thư viện." }, 401, cors);
    }
    const body = (await request.json()) as {
      format?: LegacyImportFormat;
      rawPayload?: unknown;
      defaults?: LegacyImportDefaults;
      mode?: "preview" | "commit";
      archiveToR2?: boolean;
    };
    if (body.rawPayload === undefined || body.rawPayload === null) {
      return jsonResponse({ error: "Thiếu dữ liệu đầu vào (rawPayload)." }, 400, cors);
    }

    const defaults: LegacyImportDefaults = {
      ...(body.defaults || {}),
      tenantId: body.defaults?.tenantId || "tks-national",
      authorUid: user?.uid || (isAdmin ? "admin" : "teacher"),
      authorName: body.defaults?.authorName || user?.name || "Giáo viên Khai Sáng",
      approvalStatus: isAdmin ? body.defaults?.approvalStatus || "approved" : "draft",
      visibilityScope:
        isAdmin
          ? body.defaults?.visibilityScope || "federated_global"
          : body.defaults?.visibilityScope === "private_draft"
            ? "private_draft"
            : "federated_global",
    };

    const preview = normalizeLegacyLibraryPayload(
      body.rawPayload,
      defaults,
      body.format || "auto",
    );

    // Check which content hashes already exist in D1
    const hashes = preview.package.questions.map((q) => q.contentHash);
    const existingByHash = new Map<string, string>();
    for (let i = 0; i < hashes.length; i += 40) {
      const chunk = hashes.slice(i, i + 40);
      if (chunk.length === 0) continue;
      const placeholders = chunk.map(() => "?").join(",");
      const found = await env.DB.prepare(
        `SELECT id, content_hash FROM questions WHERE content_hash IN (${placeholders}) AND deleted_at IS NULL`,
      )
        .bind(...chunk)
        .all<{ id: string; content_hash: string }>();
      for (const r of found.results || []) {
        if (r.content_hash) existingByHash.set(r.content_hash, r.id);
      }
    }

    if (body.mode !== "commit") {
      return jsonResponse(
        {
          ok: true,
          mode: "preview",
          detectedFormat: preview.detectedFormat,
          diagnostics: {
            ...preview.diagnostics,
            alreadyInDatabase: existingByHash.size,
            netNewQuestions: Math.max(0, preview.package.questions.length - existingByHash.size),
          },
          package: preview.package,
        },
        200,
        cors,
      );
    }

    // Commit to D1 (+ optional R2 raw backup)
    const batchId = `imp-${crypto.randomUUID().slice(0, 12)}`;
    let r2ArchiveKey: string | undefined;
    if (body.archiveToR2 !== false) {
      r2ArchiveKey = `library/imports/${batchId}.json`;
      await env.R2.put(
        r2ArchiveKey,
        JSON.stringify({
          batchId,
          importedAt: new Date().toISOString(),
          detectedFormat: preview.detectedFormat,
          package: preview.package,
        }),
        { httpMetadata: { contentType: "application/json" } },
      ).catch(() => {
        r2ArchiveKey = undefined;
      });
    }

    const statements: unknown[] = [];
    const hashToFinalQuestionId = new Map<string, string>();
    let questionsAdded = 0;
    let questionsSkipped = 0;

    for (const q of preview.package.questions) {
      const existingId = existingByHash.get(q.contentHash);
      if (existingId) {
        hashToFinalQuestionId.set(q.id, existingId);
        questionsSkipped++;
        continue;
      }
      hashToFinalQuestionId.set(q.id, q.id);
      questionsAdded++;
      const optionsOrStmts = q.format === "true_false" ? q.statements || [] : q.options || [];
      const answerKey =
        q.format === "mcq"
          ? q.correctOptionId || "A"
          : q.format === "short_answer"
            ? q.shortAnswerValue || ""
            : q.format === "essay"
              ? q.essayRubric || ""
              : "TF";
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO questions (
            id, exam_id, content_hash, legacy_id, tenant_id, visibility_scope, approval_status,
            author_uid, author_name, curriculum, stage, grade, subject_id, chapter, topic, micro_skill,
            tags_json, format, question_type, difficulty, content, options_json, answer_key, explanation,
            structured_explanation_json, media_urls_json, year, source_label, origin_source, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          q.id,
          preview.package.exams[0]?.id || null,
          q.contentHash,
          q.legacyId || q.id,
          q.tenantId,
          q.visibilityScope,
          q.approvalStatus,
          q.authorUid,
          q.authorName,
          q.curriculum,
          q.taxonomy.stage,
          q.taxonomy.grade,
          q.taxonomy.subjectId,
          q.taxonomy.chapterTitle,
          q.taxonomy.topicTitle,
          q.taxonomy.microSkill,
          JSON.stringify(q.taxonomy.tags),
          q.format,
          q.questionType,
          q.difficulty,
          q.content,
          JSON.stringify(optionsOrStmts),
          answerKey,
          q.explanation,
          q.structuredExplanation ? JSON.stringify(q.structuredExplanation) : null,
          JSON.stringify(q.mediaUrls),
          q.year ?? null,
          q.sourceLabel || null,
          q.originSource,
          q.version,
          q.createdAt,
          q.updatedAt,
        ),
      );
    }

    // Check existing exams in D1 by id or content_hash for 100% idempotent ingestion
    const existingExamIds = new Set<string>();
    const existingExamHashes = new Set<string>();
    const examIdsToCheck = preview.package.exams.map((ex) => ex.id);
    const examHashesToCheck = preview.package.exams.map((ex) => ex.contentHash);
    for (let i = 0; i < examIdsToCheck.length; i += 40) {
      const idChunk = examIdsToCheck.slice(i, i + 40);
      if (idChunk.length === 0) continue;
      const placeholders = idChunk.map(() => "?").join(",");
      const foundEx = await env.DB.prepare(
        `SELECT id, content_hash FROM exams WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      )
        .bind(...idChunk)
        .all<{ id: string; content_hash: string | null }>();
      for (const r of foundEx.results || []) {
        existingExamIds.add(r.id);
        if (r.content_hash) existingExamHashes.add(r.content_hash);
      }
    }
    for (let i = 0; i < examHashesToCheck.length; i += 40) {
      const hashChunk = examHashesToCheck.slice(i, i + 40);
      if (hashChunk.length === 0) continue;
      const placeholders = hashChunk.map(() => "?").join(",");
      const foundEx = await env.DB.prepare(
        `SELECT id, content_hash FROM exams WHERE content_hash IN (${placeholders}) AND deleted_at IS NULL`,
      )
        .bind(...hashChunk)
        .all<{ id: string; content_hash: string | null }>();
      for (const r of foundEx.results || []) {
        existingExamIds.add(r.id);
        if (r.content_hash) existingExamHashes.add(r.content_hash);
      }
    }

    let examsAdded = 0;
    let examsSkipped = 0;
    for (const ex of preview.package.exams) {
      if (existingExamIds.has(ex.id) || existingExamHashes.has(ex.contentHash)) {
        examsSkipped++;
        continue;
      }
      existingExamIds.add(ex.id);
      existingExamHashes.add(ex.contentHash);
      examsAdded++;
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO exams (
            id, slug, content_hash, tenant_id, visibility_scope, approval_status,
            author_uid, author_name, title, description, stage, grade, subject_id, curriculum,
            purpose_code, purpose_label, year, source_type, origin_source, duration_minutes,
            question_count, part_counts_json, tags_json, payload_r2_key, external_pdf_url, external_word_url,
            version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          ex.id,
          ex.slug,
          ex.contentHash,
          ex.tenantId,
          ex.visibilityScope,
          ex.approvalStatus,
          ex.authorUid,
          ex.authorName,
          ex.title,
          ex.description,
          ex.stage,
          ex.grade,
          ex.subjectId,
          ex.curriculum,
          ex.purposeCode,
          ex.purposeLabel,
          ex.year ?? null,
          ex.sourceType,
          ex.originSource,
          ex.durationMinutes,
          ex.partSummary.total,
          JSON.stringify(ex.partSummary),
          JSON.stringify(ex.tags),
          r2ArchiveKey || null,
          ex.externalPdfUrl || null,
          ex.externalWordUrl || null,
          ex.version,
          ex.createdAt,
          ex.updatedAt,
        ),
      );
    }

    for (const link of preview.package.links) {
      const resolvedQId = hashToFinalQuestionId.get(link.questionId) || link.questionId;
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO exam_question_links (exam_id, question_id, sort_order, part_group, points)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(link.examId, resolvedQId, link.sortOrder, link.partGroup, link.points),
      );
    }

    statements.push(
      env.DB.prepare(
        `INSERT INTO library_import_batches (
          id, source_format, source_name, imported_by_uid, imported_by_name, tenant_id,
          exams_added, questions_added, questions_skipped, r2_archive_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        batchId,
        preview.detectedFormat,
        preview.package.sourceName,
        defaults.authorUid || "teacher",
        defaults.authorName || "Giáo viên",
        defaults.tenantId || "tks-national",
        examsAdded,
        questionsAdded,
        questionsSkipped,
        r2ArchiveKey || null,
      ),
    );

    for (let i = 0; i < statements.length; i += 40) {
      await env.DB.batch(statements.slice(i, i + 40));
    }

    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse(
      {
        ok: true,
        mode: "commit",
        batchId,
        detectedFormat: preview.detectedFormat,
        examsAdded,
        examsSkipped,
        questionsAdded,
        questionsSkipped,
        r2ArchiveKey,
      },
      201,
      cors,
    );
  }

  // 7. POST /api/cf/library/questions (Create or Remix Question)
  if (request.method === "POST" && pathname === "/api/cf/library/questions") {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const body = (await request.json()) as Partial<CanonicalQuestionRecord>;
    const content = cleanLegacyMathText(body.content);
    if (!content) return jsonResponse({ error: "Thiếu nội dung câu hỏi." }, 400, cors);

    const now = new Date().toISOString();
    const id = body.id || `q-${crypto.randomUUID().slice(0, 12)}`;
    const grade = inferGradeNumber(body.taxonomy?.grade, 12);
    const subjectId = inferSubjectId(body.taxonomy?.subjectId, "math");
    const format: LibraryQuestionFormat = body.format || "mcq";
    const contentHash = computeContentFingerprint(`${subjectId}::${format}::${content}`);
    const authorUid = user?.uid || "admin";
    const authorName = body.authorName || user?.name || "Giáo viên Khai Sáng";
    const approvalStatus: LibraryApprovalStatus = isAdmin
      ? body.approvalStatus || "approved"
      : body.approvalStatus === "pending_review"
        ? "pending_review"
        : "draft";
    const optionsOrStmts = format === "true_false" ? body.statements || [] : body.options || [];
    const answerKey =
      format === "mcq"
        ? body.correctOptionId || "A"
        : format === "short_answer"
          ? body.shortAnswerValue || ""
          : format === "essay"
            ? body.essayRubric || ""
            : "TF";

    await env.DB.prepare(
      `INSERT INTO questions (
        id, content_hash, tenant_id, visibility_scope, approval_status, author_uid, author_name,
        parent_question_id, curriculum, stage, grade, subject_id, chapter, topic, micro_skill,
        tags_json, format, question_type, difficulty, content, options_json, answer_key, explanation,
        structured_explanation_json, media_urls_json, year, source_label, origin_source, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
      .bind(
        id,
        contentHash,
        body.tenantId || "tks-national",
        body.visibilityScope || "federated_global",
        approvalStatus,
        authorUid,
        authorName,
        body.parentQuestionId || null,
        body.curriculum || "GDPT_2018",
        gradeToSchoolStage(grade),
        grade,
        subjectId,
        body.taxonomy?.chapterTitle || "Tổng hợp",
        body.taxonomy?.topicTitle || "Chuyên đề",
        body.taxonomy?.microSkill || "",
        JSON.stringify(body.taxonomy?.tags || []),
        format,
        body.questionType || "calculation",
        inferDifficulty(body.difficulty),
        content,
        JSON.stringify(optionsOrStmts),
        answerKey,
        cleanLegacyMathText(body.explanation),
        body.structuredExplanation ? JSON.stringify(body.structuredExplanation) : null,
        JSON.stringify(body.mediaUrls || []),
        body.year ?? null,
        body.sourceLabel || null,
        body.originSource || "manual",
        now,
        now,
      )
      .run();

    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, contentHash }, 201, cors);
  }

  // 8. PUT /api/cf/library/questions/:id
  if (request.method === "PUT" && /^\/api\/cf\/library\/questions\/[^/]+$/.test(pathname)) {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const id = decodeURIComponent(pathname.slice("/api/cf/library/questions/".length));
    const existing = await env.DB.prepare("SELECT * FROM questions WHERE id = ? AND deleted_at IS NULL")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return jsonResponse({ error: "Không tìm thấy câu hỏi." }, 404, cors);
    if (!isAdmin && existing.author_uid !== user?.uid) {
      return jsonResponse({ error: "Chỉ tác giả hoặc Quản trị viên mới được cập nhật câu hỏi này." }, 403, cors);
    }

    const body = (await request.json()) as Partial<CanonicalQuestionRecord>;
    const now = new Date().toISOString();
    const format: LibraryQuestionFormat = (body.format || existing.format || "mcq") as LibraryQuestionFormat;
    const content = body.content !== undefined ? cleanLegacyMathText(body.content) : String(existing.content);
    const grade = body.taxonomy?.grade !== undefined ? inferGradeNumber(body.taxonomy.grade, 12) : Number(existing.grade || 12);
    const subjectId = body.taxonomy?.subjectId ? inferSubjectId(body.taxonomy.subjectId, "math") : String(existing.subject_id || "math");
    const nextApproval =
      isAdmin && body.approvalStatus
        ? body.approvalStatus
        : body.approvalStatus === "pending_review" || body.approvalStatus === "draft"
          ? body.approvalStatus
          : String(existing.approval_status || "draft");
    const optionsOrStmts =
      format === "true_false"
        ? body.statements || safeParse(existing.options_json, [])
        : body.options || safeParse(existing.options_json, []);
    const answerKey =
      format === "mcq"
        ? body.correctOptionId || String(existing.answer_key || "A")
        : format === "short_answer"
          ? body.shortAnswerValue ?? String(existing.answer_key || "")
          : String(existing.answer_key || "");

    await env.DB.prepare(
      `UPDATE questions SET
        grade = ?, stage = ?, subject_id = ?, chapter = ?, topic = ?, micro_skill = ?,
        format = ?, difficulty = ?, content = ?, options_json = ?, answer_key = ?,
        explanation = ?, approval_status = ?, visibility_scope = ?,
        content_hash = ?, version = COALESCE(version, 1) + 1, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        grade,
        gradeToSchoolStage(grade),
        subjectId,
        body.taxonomy?.chapterTitle ?? existing.chapter ?? "",
        body.taxonomy?.topicTitle ?? existing.topic ?? "",
        body.taxonomy?.microSkill ?? existing.micro_skill ?? "",
        format,
        body.difficulty || existing.difficulty || "thong_hieu",
        content,
        JSON.stringify(optionsOrStmts),
        answerKey,
        body.explanation !== undefined ? cleanLegacyMathText(body.explanation) : existing.explanation,
        nextApproval,
        body.visibilityScope || existing.visibility_scope || "federated_global",
        computeContentFingerprint(`${subjectId}::${format}::${content}`),
        now,
        id,
      )
      .run();

    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, updatedAt: now }, 200, cors);
  }

  // 9. DELETE /api/cf/library/questions/:id (Soft-delete)
  if (request.method === "DELETE" && /^\/api\/cf\/library\/questions\/[^/]+$/.test(pathname)) {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const id = decodeURIComponent(pathname.slice("/api/cf/library/questions/".length));
    const existing = await env.DB.prepare("SELECT author_uid FROM questions WHERE id = ? AND deleted_at IS NULL")
      .bind(id)
      .first<{ author_uid: string }>();
    if (!existing) return jsonResponse({ error: "Không tìm thấy câu hỏi." }, 404, cors);
    if (!isAdmin && existing.author_uid !== user?.uid) {
      return jsonResponse({ error: "Chỉ tác giả hoặc Quản trị viên mới được xóa câu hỏi này." }, 403, cors);
    }

    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE questions SET deleted_at = ?, updated_at = ? WHERE id = ?")
      .bind(now, now, id)
      .run();
    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, deletedAt: now }, 200, cors);
  }

  // 10. POST /api/cf/library/exams (Create Exam + N-N Question Links)
  if (request.method === "POST" && pathname === "/api/cf/library/exams") {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const body = (await request.json()) as Partial<CanonicalExamRecord>;
    const title = cleanLegacyMathText(body.title);
    if (!title) return jsonResponse({ error: "Thiếu tiêu đề đề thi." }, 400, cors);

    const now = new Date().toISOString();
    const id = body.id || `ex-${crypto.randomUUID().slice(0, 12)}`;
    const grade = inferGradeNumber(body.grade, 12);
    const subjectId = inferSubjectId(body.subjectId, "math");
    const questionIds = Array.isArray(body.questionIds) ? body.questionIds : [];
    const partSummary = body.partSummary || computeExamPartSummary([]);
    const contentHash = computeContentFingerprint(`${title}|${grade}|${questionIds.join(",")}`);

    await env.DB.prepare(
      `INSERT INTO exams (
        id, slug, content_hash, tenant_id, visibility_scope, approval_status,
        author_uid, author_name, title, description, stage, grade, subject_id, curriculum,
        purpose_code, purpose_label, year, source_type, origin_source, duration_minutes,
        question_count, part_counts_json, tags_json, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
      .bind(
        id,
        slugifyVietnamese(title) || id,
        contentHash,
        body.tenantId || "tks-national",
        body.visibilityScope || "federated_global",
        isAdmin ? body.approvalStatus || "approved" : "draft",
        user?.uid || "admin",
        body.authorName || user?.name || "Giáo viên Khai Sáng",
        title,
        cleanLegacyMathText(body.description),
        gradeToSchoolStage(grade),
        grade,
        subjectId,
        body.curriculum || "GDPT_2018",
        body.purposeCode || inferPurposeCode(title),
        body.purposeLabel || "Đề thi chuẩn hóa",
        body.year ?? null,
        body.sourceType || "teacher_custom",
        body.originSource || "manual",
        Number(body.durationMinutes || 90),
        questionIds.length || partSummary.total,
        JSON.stringify({ ...partSummary, total: questionIds.length || partSummary.total }),
        JSON.stringify(body.tags || [subjectId, `lop-${grade}`]),
        now,
        now,
      )
      .run();

    if (questionIds.length > 0) {
      const linkStmts = questionIds.map((qid, idx) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO exam_question_links (exam_id, question_id, sort_order, part_group, points) VALUES (?, ?, ?, 1, 0.25)",
        ).bind(id, qid, idx + 1),
      );
      for (let i = 0; i < linkStmts.length; i += 40) {
        await env.DB.batch(linkStmts.slice(i, i + 40));
      }
    }

    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, contentHash }, 201, cors);
  }

  // 10b. PUT /api/cf/library/exams/:id (Update Exam Metadata & Optional Question Links)
  if (request.method === "PUT" && /^\/api\/cf\/library\/exams\/[^/]+$/.test(pathname)) {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const id = decodeURIComponent(pathname.slice("/api/cf/library/exams/".length));
    const existing = await env.DB.prepare("SELECT * FROM exams WHERE id = ? AND deleted_at IS NULL")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return jsonResponse({ error: "Không tìm thấy đề thi." }, 404, cors);
    if (!isAdmin && existing.author_uid !== user?.uid) {
      return jsonResponse({ error: "Chỉ tác giả hoặc Quản trị viên mới được chỉnh sửa đề thi này." }, 403, cors);
    }

    const body = (await request.json()) as Partial<CanonicalExamRecord>;
    const now = new Date().toISOString();
    const title = body.title !== undefined ? cleanLegacyMathText(body.title) : String(existing.title || "");
    if (!title) return jsonResponse({ error: "Tiêu đề đề thi không được để trống." }, 400, cors);

    const grade = body.grade !== undefined ? inferGradeNumber(body.grade, 12) : Number(existing.grade || 12);
    const subjectId = body.subjectId ? inferSubjectId(body.subjectId, "math") : String(existing.subject_id || "math");
    const description = body.description !== undefined ? cleanLegacyMathText(body.description) : String(existing.description || "");
    const durationMinutes = body.durationMinutes !== undefined ? Math.max(5, Math.min(300, Number(body.durationMinutes) || 90)) : Number(existing.duration_minutes || 90);
    const purposeCode = body.purposeCode || String(existing.purpose_code || inferPurposeCode(title));
    const purposeLabel = body.purposeLabel !== undefined ? cleanLegacyMathText(body.purposeLabel) : String(existing.purpose_label || "Đề thi chuẩn hóa");
    const visibilityScope = body.visibilityScope || String(existing.visibility_scope || "federated_global");
    const nextApproval =
      isAdmin && body.approvalStatus
        ? body.approvalStatus
        : body.approvalStatus === "pending_review" || body.approvalStatus === "draft"
          ? body.approvalStatus
          : String(existing.approval_status || "draft");
    const tags = Array.isArray(body.tags) ? body.tags.slice(0, 20) : safeParse<string[]>(existing.tags_json, [subjectId, `lop-${grade}`]);
    const hasQuestionIds = Array.isArray(body.questionIds);
    const nextQuestionCount = hasQuestionIds ? body.questionIds!.length : Number(existing.question_count || 0);
    const nextPartSummary = safeParse(existing.part_counts_json, computeExamPartSummary([]));
    nextPartSummary.total = nextQuestionCount;
    const contentHash = computeContentFingerprint(`${title}|${grade}|${subjectId}|${nextQuestionCount}`);

    await env.DB.prepare(
      `UPDATE exams SET
        slug = ?, title = ?, description = ?, stage = ?, grade = ?, subject_id = ?,
        purpose_code = ?, purpose_label = ?, duration_minutes = ?, question_count = ?,
        part_counts_json = ?, tags_json = ?, visibility_scope = ?, approval_status = ?,
        content_hash = ?, version = COALESCE(version, 1) + 1, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        slugifyVietnamese(title) || String(existing.slug || id),
        title,
        description,
        gradeToSchoolStage(grade),
        grade,
        subjectId,
        purposeCode,
        purposeLabel,
        durationMinutes,
        nextQuestionCount,
        JSON.stringify(nextPartSummary),
        JSON.stringify(tags),
        visibilityScope,
        nextApproval,
        contentHash,
        now,
        id,
      )
      .run();

    if (hasQuestionIds) {
      await env.DB.prepare("DELETE FROM exam_question_links WHERE exam_id = ?").bind(id).run();
      const linkStmts = body.questionIds!.map((qid, idx) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO exam_question_links (exam_id, question_id, sort_order, part_group, points) VALUES (?, ?, ?, 1, 0.25)",
        ).bind(id, qid, idx + 1),
      );
      for (let i = 0; i < linkStmts.length; i += 40) {
        await env.DB.batch(linkStmts.slice(i, i + 40));
      }
    }

    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, updatedAt: now }, 200, cors);
  }

  // 11. DELETE /api/cf/library/exams/:id
  if (request.method === "DELETE" && /^\/api\/cf\/library\/exams\/[^/]+$/.test(pathname)) {
    if (!user && !isAdmin) return jsonResponse({ error: "Yêu cầu đăng nhập." }, 401, cors);
    const id = decodeURIComponent(pathname.slice("/api/cf/library/exams/".length));
    const existing = await env.DB.prepare("SELECT author_uid FROM exams WHERE id = ? AND deleted_at IS NULL")
      .bind(id)
      .first<{ author_uid: string }>();
    if (!existing) return jsonResponse({ error: "Không tìm thấy đề thi." }, 404, cors);
    if (!isAdmin && existing.author_uid !== user?.uid) {
      return jsonResponse({ error: "Chỉ tác giả hoặc Quản trị viên mới được xóa đề thi này." }, 403, cors);
    }
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE exams SET deleted_at = ?, updated_at = ? WHERE id = ?")
      .bind(now, now, id)
      .run();
    bumpLibraryCacheVersion(ctx, env.KV, invalidateKvKeys);
    return jsonResponse({ ok: true, id, deletedAt: now }, 200, cors);
  }

  return null;
}
