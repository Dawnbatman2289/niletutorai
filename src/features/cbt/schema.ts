import { z } from "zod";

export const CbtQuestionSchema = z.object({
  question: z.string().trim().min(8).max(1000),
  options: z
    .array(z.string().trim().min(1).max(500))
    .length(4)
    .refine(
      (options) => new Set(options.map((option) => option.toLowerCase())).size === 4,
      "Answer options must be distinct."
    ),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(5).max(1500),
  sourcePage: z.number().int().positive(),
});

export const CbtResponseSchema = z.object({
  questions: z.array(CbtQuestionSchema).min(5).max(20),
});

export const ExamQuestionSchema = CbtQuestionSchema.extend({
  id: z.string().uuid(),
}).pick({
  id: true,
  question: true,
  options: true,
  sourcePage: true,
});

export const ExamReviewQuestionSchema = CbtQuestionSchema.extend({
  id: z.string().uuid(),
  answer: z.number().int().min(0).max(3).nullable(),
});

export const CbtSyncResponseSchema = z.object({
  score: z.number().int().min(0),
  total: z.number().int().positive(),
  percentage: z.number().int().min(0).max(100),
  correctQuestionIndexes: z.array(z.number().int().min(0)),
  incorrectQuestionIndexes: z.array(z.number().int().min(0)),
  review: z.array(ExamReviewQuestionSchema),
  alreadySubmitted: z.boolean(),
});

export const ExamSessionSchema = z.object({
  sessionId: z.string().uuid(),
  materialId: z.string().uuid(),
  questions: z.array(ExamQuestionSchema).min(5).max(20),
  answers: z.record(z.string(), z.number().int().min(0).max(3).nullable()),
  flaggedQuestions: z.array(z.number().int().min(0)),
  currentIndex: z.number().int().min(0),
  secondsRemaining: z.number().int().min(0),
  status: z.enum(["in_progress", "submitted"]),
  score: z.number().int().min(0).optional(),
  submittedAt: z.string().datetime().optional(),
  review: z.array(ExamReviewQuestionSchema).optional(),
});

export type CbtQuestion = z.infer<typeof CbtQuestionSchema>;
export type ExamQuestion = z.infer<typeof ExamQuestionSchema>;
export type ExamReviewQuestion = z.infer<typeof ExamReviewQuestionSchema>;
export type CbtSyncResponse = z.infer<typeof CbtSyncResponseSchema>;
export type ExamSession = z.infer<typeof ExamSessionSchema>;

export interface ExamGrade {
  score: number;
  total: number;
  percentage: number;
  correctQuestionIndexes: number[];
  incorrectQuestionIndexes: number[];
}

export function gradeExam(
  questions: readonly { correctIndex: number }[],
  answers: Readonly<Record<string, number | null>>
): ExamGrade {
  const correctQuestionIndexes: number[] = [];
  const incorrectQuestionIndexes: number[] = [];

  questions.forEach((question, index) => {
    if (answers[String(index)] === question.correctIndex) {
      correctQuestionIndexes.push(index);
    } else {
      incorrectQuestionIndexes.push(index);
    }
  });

  const total = questions.length;
  const score = correctQuestionIndexes.length;
  return {
    score,
    total,
    percentage: total === 0 ? 0 : Math.round((score / total) * 100),
    correctQuestionIndexes,
    incorrectQuestionIndexes,
  };
}

export function selectTopicPages<T extends { page_number: number; text: string }>(
  pages: readonly T[],
  topic: string
): T[] {
  const terms = topic
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length > 1);
  if (terms.length === 0) return [...pages];

  return pages
    .map((page) => ({
      page,
      relevance: terms.reduce(
        (score, term) =>
          score + (page.text.toLowerCase().includes(term) ? 1 : 0),
        0
      ),
    }))
    .filter(({ relevance }) => relevance > 0)
    .sort(
      (left, right) =>
        right.relevance - left.relevance ||
        left.page.page_number - right.page.page_number
    )
    .slice(0, 30)
    .map(({ page }) => page);
}
