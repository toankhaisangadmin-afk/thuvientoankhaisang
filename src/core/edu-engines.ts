/**
 * @tks/edu-core — Pure Pedagogical, Grading & Optimization Engines
 * Zero side effects, zero DOM dependencies; safe in Browser, Node, and Cloudflare Workers.
 */

import type { GradingStandard, SchoolStage } from "./edu-types";

export function resolveGradingStandardForStage(stage: SchoolStage): GradingStandard {
  if (stage === "preschool") return "preschool_milestone";
  if (stage === "primary") return "tt27_competency";
  return "tt22_score10";
}

/**
 * Circular 22/2021/TT-BGDĐT Subject Average Calculation:
 * (sum(regular) + 2 * midterm + 3 * final) / (regular.length + 2 + 3)
 */
export function calcTt22SubjectAverage(
  regularScores: number[],
  midtermScore: number | null,
  finalScore: number | null,
): number {
  const validReg = regularScores.filter((s) => Number.isFinite(s) && s >= 0 && s <= 10);
  let weightedSum = validReg.reduce((acc, v) => acc + v, 0);
  let totalWeight = validReg.length;

  if (typeof midtermScore === "number" && Number.isFinite(midtermScore)) {
    weightedSum += midtermScore * 2;
    totalWeight += 2;
  }
  if (typeof finalScore === "number" && Number.isFinite(finalScore)) {
    weightedSum += finalScore * 3;
    totalWeight += 3;
  }

  if (totalWeight === 0) return 0;
  return Number((weightedSum / totalWeight).toFixed(2));
}

/**
 * Circular 27/2020/TT-BGDĐT Primary Competency Rating
 */
export function calcTt27CompetencyRating(averageScore: number): {
  starRating: 3 | 2 | 1;
  label: "Hoàn thành tốt" | "Hoàn thành" | "Cần cố gắng";
} {
  if (averageScore >= 8.0) {
    return { starRating: 3, label: "Hoàn thành tốt" };
  }
  if (averageScore >= 5.0) {
    return { starRating: 2, label: "Hoàn thành" };
  }
  return { starRating: 1, label: "Cần cố gắng" };
}

/**
 * WHO Growth Classification for Preschool & Primary learners
 */
export type WhoGrowthClassification =
  | "Bình thường"
  | "Cao lớn độ 1"
  | "Cao lớn độ 2"
  | "Nguy cơ nhẹ cân"
  | "Suy dinh dưỡng thể thấp còi";

export function classifyChildGrowthWhoCore(
  weightKg: number,
  heightCm: number,
): {
  bmi: number;
  classification: WhoGrowthClassification;
  healthNote: string;
} {
  const safeWeight = Math.max(4, Math.min(140, Number(weightKg) || 15));
  const safeHeight = Math.max(45, Math.min(220, Number(heightCm) || 100));
  const hMeter = safeHeight / 100;
  const bmi = Number((safeWeight / (hMeter * hMeter)).toFixed(2));

  if (bmi < 13.5) {
    return {
      bmi,
      classification: "Suy dinh dưỡng thể thấp còi",
      healthNote: "Cần tăng cường khẩu phần Đạm, Canxi và vi chất Kẽm/Vitamin D3.",
    };
  }
  if (bmi < 14.5) {
    return {
      bmi,
      classification: "Nguy cơ nhẹ cân",
      healthNote: "Nên bổ sung thêm bữa phụ giàu năng lượng và sữa hạt/sữa tươi.",
    };
  }
  if (bmi <= 16.0) {
    return {
      bmi,
      classification: "Bình thường",
      healthNote: "Thể chất phát triển cân đối theo chuẩn khuyến nghị của WHO.",
    };
  }
  if (bmi <= 17.2) {
    return {
      bmi,
      classification: "Cao lớn độ 1",
      healthNote: "Chiều cao và cân nặng phát triển vượt chuẩn tốt.",
    };
  }
  return {
    bmi,
    classification: "Cao lớn độ 2",
    healthNote: "Thể lực cao lớn nổi bật, duy trì vận động thể thao đều đặn.",
  };
}

/**
 * Safe Napas 247 VietQR Image URL builder with strict parameter sanitization
 */
export function buildSafeVietQrUrl(params: {
  bankBin: string;
  bankAccountNo: string;
  bankAccountName: string;
  amountVnd: number;
  studentCode: string;
  billingMonth: string;
}): string {
  const bin = params.bankBin.replace(/[^0-9]/g, "").slice(0, 8) || "970436";
  const acc = params.bankAccountNo.replace(/[^0-9A-Za-z]/g, "").slice(0, 24);
  const amount = Math.max(0, Math.round(params.amountVnd));
  const monthClean = params.billingMonth.replace(/[^0-9/]/g, "");
  const codeClean = params.studentCode.replace(/[^A-Za-z0-9_-]/g, "").toUpperCase();
  const addInfo = encodeURIComponent(`HOCPHI ${codeClean} ${monthClean}`.trim());
  const accountName = encodeURIComponent(params.bankAccountName.slice(0, 80));
  return `https://img.vietqr.io/image/${bin}-${acc}-compact2.png?amount=${amount}&addInfo=${addInfo}&accountName=${accountName}`;
}

/**
 * Validate Meeting / Livestream URLs (blocks javascript:, data:, file:, local IPs)
 */
export function isSafeMeetingUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host === "169.254.169.254"
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Deterministic Cache Key Generator (Web-standard fast hash for Edge KV / D1 AI Cache)
 */
export function computeDeterministicCacheKey(parts: Array<string | number | undefined>): string {
  const input = parts.map((p) => String(p ?? "").trim().toLowerCase()).join("::");
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Deterministic Pre-Grading Filter for AI Token Optimization:
 * Strips already-correct objective items so Gemini only grades wrong/essay items.
 */
export function filterQuestionsNeedingAiFeedback<
  T extends { studentAnswer?: string; canonicalAnswer?: string; isObjectiveCorrect?: boolean },
>(items: T[]): T[] {
  return items.filter((item) => {
    if (item.isObjectiveCorrect === true) return false;
    const stu = (item.studentAnswer || "").trim().replace(",", ".").toLowerCase();
    const can = (item.canonicalAnswer || "").trim().replace(",", ".").toLowerCase();
    if (stu && can && stu === can) return false;
    return true;
  });
}
