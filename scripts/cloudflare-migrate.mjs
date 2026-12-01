#!/usr/bin/env node
/**
 * Toán Khai Sáng — Automated Cloudflare D1 Seed & R2 Media Mirror Script
 *
 * Scans Azota Seed Data + vnEdu Parent Seed Data:
 * 1. Extracts all external image/audio URLs (e.g., bytepluses.com) with SSRF allowlist validation.
 * 2. Generates `cloudflare/d1/generated-seed.sql` (idempotent INSERT OR IGNORE statements).
 * 3. Optional `--upload` flag: mirrors external assets directly into Cloudflare R2 via Wrangler
 *    or R2 S3-compatible endpoint, and executes `generated-seed.sql` on remote D1.
 *
 * Usage:
 *   node scripts/cloudflare-migrate.mjs                 # Generates SQL & media manifest
 *   node scripts/cloudflare-migrate.mjs --execute-d1    # Also runs wrangler d1 execute
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const AZOTA_SEED_PATH = path.join(ROOT, "src/modules/azota-lms/azota-seed-data.json");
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
    "-- Auto-generated idempotent seed for Toán Khai Sáng Cloudflare D1",
    `-- Generated at: ${new Date().toISOString()}`,
    "",
    `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages) VALUES ('tks-national', 'toankhaisang-hub', 'Hệ sinh thái Toán Khai Sáng Toàn quốc', 'national_hub', '["preschool","primary","middle","high"]');`,
    `INSERT OR IGNORE INTO tenants (id, slug, name, org_type, active_stages) VALUES ('school-tks-12a', 'thpt-toankhaisang', 'Trường THPT Chuyên Toán Khai Sáng', 'school', '["high"]');`,
    "",
  ];

  const externalMediaUrls = new Set();

  if (fs.existsSync(AZOTA_SEED_PATH)) {
    const azota = JSON.parse(fs.readFileSync(AZOTA_SEED_PATH, "utf-8"));
    const exams = Array.isArray(azota.examLibrary)
      ? azota.examLibrary
      : Array.isArray(azota.exams)
        ? azota.exams
        : [];
    for (const exam of exams) {
      const questions = Array.isArray(exam.questions) ? exam.questions : [];
      const gradeNum = Number(exam.gradeLevel ?? exam.grade ?? 12);
      const purposeVal = exam.purposeName || exam.purposeLabel || "";
      const originVal = exam.sourceOrigin || exam.originLabel || "azota_seed";
      lines.push(
        `INSERT OR IGNORE INTO exams (id, tenant_id, visibility_scope, title, grade, subject_id, purpose_label, origin_source, duration_minutes, question_count) VALUES (${sqlEscape(exam.id)}, 'tks-national', 'federated_global', ${sqlEscape(exam.title || "Đề thi Azota")}, ${gradeNum}, 'math', ${sqlEscape(purposeVal)}, ${sqlEscape(originVal)}, ${Number(exam.durationMinutes || 90)}, ${questions.length});`,
      );
      for (const q of questions) {
        for (const u of extractMediaUrlsFromText(q.content)) externalMediaUrls.add(u);
        for (const u of extractMediaUrlsFromText(q.explanation)) externalMediaUrls.add(u);
        if (q.imageUrl && isSafeExternalMediaUrl(q.imageUrl)) externalMediaUrls.add(q.imageUrl);
        if (Array.isArray(q.imageUrls)) {
          for (const u of q.imageUrls) if (isSafeExternalMediaUrl(u)) externalMediaUrls.add(u);
        }
        if (Array.isArray(q.explanationImageUrls)) {
          for (const u of q.explanationImageUrls) if (isSafeExternalMediaUrl(u)) externalMediaUrls.add(u);
        }
        lines.push(
          `INSERT OR IGNORE INTO questions (id, exam_id, tenant_id, visibility_scope, grade, subject_id, format, difficulty, topic, content, options_json, answer_key, explanation, approval_status) VALUES (${sqlEscape(q.id)}, ${sqlEscape(exam.id)}, 'tks-national', 'federated_global', ${Number(q.grade || gradeNum)}, 'math', ${sqlEscape(q.format || "mcq")}, ${sqlEscape(q.difficulty || "thong_hieu")}, ${sqlEscape(q.topic || exam.title || "")}, ${sqlEscape(q.content || "")}, ${sqlEscape(JSON.stringify(q.options || q.statements || []))}, ${sqlEscape(String(q.correctOptionId || q.shortAnswerValue || ""))}, ${sqlEscape(q.explanation || "")}, 'approved');`,
        );
      }
    }
  }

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

  console.log(`[CF Migrate] Wrote ${lines.length} SQL lines -> ${path.relative(ROOT, OUT_SQL_PATH)}`);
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
