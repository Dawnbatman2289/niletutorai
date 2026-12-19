import { ExamSessionSchema, type ExamSession } from "./schema";
import { z } from "zod";

export const ExamSubmissionSchema = z.object({
  sessionId: z.string().uuid(),
  materialId: z.string().uuid(),
  answers: z.record(z.string().regex(/^\d+$/), z.number().int().min(0).max(3).nullable()),
});

export type ExamSubmission = z.infer<typeof ExamSubmissionSchema>;

export interface CbtStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const CBT_QUEUE_STORAGE_KEY = "nile-cbt-pending-submissions";
export const CBT_SECONDS_PER_QUESTION = 60;

export function examStorageKey(materialId: string): string {
  return `nile-cbt-session:${materialId}`;
}

export function saveExamSession(
  storage: CbtStorage,
  session: ExamSession
): void {
  const parsed = ExamSessionSchema.safeParse(session);
  if (!parsed.success) {
    throw new Error("Cannot save an invalid CBT session.");
  }
  storage.setItem(examStorageKey(session.materialId), JSON.stringify(parsed.data));
}

export function recoverExamSession(
  storage: CbtStorage,
  materialId: string
): ExamSession | null {
  const serialized = storage.getItem(examStorageKey(materialId));
  if (serialized === null) return null;

  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("Saved CBT session is not valid JSON.");
  }
  const parsed = ExamSessionSchema.safeParse(value);
  if (!parsed.success || parsed.data.materialId !== materialId) {
    throw new Error("Saved CBT session is invalid or belongs to another material.");
  }
  return parsed.data;
}

export function readSubmissionQueue(storage: CbtStorage): ExamSubmission[] {
  const serialized = storage.getItem(CBT_QUEUE_STORAGE_KEY);
  if (serialized === null) return [];

  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("Saved CBT submission queue is not valid JSON.");
  }
  if (!Array.isArray(value)) {
    throw new Error("Saved CBT submission queue has an invalid format.");
  }
  const parsed = z.array(ExamSubmissionSchema).safeParse(value);
  if (!parsed.success) {
    throw new Error("Saved CBT submission queue contains invalid data.");
  }
  return parsed.data;
}

export function enqueueSubmission(
  storage: CbtStorage,
  submission: ExamSubmission
): void {
  const queue = readSubmissionQueue(storage).filter(
    (item) => item.sessionId !== submission.sessionId
  );
  queue.push(submission);
  storage.setItem(CBT_QUEUE_STORAGE_KEY, JSON.stringify(queue));
}

export function removeQueuedSubmission(
  storage: CbtStorage,
  sessionId: string
): void {
  const queue = readSubmissionQueue(storage).filter(
    (submission) => submission.sessionId !== sessionId
  );
  if (queue.length === 0) {
    storage.removeItem(CBT_QUEUE_STORAGE_KEY);
  } else {
    storage.setItem(CBT_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  }
}
