#!/usr/bin/env node
/**
 * Toán Khai Sáng — Automated Cloudflare D1 Standardized Library Seed & R2 Media Mirror Script
 *
 * Scans:
 * - src/modules/azota-lms/azota-seed-data.json
 * - src/modules/vinatest/vinatest-seed-data.json
 * - src/modules/vinatest/exam-catalog-2067.json
 * - vnedu-parent-seed-data.json
 *
 * Outputs `cloudflare/d1/generated-seed.sql` using standardized v2 columns:
 * `exams` + `questions` + `exam_question_links` + `content_hash` deduplication + `media_assets`.
 *
 * Usage:
 *   node scripts/cloudflare-migrate.mjs
 *   node scripts/cloudflare-migrate.mjs --execute-d1
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const AZOTA_SEED_PATH = path.join(ROOT, "src/modules/azota-lms/azota-seed-data.json");
const VINATEST_SEED_PATH = path.join(ROOT, "src/modules/vinatest/vinatest-seed-data.json");
const CATALOG_2067_PATH = path.join(ROOT, "src/modules/vinatest/exam-catalog-2067.json");
const VNEDU_PRIMARY_SEED = path.join(ROOT, "src/modules/vnedu-parent/vnedu-parent-seed-data.json");
const VNEDU_FALLBACK_SEED = path.join(
  ROOT,
  "public/assets/aistudio/vnedu-parent-seed-data_97889ddf.json",
);
const VNEDU_SEED_PATH = fs.existsSync(VNEDU_PRIMARY_SEED)
  ? VNEDU_PRIMARY_SEED
  : VNEDU_FALLBACK_SEED;
const OUT_SQL_PATH = path.join(ROOT, "cloudflare/d1/generated-seed.sql");
const OUT_MANIFEST_PATH = path.join(ROOT, "cloudflare/d1/media-mirror-manifest.json");

function sqlEscape(val) {
  if (val === null || val === undefined) return "NULL";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function computeContentFingerprint(input) {
  const normalized = String(input || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?()[\]{}"'`]/g, "")
    .trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `h${p1}${p2}`;
}

function inferGradeNum(raw, fallback = 12) {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.max(0, Math.min(12, Math.round(raw)));
  const m = String(raw || "").match(/(\d{1,2})/);
  if (m) {
    const n = Number.parseInt(m[1], 10);
    if (n >= 0 && n <= 12) return n;
  }
  return fallback;
}

function gradeStage(g) {
  if (g <= 0) return "preschool";
  if (g <= 5) return "primary";
  if (g <= 9) return "middle";
  return "high";
}

function isSafeExternalMediaUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.startsWith("127.") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      h === "169.254.169.254"
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractMediaUrlsFromText(text) {
  if (!text || typeof text !== "string") return [];
  const matches = text.match(/https:\/\/[^\s)"'<>]+\.(?:png|jpe?g|webp|gif|svg|mp3|wav|m4a)(?:\?[^\s)"'<>]*)?/gi);
  return matches ? matches.filter(isSafeExternalMediaUrl) : [];
}

function main() {
  const lines = [
    "-- Auto-generated idempotent standardized v2 seed for Toán Khai Sáng Cloudflare D1",
    `-- Generated at: ${new Date().toISOString()}`,
    "",
    `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages) VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]');`,
    `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages) VALUES ('school-tks-12a', 'thpt-toankhaisang', 'Trường THPT Chuyên Toán Khai Sáng', 'school', '["high"]');`,
    "",
  ];

  const externalMediaUrls = new Set();
  const seenQuestionHashes = new Set();
  let examsCount = 0;
  let questionsCount = 0;

  const pushQuestionSql = (qObj, examId, sortOrder, originSource) => {
    const content = String(qObj.content || "").trim();
    if (!content || /^\$[0-9a-zA-Z]{1,4}$/.test(content)) return null;
    const gradeNum = inferGradeNum(qObj.grade, 12);
    const subjectId = String(qObj.subjectId || "math");
    const format = String(qObj.format || "mcq");
    const optsOrStmts = qObj.options || qObj.statements || [];
    const hashSeed = `${subjectId}::${format}::${content}::${JSON.stringify(optsOrStmts)}`;
    const contentHash = computeContentFingerprint(hashSeed);

    if (seenQuestionHashes.has(contentHash)) {
      return null;
    }
    seenQuestionHashes.add(contentHash);
    questionsCount++;

    for (const u of extractMediaUrlsFromText(content)) externalMediaUrls.add(u);
    for (const u of extractMediaUrlsFromText(qObj.explanation)) externalMediaUrls.add(u);
    if (qObj.imageUrl && isSafeExternalMediaUrl(qObj.imageUrl)) externalMediaUrls.add(qObj.imageUrl);
    if (Array.isArray(qObj.imageUrls)) {
      for (const u of qObj.imageUrls) if (isSafeExternalMediaUrl(u)) externalMediaUrls.add(u);
    }

    const mediaUrls = [
      ...(qObj.imageUrl ? [qObj.imageUrl] : []),
      ...(Array.isArray(qObj.imageUrls) ? qObj.imageUrls : []),
    ];

    lines.push(
      `INSERT OR IGNORE INTO questions (id, exam_id, content_hash, legacy_id, tenant_id, visibility_scope, approval_status, author_uid, author_name, curriculum, stage, grade, subject_id, chapter, topic, micro_skill, tags_json, format, question_type, difficulty, content, options_json, answer_key, explanation, structured_explanation_json, media_urls_json, origin_source) VALUES (${sqlEscape(qObj.id)}, ${sqlEscape(examId)}, ${sqlEscape(contentHash)}, ${sqlEscape(qObj.id)}, 'tks-national', 'federated_global', 'approved', 'system', 'Thư viện Toán Khai Sáng', 'GDPT_2018', ${sqlEscape(gradeStage(gradeNum))}, ${gradeNum}, ${sqlEscape(subjectId)}, ${sqlEscape(qObj.chapter || "")}, ${sqlEscape(qObj.topic || "")}, ${sqlEscape(qObj.questionCategory || "")}, ${sqlEscape(JSON.stringify(qObj.trackIds || []))}, ${sqlEscape(format)}, ${sqlEscape(qObj.questionType || "calculation")}, ${sqlEscape(qObj.difficulty || "thong_hieu")}, ${sqlEscape(content)}, ${sqlEscape(JSON.stringify(optsOrStmts))}, ${sqlEscape(String(qObj.correctOptionId || qObj.shortAnswerValue || ""))}, ${sqlEscape(qObj.explanation || "")}, ${sqlEscape(qObj.structuredExplanation ? JSON.stringify(qObj.structuredExplanation) : null)}, ${sqlEscape(JSON.stringify(mediaUrls))}, ${sqlEscape(originSource)});`,
    );

    if (examId) {
      const pg = format === "true_false" ? 2 : format === "short_answer" ? 3 : format === "essay" ? 4 : 1;
      lines.push(
        `INSERT OR IGNORE INTO exam_question_links (exam_id, question_id, sort_order, part_group, points) VALUES (${sqlEscape(examId)}, ${sqlEscape(qObj.id)}, ${sortOrder}, ${pg}, 0.25);`,
      );
    }
    return qObj.id;
  };

  // 1. Azota Seed Data
  if (fs.existsSync(AZOTA_SEED_PATH)) {
    const azota = JSON.parse(fs.readFileSync(AZOTA_SEED_PATH, "utf-8"));
    const exams = Array.isArray(azota.examLibrary)
      ? azota.examLibrary
      : Array.isArray(azota.exams)
        ? azota.exams
        : [];
    for (const exam of exams) {
      const questions = Array.isArray(exam.questions) ? exam.questions : [];
      const gradeNum = inferGradeNum(exam.gradeLevel ?? exam.grade, 12);
      const purposeVal = exam.purposeName || exam.purposeLabel || "";
      const originVal = exam.sourceOrigin || exam.originLabel || "azota";
      const partSummary = exam.partCounts || {
        mcq: questions.filter((q) => (q.format || "mcq") === "mcq").length,
        trueFalse: questions.filter((q) => q.format === "true_false").length,
        shortAnswer: questions.filter((q) => q.format === "short_answer").length,
        essay: 0,
        total: questions.length,
      };
      const examHash = computeContentFingerprint(`${exam.title}|${gradeNum}|azota`);
      examsCount++;
      lines.push(
        `INSERT OR IGNORE INTO exams (id, slug, content_hash, tenant_id, visibility_scope, approval_status, author_uid, author_name, title, stage, grade, subject_id, purpose_label, source_type, origin_source, duration_minutes, question_count, part_counts_json) VALUES (${sqlEscape(exam.id)}, ${sqlEscape(exam.hashId || exam.id)}, ${sqlEscape(examHash)}, 'tks-national', 'federated_global', 'approved', 'system', ${sqlEscape(exam.authorName || "Thư viện Toán Khai Sáng")}, ${sqlEscape(exam.title || "Đề thi Azota")}, ${sqlEscape(gradeStage(gradeNum))}, ${gradeNum}, 'math', ${sqlEscape(purposeVal)}, 'legacy_import', ${sqlEscape(originVal)}, ${Number(exam.durationMinutes || 90)}, ${questions.length}, ${sqlEscape(JSON.stringify(partSummary))});`,
      );
      questions.forEach((q, idx) => pushQuestionSql({ ...q, grade: q.grade || gradeNum, subjectId: "math" }, exam.id, idx + 1, "azota"));
    }
  }

  // 2. VinaTest Seed Data
  if (fs.existsSync(VINATEST_SEED_PATH)) {
    const vt = JSON.parse(fs.readFileSync(VINATEST_SEED_PATH, "utf-8"));
    for (const doc of vt.documentRepository || []) {
      const gradeNum = inferGradeNum(doc.grade, 12);
      const examHash = computeContentFingerprint(`${doc.title}|${gradeNum}|${doc.subjectId || "math"}`);
      examsCount++;
      lines.push(
        `INSERT OR IGNORE INTO exams (id, slug, content_hash, tenant_id, visibility_scope, approval_status, author_uid, author_name, title, stage, grade, subject_id, purpose_label, year, source_type, origin_source, duration_minutes, question_count, external_pdf_url, external_word_url) VALUES (${sqlEscape(doc.id)}, ${sqlEscape(doc.id)}, ${sqlEscape(examHash)}, 'tks-national', 'federated_global', 'approved', 'system', ${sqlEscape(doc.authorName || "Toán Khai Sáng")}, ${sqlEscape(doc.title)}, ${sqlEscape(gradeStage(gradeNum))}, ${gradeNum}, ${sqlEscape(doc.subjectId || "math")}, ${sqlEscape(doc.sourceType || "")}, ${doc.year ? Number(doc.year) : "NULL"}, 'reference', 'vinatest', ${Number(doc.durationMinutes || 90)}, ${Number(doc.questionCount || 0)}, ${sqlEscape(doc.pdfUrl || null)}, ${sqlEscape(doc.wordUrl || null)});`,
      );
    }
    (vt.questions || []).forEach((q, idx) => pushQuestionSql(q, null, idx + 1, "vinatest"));
  }

  // 3. 2,067 Catalog Entries (first 250 representative index entries if catalog exists; full 2067 importable via API)
  if (fs.existsSync(CATALOG_2067_PATH)) {
    const cat = JSON.parse(fs.readFileSync(CATALOG_2067_PATH, "utf-8"));
    const entries = [...(cat.thptExams || []), ...(cat.dgnlExams || [])];
    for (const e of entries) {
      const slug = String(e.slug || "");
      if (!slug) continue;
      const hash = computeContentFingerprint(slug);
      const id = `cat-${hash}`;
      const gradeNum = inferGradeNum(slug, 12);
      const yearMatch = slug.match(/20[12][0-9]/g);
      const year = yearMatch ? Number.parseInt(yearMatch[yearMatch.length - 1], 10) : null;
      const title = (slug.split("/").pop() || slug).replace(/^dap-an-va-giai-thich-/i, "").replace(/-/g, " ");
      examsCount++;
      lines.push(
        `INSERT OR IGNORE INTO exams (id, slug, content_hash, tenant_id, visibility_scope, approval_status, author_uid, author_name, title, stage, grade, subject_id, year, source_type, origin_source, duration_minutes, external_pdf_url) VALUES (${sqlEscape(id)}, ${sqlEscape(slug)}, ${sqlEscape(hash)}, 'tks-national', 'federated_global', 'approved', 'system', 'Kho Đề 2.067', ${sqlEscape(title)}, ${sqlEscape(gradeStage(gradeNum))}, ${gradeNum}, ${sqlEscape(e.subjectId || "math")}, ${year ?? "NULL"}, 'legacy_import', 'dol_catalog', 90, ${sqlEscape(e.pdfPageUrl || null)});`,
      );
    }
  }

  // 4. vnEdu Seed Data
  if (fs.existsSync(VNEDU_SEED_PATH)) {
    const vnedu = JSON.parse(fs.readFileSync(VNEDU_SEED_PATH, "utf-8"));
    for (const c of vnedu.children || []) {
      lines.push(
        `INSERT OR IGNORE INTO learners (id, tenant_id, student_code, full_name, gender, date_of_birth, stage, card_theme, classroom_id, class_code_hash, class_name, school_name, school_year, homeroom_teacher_name, attendance_rate_pct, overall_gpa10, conduct_title) VALUES (${sqlEscape(c.id)}, 'tks-national', ${sqlEscape(c.studentCode)}, ${sqlEscape(c.fullName)}, ${sqlEscape(c.gender || "Nam")}, ${sqlEscape(c.dateOfBirth || "")}, ${sqlEscape(c.stage || "high")}, ${sqlEscape(c.cardTheme || "blue")}, ${sqlEscape(c.classId)}, ${sqlEscape(c.classCodeHash)}, ${sqlEscape(c.className)}, ${sqlEscape(c.schoolName)}, ${sqlEscape(c.schoolYear)}, ${sqlEscape(c.homeroomTeacherName)}, ${Number(c.attendanceRatePct || 100)}, ${Number(c.overallGpa10 || 0)}, ${sqlEscape(c.conductTitle || "")});`,
      );
    }
    for (const g of vnedu.subjectGrades || []) {
      const stageStd = g.subjectId?.includes("2") ? "tt27_competency" : "tt22_score10";
      lines.push(
        `INSERT OR IGNORE INTO subject_grades (id, tenant_id, learner_id, semester, school_year, subject_id, subject_name, teacher_name, grading_standard, star_rating, rating_label, regular_scores_json, midterm_score, final_score, average_score, teacher_comment, weak_micro_skills_json, recommended_exam_id) VALUES (${sqlEscape(g.id)}, 'tks-national', ${sqlEscape(g.childId)}, ${sqlEscape(g.semester || "HK1")}, ${sqlEscape(g.schoolYear || "2026 - 2027")}, ${sqlEscape(g.subjectId)}, ${sqlEscape(g.subjectName)}, ${sqlEscape(g.teacherName)}, ${sqlEscape(stageStd)}, ${Number(g.starRating || 3)}, ${sqlEscape(g.ratingLabel || "Hoàn thành tốt")}, ${sqlEscape(JSON.stringify(g.regularScores || []))}, ${g.midtermScore ?? "NULL"}, ${g.finalScore ?? "NULL"}, ${Number(g.averageScore || 0)}, ${sqlEscape(g.teacherComment || "")}, ${sqlEscape(JSON.stringify(g.weakMicroSkills || []))}, ${sqlEscape(g.recommendedPracticeExamId || null)});`,
      );
    }
    for (const inv of vnedu.tuitionInvoices || []) {
      lines.push(
        `INSERT OR IGNORE INTO tuition_invoices (id, tenant_id, learner_id, student_code, billing_month, due_date, status, bank_bin, bank_name, bank_account_no, bank_account_name, items_json, total_amount_vnd, payment_method, transaction_ref, paid_at) VALUES (${sqlEscape(inv.id)}, 'tks-national', ${sqlEscape(inv.childId)}, ${sqlEscape(inv.studentCode)}, ${sqlEscape(inv.billingMonth)}, ${sqlEscape(inv.dueDate)}, ${sqlEscape(inv.status)}, ${sqlEscape(inv.bankBin)}, ${sqlEscape(inv.bankName)}, ${sqlEscape(inv.bankAccountNo)}, ${sqlEscape(inv.bankAccountName)}, ${sqlEscape(JSON.stringify(inv.items || []))}, ${Number(inv.totalAmountVnd || 0)}, ${sqlEscape(inv.paymentMethod || null)}, ${sqlEscape(inv.transactionRef || null)}, ${sqlEscape(inv.paidAt || null)});`,
      );
    }
  }

  const manifest = Array.from(externalMediaUrls).map((url) => {
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    const ext = path.extname(new URL(url).pathname) || ".png";
    const objectKey = `exams/mirrored/${hash}${ext}`;
    lines.push(
      `INSERT OR IGNORE INTO media_assets (id, tenant_id, object_key, public_url, source_url, content_type, sha256, visibility) VALUES (${sqlEscape(`asset-${hash}`)}, 'tks-national', ${sqlEscape(objectKey)}, ${sqlEscape(`/api/cf/media/${objectKey}`)}, ${sqlEscape(url)}, ${sqlEscape(ext === ".mp3" ? "audio/mpeg" : "image/png")}, ${sqlEscape(hash)}, 'public_cdn');`,
    );
    return { sourceUrl: url, objectKey };
  });

  fs.mkdirSync(path.dirname(OUT_SQL_PATH), { recursive: true });
  fs.writeFileSync(OUT_SQL_PATH, lines.join("\n"), "utf-8");
  fs.writeFileSync(
    OUT_MANIFEST_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), totalAssets: manifest.length, assets: manifest }, null, 2),
    "utf-8",
  );

  console.log(`[CF Migrate] Standardized v2: ${examsCount} exams, ${questionsCount} questions (${lines.length} SQL lines) -> ${path.relative(ROOT, OUT_SQL_PATH)}`);
  console.log(`[CF Migrate] Discovered ${manifest.length} external media URLs -> ${path.relative(ROOT, OUT_MANIFEST_PATH)}`);

  if (process.argv.includes("--execute-d1")) {
    execFileSync(
      "npx",
      ["wrangler", "d1", "execute", "thuvientoankhaisang-db", "--remote", `--file=${OUT_SQL_PATH}`],
      { stdio: "inherit" },
    );
  }
}

main();
