"use client";

import { useEffect } from "react";
import {
  CbtSyncResponseSchema,
  ExamSessionSchema,
} from "@/features/cbt/schema";
import {
  examStorageKey,
  readSubmissionQueue,
  removeQueuedSubmission,
  saveExamSession,
  type ExamSubmission,
} from "@/features/cbt/session";

export function CbtOfflineSync() {
  useEffect(() => {
    let active = true;
    let syncing = false;

    const flush = async () => {
      if (!active || syncing || !window.navigator.onLine) return;
      syncing = true;
      try {
        const queue = readSubmissionQueue(window.localStorage);
        for (const submission of queue) {
          if (!active) return;
          try {
            const response = await fetchSubmission(submission);
            if (!response.ok) {
              const message = await readErrorMessage(response);
              console.error("Queued CBT result sync failed:", message);
              continue;
            }
            const result = CbtSyncResponseSchema.safeParse(await response.json());
            if (!result.success) {
              console.error("Queued CBT result sync returned an invalid response.");
              continue;
            }
            removeQueuedSubmission(window.localStorage, submission.sessionId);
            const stored = window.localStorage.getItem(
              examStorageKey(submission.materialId)
            );
            if (stored) {
              try {
                const session = ExamSessionSchema.safeParse(JSON.parse(stored));
                if (session.success && session.data.sessionId === submission.sessionId) {
                  saveExamSession(window.localStorage, {
                    ...session.data,
                    score: result.data.score,
                    review: result.data.review,
                  });
                }
              } catch (error) {
                console.error("Could not save the synced CBT review:", error);
              }
            }
            window.dispatchEvent(
              new CustomEvent("nile-cbt-sync", {
                detail: {
                  sessionId: submission.sessionId,
                  message: "Result synced to your account.",
                  result: result.data,
                },
              })
            );
          } catch (error) {
            console.error("Queued CBT result sync failed:", error);
          }
        }
      } catch (error) {
        console.error("Could not read the queued CBT results:", error);
      } finally {
        syncing = false;
      }
    };

    queueMicrotask(() => void flush());
    window.addEventListener("online", flush);
    return () => {
      active = false;
      window.removeEventListener("online", flush);
    };
  }, []);

  return null;
}

async function fetchSubmission(submission: ExamSubmission): Promise<Response> {
  return fetch("/api/cbt/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(submission),
  });
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null &&
      "message" in body.error &&
      typeof body.error.message === "string"
    ) {
      return body.error.message;
    }
  } catch (error) {
    console.error("Could not read the CBT sync error response:", error);
  }
  return `Request failed with status ${response.status}.`;
}
