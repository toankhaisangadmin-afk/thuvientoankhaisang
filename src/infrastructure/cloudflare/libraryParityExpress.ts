/**
 * Local Node Express Parity Handlers for Standardized Library (`/api/cf/library/*`)
 * Mirrors `libraryWorkerRoutes.ts` 1:1 against local JSON store + seed bootstrapping.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Express, Request } from "express";
import {
  CANONICAL_SUBJECTS,
  TKS_LIBRARY_SCHEMA_VERSION,
  type CanonicalExamRecord,
  type CanonicalQuestionRecord,
  type ExamQuestionLinkRecord,
  type LegacyImportDefaults,
  type LegacyImportFormat,
  type LibraryApprovalStatus,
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
import type { DifficultyLevel } from "../../modules/vinatest/vinatest-types";

export interface ParityLibraryStore {
  exams: CanonicalExamRecord[];
  questions: CanonicalQuestionRecord[];
  links: ExamQuestionLinkRecord[];
  batches: LibraryImportBatchRecord[];
  bootstrapped?: boolean;
}

export function registerParityLibraryRoutes(params: {
  app: Express;
  rootDir: string;
  getStore: () => ParityLibraryStore;
  saveStore: () => void;
  verifyUser: (authHeader?: string) => Promise<{ uid: string; email: string; emailVerified: boolean; name: string } | null>;
  isAdminTokenOrUser: (req: Request, user: { email: string; emailVerified: boolean } | null) => boolean;
}): void {
  const { app, rootDir, getStore, saveStore, verifyUser, isAdminTokenOrUser } = params;

  const ensureBootstrapped = (): ParityLibraryStore => {
    const store = getStore();
    if (store.bootstrapped && (store.exams.length > 0 || store.questions.length > 0)) {
      return store;
    }

    const hashSet = new Set(store.questions.map((q) => q.contentHash));
    const examIdSet = new Set(store.exams.map((e) => e.id));
    const linkKeySet = new Set(store.links.map((l) => `${l.examId}::${l.questionId}`));

    const ingestFile = (relPath: string, format: LegacyImportFormat, sourceName: string) => {
      const fullPath = path.resolve(rootDir, relPath);
      if (!fs.existsSync(fullPath)) return;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, "utf-8"));
        const res = normalizeLegacyLibraryPayload(
          parsed,
          {
            tenantId: "tks-national",
            visibilityScope: "federated_global",
            approvalStatus: "approved",
            authorUid: "system",
            authorName: "Thư viện Toán Khai Sáng",
            sourceName,
          },
          format,
        );
        for (const q of res.package.questions) {
          if (!hashSet.has(q.contentHash)) {
            hashSet.add(q.contentHash);
            store.questions.push(q);
          }
        }
        for (const ex of res.package.exams) {
          if (!examIdSet.has(ex.id)) {
            examIdSet.add(ex.id);
            store.exams.push(ex);
          }
        }
        for (const l of res.package.links) {
          const k = `${l.examId}::${l.questionId}`;
          if (!linkKeySet.has(k)) {
            linkKeySet.add(k);
            store.links.push(l);
          }
        }
      } catch {
        // Ignore broken seed
      }
    };

    ingestFile("src/modules/azota-lms/azota-seed-data.json", "azota_json", "Eureka LMS Seed");
    ingestFile("src/modules/vinatest/vinatest-seed-data.json", "vinatest_json", "Ngân hàng Câu hỏi Toán Khai Sáng");
    ingestFile("src/modules/vinatest/exam-catalog-2067.json", "catalog_2067_json", "Danh mục 2.067 đề thi Toán Khai Sáng");
    store.bootstrapped = true;
    saveStore();
    return store;
  };

  app.get("/api/cf/library/stats", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    const store = ensureBootstrapped();
    const viewerUid = user?.uid || "__anon__";

    const visibleQs = store.questions.filter(
      (q) =>
        !q.deletedAt &&
        (isAdmin ||
          (q.visibilityScope === "federated_global" && q.approvalStatus === "approved") ||
          q.authorUid === viewerUid),
    );
    const visibleExams = store.exams.filter(
      (e) =>
        !e.deletedAt &&
        (isAdmin ||
          (e.visibilityScope === "federated_global" && e.approvalStatus === "approved") ||
          e.authorUid === viewerUid),
    );

    const gradeMap = new Map<number, number>();
    const subMap = new Map<string, number>();
    const fmtMap = new Map<LibraryQuestionFormat, number>();
    const diffMap = new Map<DifficultyLevel, number>();
    const statusMap = new Map<LibraryApprovalStatus, number>();

    for (const q of visibleQs) {
      gradeMap.set(q.taxonomy.grade, (gradeMap.get(q.taxonomy.grade) || 0) + 1);
      subMap.set(q.taxonomy.subjectId, (subMap.get(q.taxonomy.subjectId) || 0) + 1);
      fmtMap.set(q.format, (fmtMap.get(q.format) || 0) + 1);
      diffMap.set(q.difficulty, (diffMap.get(q.difficulty) || 0) + 1);
      statusMap.set(q.approvalStatus, (statusMap.get(q.approvalStatus) || 0) + 1);
    }

    const subjectLabelMap = new Map(CANONICAL_SUBJECTS.map((s) => [s.id, s.label]));
    const stats: LibraryStatsSummary = {
      totalExams: visibleExams.length,
      totalQuestions: visibleQs.length,
      totalLinks: store.links.length,
      totalBatches: isAdmin ? store.batches.length : 0,
      byGrade: Array.from(gradeMap.entries())
        .map(([grade, count]) => ({ grade, count }))
        .sort((a, b) => b.grade - a.grade),
      bySubject: Array.from(subMap.entries())
        .map(([subjectId, count]) => ({
          subjectId,
          label: subjectLabelMap.get(subjectId) || subjectId,
          count,
        }))
        .sort((a, b) => b.count - a.count),
      byFormat: Array.from(fmtMap.entries()).map(([format, count]) => ({ format, count })),
      byDifficulty: Array.from(diffMap.entries()).map(([difficulty, count]) => ({ difficulty, count })),
      byApprovalStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
      recentBatches: isAdmin ? store.batches.slice(0, 12) : [],
    };

    res.json({ ok: true, stats });
  });

  app.get("/api/cf/library/exams", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    const store = ensureBootstrapped();
    const viewerUid = user?.uid || "__anon__";

    const q = String(req.query.q || "").trim().toLowerCase();
    const grade = String(req.query.grade || "all");
    const subjectId = String(req.query.subjectId || "all");
    const purposeCode = String(req.query.purposeCode || "all");
    const approvalStatus = String(req.query.approvalStatus || "all");
    const systemFilter = String(req.query.system || "all");
    const yearFilter = String(req.query.year || "all");
    const sortMode = String(req.query.sort || "default");
    const includeSummary = req.query.includeSummary === "1";
    const mineOnly = req.query.mine === "1";
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || "12"), 10) || 12));

    const baseVisible = store.exams.filter((ex) => {
      if (ex.deletedAt) return false;
      if (mineOnly && user) {
        if (ex.authorUid !== user.uid) return false;
      } else if (!isAdmin) {
        if (
          !(ex.visibilityScope === "federated_global" && ex.approvalStatus === "approved") &&
          ex.authorUid !== viewerUid
        ) {
          return false;
        }
      }
      return true;
    });

    const filtered = baseVisible.filter((ex) => {
      if (grade !== "all" && ex.grade !== Number.parseInt(grade, 10)) return false;
      if (subjectId !== "all" && ex.subjectId !== subjectId) return false;
      if (purposeCode !== "all" && ex.purposeCode !== purposeCode) return false;
      if (approvalStatus !== "all" && ex.approvalStatus !== approvalStatus) return false;
      if (systemFilter === "dgnl" && ex.purposeCode !== "DGNL" && ex.subjectId !== "dgnl") return false;
      if (systemFilter === "thpt" && (ex.purposeCode === "DGNL" || ex.subjectId === "dgnl")) return false;
      if (yearFilter !== "all" && String(ex.year || "") !== yearFilter) return false;
      if (q) {
        const hay = `${ex.title} ${ex.slug} ${ex.purposeLabel} ${ex.description} ${ex.authorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted =
      sortMode === "newest"
        ? [...filtered].sort((a, b) => (b.year || 0) - (a.year || 0))
        : sortMode === "title"
          ? [...filtered].sort((a, b) => a.title.localeCompare(b.title, "vi"))
          : filtered;

    let summary;
    if (includeSummary) {
      let totalThptExams = 0;
      let totalDgnlExams = 0;
      const yearSet = new Set<number>();
      const bySubject: Record<string, number> = { all: 0 };
      for (const ex of baseVisible) {
        const isDgnl = ex.purposeCode === "DGNL" || ex.subjectId === "dgnl";
        if (isDgnl) totalDgnlExams++;
        else totalThptExams++;
        if (ex.year) yearSet.add(ex.year);
        if (systemFilter === "dgnl" && !isDgnl) continue;
        if (systemFilter === "thpt" && isDgnl) continue;
        if (yearFilter !== "all" && String(ex.year || "") !== yearFilter) continue;
        bySubject.all = (bySubject.all || 0) + 1;
        bySubject[ex.subjectId] = (bySubject[ex.subjectId] || 0) + 1;
      }
      summary = {
        totalExams: baseVisible.length,
        totalThptExams,
        totalDgnlExams,
        availableYears: [...yearSet].sort((a, b) => b - a),
        bySubject,
      };
    }

    const start = (page - 1) * limit;
    res.json({
      ok: true,
      total: sorted.length,
      page,
      limit,
      exams: sorted.slice(start, start + limit),
      ...(summary ? { summary } : {}),
    });
  });

  app.get("/api/cf/library/exams/:id", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    const store = ensureBootstrapped();
    const viewerUid = user?.uid || "__anon__";
    const exam = store.exams.find((e) => e.id === req.params.id && !e.deletedAt);
    if (!exam) {
      res.status(404).json({ error: "Không tìm thấy đề thi." });
      return;
    }
    const canView =
      isAdmin ||
      (exam.visibilityScope === "federated_global" && exam.approvalStatus === "approved") ||
      exam.authorUid === viewerUid;
    if (!canView) {
      res.status(403).json({ error: "Không có quyền truy cập đề thi này." });
      return;
    }

    const qById = new Map(store.questions.filter((q) => !q.deletedAt).map((q) => [q.id, q]));
    const linked = store.links
      .filter((l) => l.examId === exam.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((l) => qById.get(l.questionId))
      .filter((x): x is CanonicalQuestionRecord => Boolean(x));

    const questions =
      linked.length > 0
        ? linked
        : exam.questionIds.map((id) => qById.get(id)).filter((x): x is CanonicalQuestionRecord => Boolean(x));

    res.json({ ok: true, exam, questions });
  });

  app.get("/api/cf/library/questions", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    const store = ensureBootstrapped();
    const viewerUid = user?.uid || "__anon__";

    const qStr = String(req.query.q || "").trim().toLowerCase();
    const grade = String(req.query.grade || "all");
    const subjectId = String(req.query.subjectId || "all");
    const format = String(req.query.format || "all");
    const difficulty = String(req.query.difficulty || "all");
    const approvalStatus = String(req.query.approvalStatus || "all");
    const mineOnly = req.query.mine === "1";
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "15"), 10) || 15));

    const filtered = store.questions.filter((q) => {
      if (q.deletedAt) return false;
      if (mineOnly && user) {
        if (q.authorUid !== user.uid) return false;
      } else if (!isAdmin) {
        if (
          !(q.visibilityScope === "federated_global" && q.approvalStatus === "approved") &&
          q.authorUid !== viewerUid
        ) {
          return false;
        }
      }
      if (grade !== "all" && q.taxonomy.grade !== Number.parseInt(grade, 10)) return false;
      if (subjectId !== "all" && q.taxonomy.subjectId !== subjectId) return false;
      if (format !== "all" && q.format !== format) return false;
      if (difficulty !== "all" && q.difficulty !== difficulty) return false;
      if (approvalStatus !== "all" && q.approvalStatus !== approvalStatus) return false;
      if (qStr) {
        const hay = `${q.content} ${q.taxonomy.chapterTitle} ${q.taxonomy.topicTitle} ${q.taxonomy.microSkill} ${q.authorName}`.toLowerCase();
        if (!hay.includes(qStr)) return false;
      }
      return true;
    });

    const start = (page - 1) * limit;
    res.json({
      ok: true,
      total: filtered.length,
      page,
      limit,
      questions: filtered.slice(start, start + limit),
    });
  });

  app.get("/api/cf/library/export", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    const store = ensureBootstrapped();
    const viewerUid = user?.uid || "__anon__";
    const subjectId = String(req.query.subjectId || "all");
    const grade = String(req.query.grade || "all");

    const exams = store.exams.filter(
      (e) =>
        !e.deletedAt &&
        (isAdmin || (e.visibilityScope === "federated_global" && e.approvalStatus === "approved") || e.authorUid === viewerUid) &&
        (subjectId === "all" || e.subjectId === subjectId) &&
        (grade === "all" || e.grade === Number.parseInt(grade, 10)),
    );
    const questions = store.questions.filter(
      (q) =>
        !q.deletedAt &&
        (isAdmin || (q.visibilityScope === "federated_global" && q.approvalStatus === "approved") || q.authorUid === viewerUid) &&
        (subjectId === "all" || q.taxonomy.subjectId === subjectId) &&
        (grade === "all" || q.taxonomy.grade === Number.parseInt(grade, 10)),
    );

    const visibleExamIds = new Set(exams.map((e) => e.id));
    const visibleQuestionIds = new Set(questions.map((q) => q.id));
    const visibleLinks = store.links.filter(
      (l) => visibleExamIds.has(l.examId) && visibleQuestionIds.has(l.questionId),
    );

    const pkg: TksLibraryPackageV2 = {
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      tenantId: "tks-national",
      sourceName: "Toán Khai Sáng Canonical Export",
      exams,
      questions,
      links: visibleLinks,
    };

    res.setHeader("Content-Disposition", 'attachment; filename="toankhaisang-library-v2.json"');
    res.json(pkg);
  });

  app.post("/api/cf/library/import", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập Giáo viên hoặc Quản trị để nạp dữ liệu thư viện." });
      return;
    }

    const body = (req.body || {}) as {
      format?: LegacyImportFormat;
      rawPayload?: unknown;
      defaults?: LegacyImportDefaults;
      mode?: "preview" | "commit";
    };
    if (body.rawPayload === undefined || body.rawPayload === null) {
      res.status(400).json({ error: "Thiếu dữ liệu đầu vào (rawPayload)." });
      return;
    }

    const store = ensureBootstrapped();
    const defaults: LegacyImportDefaults = {
      ...(body.defaults || {}),
      tenantId: body.defaults?.tenantId || "tks-national",
      authorUid: user?.uid || "admin",
      authorName: body.defaults?.authorName || user?.name || "Giáo viên Khai Sáng",
      approvalStatus: isAdmin ? body.defaults?.approvalStatus || "approved" : "draft",
      visibilityScope: isAdmin
        ? body.defaults?.visibilityScope || "federated_global"
        : body.defaults?.visibilityScope === "private_draft"
          ? "private_draft"
          : "federated_global",
    };

    const preview = normalizeLegacyLibraryPayload(body.rawPayload, defaults, body.format || "auto");
    const existingByHash = new Map<string, string>();
    for (const q of store.questions) {
      if (!q.deletedAt) existingByHash.set(q.contentHash, q.id);
    }
    const alreadyInDatabase = preview.package.questions.filter((q) => existingByHash.has(q.contentHash)).length;

    if (body.mode !== "commit") {
      res.json({
        ok: true,
        mode: "preview",
        detectedFormat: preview.detectedFormat,
        diagnostics: {
          ...preview.diagnostics,
          alreadyInDatabase,
          netNewQuestions: Math.max(0, preview.package.questions.length - alreadyInDatabase),
        },
        package: preview.package,
      });
      return;
    }

    const hashToFinalId = new Map<string, string>();
    let questionsAdded = 0;
    let questionsSkipped = 0;

    for (const q of preview.package.questions) {
      const existingId = existingByHash.get(q.contentHash);
      if (existingId) {
        hashToFinalId.set(q.id, existingId);
        questionsSkipped++;
      } else {
        hashToFinalId.set(q.id, q.id);
        existingByHash.set(q.contentHash, q.id);
        store.questions.unshift(q);
        questionsAdded++;
      }
    }

    const existingExamIds = new Set(store.exams.map((e) => e.id));
    const existingExamHashes = new Set(store.exams.filter((e) => !e.deletedAt).map((e) => e.contentHash));
    let examsAdded = 0;
    let examsSkipped = 0;
    for (const ex of preview.package.exams) {
      if (existingExamIds.has(ex.id) || existingExamHashes.has(ex.contentHash)) {
        examsSkipped++;
      } else {
        existingExamIds.add(ex.id);
        existingExamHashes.add(ex.contentHash);
        store.exams.unshift(ex);
        examsAdded++;
      }
    }

    const existingLinks = new Set(store.links.map((l) => `${l.examId}::${l.questionId}`));
    for (const l of preview.package.links) {
      const resolvedQ = hashToFinalId.get(l.questionId) || l.questionId;
      const key = `${l.examId}::${resolvedQ}`;
      if (!existingLinks.has(key)) {
        existingLinks.add(key);
        store.links.push({ ...l, questionId: resolvedQ });
      }
    }

    const batchId = `imp-${crypto.randomUUID().slice(0, 12)}`;
    store.batches.unshift({
      id: batchId,
      sourceFormat: preview.detectedFormat,
      sourceName: preview.package.sourceName,
      importedByUid: defaults.authorUid || "teacher",
      importedByName: defaults.authorName || "Giáo viên",
      tenantId: defaults.tenantId || "tks-national",
      examsAdded,
      questionsAdded,
      questionsSkipped,
      createdAt: new Date().toISOString(),
    });

    saveStore();
    res.status(201).json({
      ok: true,
      mode: "commit",
      batchId,
      detectedFormat: preview.detectedFormat,
      examsAdded,
      examsSkipped,
      questionsAdded,
      questionsSkipped,
    });
  });

  app.post("/api/cf/library/questions", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }

    const body = (req.body || {}) as Partial<CanonicalQuestionRecord>;
    const content = cleanLegacyMathText(body.content);
    if (!content) {
      res.status(400).json({ error: "Thiếu nội dung câu hỏi." });
      return;
    }

    const store = ensureBootstrapped();
    const now = new Date().toISOString();
    const id = body.id || `q-${crypto.randomUUID().slice(0, 12)}`;
    const grade = inferGradeNumber(body.taxonomy?.grade, 12);
    const subjectId = inferSubjectId(body.taxonomy?.subjectId, "math");
    const format: LibraryQuestionFormat = body.format || "mcq";
    const contentHash = computeContentFingerprint(`${subjectId}::${format}::${content}`);

    const record: CanonicalQuestionRecord = {
      id,
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      contentHash,
      tenantId: body.tenantId || "tks-national",
      visibilityScope: body.visibilityScope || "federated_global",
      approvalStatus: isAdmin ? body.approvalStatus || "approved" : "draft",
      authorUid: user?.uid || "admin",
      authorName: body.authorName || user?.name || "Giáo viên Khai Sáng",
      parentQuestionId: body.parentQuestionId,
      curriculum: body.curriculum || "GDPT_2018",
      taxonomy: {
        stage: gradeToSchoolStage(grade),
        grade,
        subjectId,
        chapterTitle: body.taxonomy?.chapterTitle || "Tổng hợp",
        topicTitle: body.taxonomy?.topicTitle || "Chuyên đề",
        microSkill: body.taxonomy?.microSkill || "",
        tags: body.taxonomy?.tags || [],
      },
      format,
      questionType: body.questionType || "calculation",
      difficulty: inferDifficulty(body.difficulty),
      content,
      options: body.options,
      correctOptionId: body.correctOptionId,
      statements: body.statements,
      shortAnswerValue: body.shortAnswerValue,
      essayRubric: body.essayRubric,
      explanation: cleanLegacyMathText(body.explanation),
      structuredExplanation: body.structuredExplanation,
      mediaUrls: body.mediaUrls || [],
      year: body.year,
      sourceLabel: body.sourceLabel,
      originSource: body.originSource || "manual",
      version: 1,
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    store.questions.unshift(record);
    saveStore();
    res.status(201).json({ ok: true, id, contentHash });
  });

  app.put("/api/cf/library/questions/:id", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }

    const store = ensureBootstrapped();
    const idx = store.questions.findIndex((q) => q.id === req.params.id && !q.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: "Không tìm thấy câu hỏi." });
      return;
    }
    const existing = store.questions[idx];
    if (!isAdmin && existing.authorUid !== user?.uid) {
      res.status(403).json({ error: "Chỉ tác giả hoặc Quản trị viên mới được sửa câu hỏi này." });
      return;
    }

    const body = (req.body || {}) as Partial<CanonicalQuestionRecord>;
    const now = new Date().toISOString();
    const nextContent = body.content !== undefined ? cleanLegacyMathText(body.content) : existing.content;
    const nextGrade = body.taxonomy?.grade !== undefined ? inferGradeNumber(body.taxonomy.grade, 12) : existing.taxonomy.grade;
    const nextSubject = body.taxonomy?.subjectId ? inferSubjectId(body.taxonomy.subjectId, existing.taxonomy.subjectId) : existing.taxonomy.subjectId;
    const nextFormat = body.format || existing.format;
    const nextApproval: LibraryApprovalStatus =
      isAdmin && body.approvalStatus
        ? body.approvalStatus
        : body.approvalStatus === "pending_review" || body.approvalStatus === "draft"
          ? body.approvalStatus
          : existing.approvalStatus;

    store.questions[idx] = {
      ...existing,
      format: nextFormat,
      difficulty: body.difficulty ? inferDifficulty(body.difficulty) : existing.difficulty,
      content: nextContent,
      options: nextFormat === "true_false" ? existing.options : body.options ?? existing.options,
      statements: nextFormat === "true_false" ? body.statements ?? existing.statements : existing.statements,
      correctOptionId: nextFormat === "mcq" ? body.correctOptionId ?? existing.correctOptionId : existing.correctOptionId,
      shortAnswerValue: nextFormat === "short_answer" ? body.shortAnswerValue ?? existing.shortAnswerValue : existing.shortAnswerValue,
      essayRubric: nextFormat === "essay" ? body.essayRubric ?? existing.essayRubric : existing.essayRubric,
      explanation: body.explanation !== undefined ? cleanLegacyMathText(body.explanation) : existing.explanation,
      visibilityScope: body.visibilityScope || existing.visibilityScope,
      contentHash: computeContentFingerprint(`${nextSubject}::${nextFormat}::${nextContent}`),
      approvalStatus: nextApproval,
      taxonomy: {
        ...existing.taxonomy,
        chapterTitle: body.taxonomy?.chapterTitle ?? existing.taxonomy.chapterTitle,
        topicTitle: body.taxonomy?.topicTitle ?? existing.taxonomy.topicTitle,
        microSkill: body.taxonomy?.microSkill ?? existing.taxonomy.microSkill,
        tags: Array.isArray(body.taxonomy?.tags) ? body.taxonomy.tags : existing.taxonomy.tags,
        grade: nextGrade,
        stage: gradeToSchoolStage(nextGrade),
        subjectId: nextSubject,
      },
      version: (existing.version || 1) + 1,
      updatedAt: now,
    };

    saveStore();
    res.json({ ok: true, id: existing.id, updatedAt: now });
  });

  app.delete("/api/cf/library/questions/:id", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const store = ensureBootstrapped();
    const item = store.questions.find((q) => q.id === req.params.id && !q.deletedAt);
    if (!item) {
      res.status(404).json({ error: "Không tìm thấy câu hỏi." });
      return;
    }
    if (!isAdmin && item.authorUid !== user?.uid) {
      res.status(403).json({ error: "Chỉ tác giả hoặc Quản trị viên mới được xóa câu hỏi này." });
      return;
    }
    const now = new Date().toISOString();
    item.deletedAt = now;
    item.updatedAt = now;
    saveStore();
    res.json({ ok: true, id: item.id, deletedAt: now });
  });

  app.post("/api/cf/library/exams", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const body = (req.body || {}) as Partial<CanonicalExamRecord>;
    const title = cleanLegacyMathText(body.title);
    if (!title) {
      res.status(400).json({ error: "Thiếu tiêu đề đề thi." });
      return;
    }
    const store = ensureBootstrapped();
    const now = new Date().toISOString();
    const id = body.id || `ex-${crypto.randomUUID().slice(0, 12)}`;
    const grade = inferGradeNumber(body.grade, 12);
    const subjectId = inferSubjectId(body.subjectId, "math");
    const questionIds = Array.isArray(body.questionIds) ? body.questionIds : [];

    const record: CanonicalExamRecord = {
      id,
      slug: slugifyVietnamese(title) || id,
      schemaVersion: TKS_LIBRARY_SCHEMA_VERSION,
      contentHash: computeContentFingerprint(`${title}|${grade}|${questionIds.join(",")}`),
      tenantId: body.tenantId || "tks-national",
      visibilityScope: body.visibilityScope || "federated_global",
      approvalStatus: isAdmin ? body.approvalStatus || "approved" : "draft",
      authorUid: user?.uid || "admin",
      authorName: body.authorName || user?.name || "Giáo viên Khai Sáng",
      title,
      description: cleanLegacyMathText(body.description),
      stage: gradeToSchoolStage(grade),
      grade,
      subjectId,
      curriculum: body.curriculum || "GDPT_2018",
      purposeCode: body.purposeCode || inferPurposeCode(title),
      purposeLabel: body.purposeLabel || "Đề thi chuẩn hóa",
      year: body.year,
      sourceType: body.sourceType || "teacher_custom",
      originSource: body.originSource || "manual",
      durationMinutes: Number(body.durationMinutes || 90),
      tags: body.tags || [subjectId, `lop-${grade}`],
      partSummary: body.partSummary || computeExamPartSummary([]),
      questionIds,
      version: 1,
      attemptCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    store.exams.unshift(record);
    questionIds.forEach((qid, idx) => {
      store.links.push({ examId: id, questionId: qid, sortOrder: idx + 1, partGroup: 1, points: 0.25 });
    });
    saveStore();
    res.status(201).json({ ok: true, id, contentHash: record.contentHash });
  });

  app.put("/api/cf/library/exams/:id", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const store = ensureBootstrapped();
    const idx = store.exams.findIndex((e) => e.id === req.params.id && !e.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: "Không tìm thấy đề thi." });
      return;
    }
    const existing = store.exams[idx];
    if (!isAdmin && existing.authorUid !== user?.uid) {
      res.status(403).json({ error: "Chỉ tác giả hoặc Quản trị viên mới được chỉnh sửa đề thi này." });
      return;
    }

    const body = (req.body || {}) as Partial<CanonicalExamRecord>;
    const now = new Date().toISOString();
    const title = body.title !== undefined ? cleanLegacyMathText(body.title) : existing.title;
    if (!title) {
      res.status(400).json({ error: "Tiêu đề đề thi không được để trống." });
      return;
    }
    const grade = body.grade !== undefined ? inferGradeNumber(body.grade, 12) : existing.grade;
    const subjectId = body.subjectId ? inferSubjectId(body.subjectId, existing.subjectId) : existing.subjectId;
    const nextQuestionIds = Array.isArray(body.questionIds) ? body.questionIds : existing.questionIds;
    const nextApproval: LibraryApprovalStatus =
      isAdmin && body.approvalStatus
        ? body.approvalStatus
        : body.approvalStatus === "pending_review" || body.approvalStatus === "draft"
          ? body.approvalStatus
          : existing.approvalStatus;

    store.exams[idx] = {
      ...existing,
      slug: slugifyVietnamese(title) || existing.slug,
      title,
      description: body.description !== undefined ? cleanLegacyMathText(body.description) : existing.description,
      stage: gradeToSchoolStage(grade),
      grade,
      subjectId,
      purposeCode: body.purposeCode || existing.purposeCode,
      purposeLabel: body.purposeLabel !== undefined ? cleanLegacyMathText(body.purposeLabel) : existing.purposeLabel,
      durationMinutes: body.durationMinutes !== undefined ? Math.max(5, Math.min(300, Number(body.durationMinutes) || 90)) : existing.durationMinutes,
      tags: Array.isArray(body.tags) ? body.tags.slice(0, 20) : existing.tags,
      visibilityScope: body.visibilityScope || existing.visibilityScope,
      approvalStatus: nextApproval,
      questionIds: nextQuestionIds,
      partSummary: { ...existing.partSummary, total: nextQuestionIds.length },
      contentHash: computeContentFingerprint(`${title}|${grade}|${subjectId}|${nextQuestionIds.length}`),
      version: (existing.version || 1) + 1,
      updatedAt: now,
    };

    if (Array.isArray(body.questionIds)) {
      store.links = store.links.filter((l) => l.examId !== existing.id);
      body.questionIds.forEach((qid, qIdx) => {
        store.links.push({ examId: existing.id, questionId: qid, sortOrder: qIdx + 1, partGroup: 1, points: 0.25 });
      });
    }

    saveStore();
    res.json({ ok: true, id: existing.id, updatedAt: now });
  });

  app.delete("/api/cf/library/exams/:id", async (req, res) => {
    const user = await verifyUser(req.headers.authorization);
    const isAdmin = isAdminTokenOrUser(req, user);
    if (!user && !isAdmin) {
      res.status(401).json({ error: "Yêu cầu đăng nhập." });
      return;
    }
    const store = ensureBootstrapped();
    const exam = store.exams.find((e) => e.id === req.params.id && !e.deletedAt);
    if (!exam) {
      res.status(404).json({ error: "Không tìm thấy đề thi." });
      return;
    }
    if (!isAdmin && exam.authorUid !== user?.uid) {
      res.status(403).json({ error: "Chỉ tác giả hoặc Quản trị viên mới được xóa đề thi này." });
      return;
    }
    const now = new Date().toISOString();
    exam.deletedAt = now;
    exam.updatedAt = now;
    saveStore();
    res.json({ ok: true, id: exam.id, deletedAt: now });
  });
}
