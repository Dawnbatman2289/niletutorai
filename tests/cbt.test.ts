import { describe, expect, it } from "vitest";
import {
  CbtResponseSchema,
  gradeExam,
  selectTopicPages,
  type ExamSession,
} from "../src/features/cbt/schema";
import {
  CBT_QUEUE_STORAGE_KEY,
  enqueueSubmission,
  examStorageKey,
  readSubmissionQueue,
  recoverExamSession,
  removeQueuedSubmission,
  saveExamSession,
  type CbtStorage,
  type ExamSubmission,
} from "../src/features/cbt/session";

class MemoryStorage implements CbtStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const question = {
  question: "Which law relates force, mass, and acceleration?",
  options: [
    "Newton's second law",
    "Newton's first law",
    "Newton's third law",
    "The law of gravitation",
  ],
  correctIndex: 0,
  explanation: "The slide defines the relation as force equals mass times acceleration.",
  sourcePage: 3,
};

const session: ExamSession = {
  sessionId: "9b7cb111-0813-4f34-991f-99cdf070fbe4",
  materialId: "39d816ec-1c73-4bfc-a0e3-44bd1e7a8978",
  questions: Array.from({ length: 5 }, (_, index) => ({
    question: question.question,
    options: question.options,
    sourcePage: question.sourcePage,
    id: `c5e0457e-020b-4c8f-a01a-5e8a493e0a0${index}`,
  })),
  answers: { "0": 0, "1": 2, "2": null, "3": 3, "4": 0 },
  flaggedQuestions: [1, 3],
  currentIndex: 2,
  secondsRemaining: 217,
  status: "in_progress",
};

describe("CBT response validation", () => {
  it("accepts supported questions and rejects option lists that are not exactly four", () => {
    const valid = { questions: Array.from({ length: 5 }, () => question) };
    expect(CbtResponseSchema.safeParse(valid).success).toBe(true);
    expect(
      CbtResponseSchema.safeParse({
        questions: Array.from({ length: 5 }, () => ({
          ...question,
          options: question.options.slice(0, 3),
        })),
      }).success
    ).toBe(false);
  });

  it("rejects invalid answer indexes and missing source pages", () => {
    expect(
      CbtResponseSchema.safeParse({
        questions: Array.from({ length: 5 }, () => ({
          ...question,
          correctIndex: 4,
        })),
      }).success
    ).toBe(false);
    expect(
      CbtResponseSchema.safeParse({
        questions: Array.from({ length: 5 }, () => ({
          ...question,
          sourcePage: 0,
        })),
      }).success
    ).toBe(false);
  });
});

describe("CBT grading", () => {
  it("grades deterministically, counting unanswered responses as incorrect", () => {
    const grade = gradeExam(
      [{ correctIndex: 0 }, { correctIndex: 1 }, { correctIndex: 2 }],
      { "0": 0, "1": 3, "2": null }
    );
    expect(grade).toEqual({
      score: 1,
      total: 3,
      percentage: 33,
      correctQuestionIndexes: [0],
      incorrectQuestionIndexes: [1, 2],
    });
  });
});

describe("CBT offline recovery and submission queue", () => {
  it("recovers the complete saved exam state after refresh", () => {
    const storage = new MemoryStorage();
    saveExamSession(storage, session);
    expect(storage.getItem(examStorageKey(session.materialId))).not.toBeNull();
    const recovered = recoverExamSession(storage, session.materialId);
    expect(recovered).toEqual(session);
    expect(recovered?.questions[0]).not.toHaveProperty("correctIndex");
    expect(recovered?.questions[0]).not.toHaveProperty("explanation");
  });

  it("queues an offline result and removes it after successful sync", () => {
    const storage = new MemoryStorage();
    const submission: ExamSubmission = {
      sessionId: session.sessionId,
      materialId: session.materialId,
      answers: session.answers,
    };

    enqueueSubmission(storage, submission);
    enqueueSubmission(storage, submission);
    expect(storage.getItem(CBT_QUEUE_STORAGE_KEY)).toBeTruthy();
    expect(readSubmissionQueue(storage)).toEqual([submission]);

    removeQueuedSubmission(storage, submission.sessionId);
    expect(readSubmissionQueue(storage)).toEqual([]);
  });
});

describe("CBT topic focus", () => {
  it("ranks pages containing topic terms and returns no unrelated pages", () => {
    const pages = [
      { page_number: 1, text: "Introduction to mechanics." },
      { page_number: 2, text: "Newton's laws relate force and motion." },
      { page_number: 3, text: "Force causes acceleration; mass is measured in kilograms." },
    ];
    expect(selectTopicPages(pages, "force acceleration").map((page) => page.page_number))
      .toEqual([3, 2]);
    expect(selectTopicPages(pages, "thermodynamics")).toEqual([]);
  });
});
