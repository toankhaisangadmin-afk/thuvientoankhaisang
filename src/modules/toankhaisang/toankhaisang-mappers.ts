import type { CanonicalQuestionRecord } from "../../core/library-schema";
import type { MultipleChoiceQuestion } from "../vinatest/vinatest-types";

const GRADE_NUM_TO_CODE: Record<number, "GRADE_10" | "GRADE_11" | "GRADE_12"> = {
  10: "GRADE_10",
  11: "GRADE_11",
  12: "GRADE_12",
};

export function canonicalQuestionToMcq(q: CanonicalQuestionRecord): MultipleChoiceQuestion {
  const gradeCode = GRADE_NUM_TO_CODE[q.taxonomy.grade] || "GRADE_12";
  const format = q.format === "essay" ? "short_answer" : q.format || "mcq";
  return {
    id: q.id,
    subjectId: q.taxonomy.subjectId || "math",
    topicId: q.taxonomy.topicTitle || "general",
    trackIds: ["track-lop-12"],
    format,
    questionType: q.questionType || "calculation",
    difficulty: q.difficulty || "thong_hieu",
    grade: gradeCode,
    chapter: q.taxonomy.chapterTitle || "Tổng hợp",
    topic: q.taxonomy.topicTitle || "Chuyên đề",
    questionCategory: q.taxonomy.microSkill || q.taxonomy.topicTitle || "Chuyên đề trọng tâm",
    content: q.content,
    imageUrl: q.mediaUrls?.[0],
    options:
      format === "mcq"
        ? q.options && q.options.length > 0
          ? q.options
          : [
              { id: "A", text: "Phương án A" },
              { id: "B", text: "Phương án B" },
              { id: "C", text: "Phương án C" },
              { id: "D", text: "Phương án D" },
            ]
        : undefined,
    correctOptionId: format === "mcq" ? q.correctOptionId || "A" : undefined,
    statements: format === "true_false" ? q.statements : undefined,
    shortAnswerValue:
      format === "short_answer" ? q.shortAnswerValue || q.essayRubric || "" : undefined,
    explanation: q.explanation || "",
    structuredExplanation: q.structuredExplanation,
  };
}
