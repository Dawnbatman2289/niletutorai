"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Flag, RotateCcw, Send } from "lucide-react";
import {
  CbtSyncResponseSchema,
  ExamSessionSchema,
  type ExamReviewQuestion,
  type ExamSession,
} from "@/features/cbt/schema";
import {
  enqueueSubmission,
  readSubmissionQueue,
  recoverExamSession,
  removeQueuedSubmission,
  saveExamSession,
  type ExamSubmission,
} from "@/features/cbt/session";

interface CbtSimulatorProps {
  materialId: string;
  fileId: string;
  availablePages: number[];
  onCitation: (pageNumber: number) => void;
}

const GenerateResponseSchema = ExamSessionSchema.pick({
  sessionId: true,
  materialId: true,
  questions: true,
  secondsRemaining: true,
});

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function CbtSimulator({
  materialId,
  fileId,
  availablePages,
  onCitation,
}: CbtSimulatorProps) {
  const [session, setSession] = useState<ExamSession | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [questionCount, setQuestionCount] = useState(10);
  const [topic, setTopic] = useState("");
  const [pageStart, setPageStart] = useState("");
  const [pageEnd, setPageEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const sessionRef = useRef<ExamSession | null>(null);
  const submitLock = useRef(false);

  const applySession = useCallback(
    (next: ExamSession) => {
      sessionRef.current = next;
      try {
        saveExamSession(window.localStorage, next);
      } catch (saveError) {
        setError(
          saveError instanceof Error
            ? saveError.message
            : "Could not save your CBT progress locally."
        );
      }
      setSession(next);
    },
    []
  );

  const syncSubmission = useCallback(
    async (submission: ExamSubmission) => {
      if (!window.navigator.onLine) {
        setSyncMessage("Offline — your result is queued on this device.");
        return false;
      }
      const response = await fetch("/api/cbt/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "object" &&
          body.error !== null &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Could not sync this exam result.";
        throw new Error(message);
      }
      const parsed = CbtSyncResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new Error("Server returned an invalid CBT sync result.");
      }
      removeQueuedSubmission(window.localStorage, submission.sessionId);
      setSyncMessage("Result synced to your account.");
      const current = sessionRef.current;
      if (current?.sessionId === submission.sessionId) {
        applySession({
          ...current,
          score: parsed.data.score,
          review: parsed.data.review,
        });
      }
      return true;
    },
    [applySession]
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const recovered = recoverExamSession(window.localStorage, materialId);
        if (recovered) {
          sessionRef.current = recovered;
          setSession(recovered);
        }
      } catch (recoveryError) {
        setError(
          recoveryError instanceof Error
            ? recoveryError.message
            : "Could not recover the saved CBT session."
        );
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [materialId]);

  useEffect(() => {
    function handleSync(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      const detail = event.detail as {
        sessionId?: unknown;
        message?: unknown;
        result?: unknown;
      };
      if (
        detail.sessionId === sessionRef.current?.sessionId &&
        typeof detail.message === "string"
      ) {
        setSyncMessage(detail.message);
        const result = CbtSyncResponseSchema.safeParse(detail.result);
        const current = sessionRef.current;
        if (result.success && current) {
          applySession({
            ...current,
            score: result.data.score,
            review: result.data.review,
          });
        }
      }
    }
    window.addEventListener("nile-cbt-sync", handleSync);
    return () => window.removeEventListener("nile-cbt-sync", handleSync);
  }, [applySession]);

  const submitSession = useCallback(
    async (base: ExamSession) => {
      if (submitLock.current || base.status !== "in_progress") return;
      submitLock.current = true;
      const submittedAt = new Date().toISOString();
      const completed: ExamSession = {
        ...base,
        secondsRemaining: 0,
        status: "submitted",
        submittedAt,
      };
      applySession(completed);
      const submission: ExamSubmission = {
        sessionId: base.sessionId,
        materialId: base.materialId,
        answers: base.answers,
      };
      try {
        enqueueSubmission(window.localStorage, submission);
      } catch (syncError) {
        setError(
          syncError instanceof Error
            ? `Could not queue the result locally: ${syncError.message}`
            : "Could not queue the result locally."
        );
      }
      try {
        await syncSubmission(submission);
      } catch (syncError) {
        setSyncMessage(
          syncError instanceof Error
            ? `Sync pending: ${syncError.message}`
            : "Sync pending — will retry when you are online."
        );
      } finally {
        submitLock.current = false;
      }
    },
    [applySession, syncSubmission]
  );

  useEffect(() => {
    if (!hydrated || session?.status !== "in_progress") return;
    const timer = window.setInterval(() => {
      const current = sessionRef.current;
      if (!current || current.status !== "in_progress") return;
      if (current.secondsRemaining <= 1) {
        void submitSession({ ...current, secondsRemaining: 0 });
      } else {
        applySession({
          ...current,
          secondsRemaining: current.secondsRemaining - 1,
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [applySession, hydrated, session?.status, submitSession]);

  async function startExam() {
    setBusy(true);
    setError(null);
    setSyncMessage(null);
    try {
      const response = await fetch("/api/cbt/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          materialId,
          fileId,
          questionCount,
          ...(topic.trim() ? { topic: topic.trim() } : {}),
          ...(pageStart && pageEnd
            ? { pageStart: Number(pageStart), pageEnd: Number(pageEnd) }
            : {}),
        }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "object" &&
          body.error !== null &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Could not generate the exam.";
        throw new Error(message);
      }
      const result = GenerateResponseSchema.safeParse(body);
      if (!result.success || result.data.materialId !== materialId) {
        throw new Error("Exam generation returned an invalid session.");
      }
      const next = ExamSessionSchema.parse({
        ...result.data,
        answers: Object.fromEntries(
          result.data.questions.map((_, index) => [String(index), null])
        ),
        flaggedQuestions: [],
        currentIndex: 0,
        status: "in_progress",
      });
      submitLock.current = false;
      applySession(next);
    } catch (startError) {
      setError(
        startError instanceof Error
          ? startError.message
          : "Could not start the CBT exam."
      );
    } finally {
      setBusy(false);
    }
  }

  function updateSession(update: (current: ExamSession) => ExamSession) {
    const current = sessionRef.current;
    if (!current || current.status !== "in_progress") return;
    applySession(update(current));
  }

  if (!hydrated) {
    return <p className="text-sm text-slate-500">Checking saved exam progress…</p>;
  }

  if (!session || session.status === "submitted") {
    const queued =
      session?.status === "submitted"
        ? (() => {
            try {
              return readSubmissionQueue(window.localStorage).some(
                (item) => item.sessionId === session.sessionId
              );
            } catch {
              return true;
            }
          })()
        : false;

    return (
      <div className="space-y-4">
        {session?.status === "submitted" ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold">Exam review</h3>
                {session.review ? (
                  <p className="text-sm text-slate-600 dark:text-zinc-400">
                    Score: {session.score ?? 0}/{session.review.length} (
                    {Math.round(((session.score ?? 0) / session.review.length) * 100)}%)
                  </p>
                ) : (
                  <p role="status" className="text-sm text-slate-600 dark:text-zinc-400">
                    {queued
                      ? "Your exam was submitted offline. The answer review will appear after the result syncs."
                      : "Waiting for the server to return your answer review."}
                  </p>
                )}
              </div>
            </div>
            {syncMessage && (
              <p role="status" className="text-xs text-slate-600 dark:text-zinc-400">
                {syncMessage}
              </p>
            )}
            {queued && !syncMessage && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                Result is queued on this device and will sync when online.
              </p>
            )}
            {session.review && (
              <div className="space-y-3">
                {session.review.map((question, index) => (
                  <ReviewQuestion
                    key={question.id}
                    question={question}
                    index={index}
                    onCitation={onCitation}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-3">
            <h3 className="font-semibold">Practice with a timed CBT</h3>
            {session?.status === "in_progress" && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm dark:border-sky-900 dark:bg-sky-950">
                A saved exam is ready to resume: {session.questions.length} questions,{" "}
                {formatTime(session.secondsRemaining)} remaining.
                <button
                  type="button"
                  onClick={() => applySession(session)}
                  className="ml-2 min-h-[40px] rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white"
                >
                  Resume exam
                </button>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium">
                <span>Question count (5–20)</span>
                <input
                  type="number"
                  min={5}
                  max={20}
                  value={questionCount}
                  onChange={(event) =>
                    setQuestionCount(
                      Math.min(20, Math.max(5, Number(event.target.value) || 5))
                    )
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-zinc-700"
                />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Topic focus (optional)</span>
                <input
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  maxLength={160}
                  placeholder="e.g. Newton's laws"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-zinc-700"
                />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>First page (optional)</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, ...availablePages)}
                  value={pageStart}
                  onChange={(event) => setPageStart(event.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-zinc-700"
                />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Last page (optional)</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, ...availablePages)}
                  value={pageEnd}
                  onChange={(event) => setPageEnd(event.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-zinc-700"
                />
              </label>
            </div>
            {Boolean(pageStart) !== Boolean(pageEnd) && (
              <p className="text-xs text-rose-600" role="alert">
                Enter both page bounds to focus on a page range.
              </p>
            )}
            <button
              type="button"
              onClick={startExam}
              disabled={busy || (Boolean(pageStart) !== Boolean(pageEnd))}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <RotateCcw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              {busy ? "Generating exam…" : "Generate CBT exam"}
            </button>
          </section>
        )}
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      </div>
    );
  }

  const question = session.questions[session.currentIndex];
  if (!question) {
    return <p role="alert" className="text-sm text-rose-600">Saved exam question is unavailable.</p>;
  }

  return (
    <section className="space-y-4" aria-label="CBT exam">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          Question {session.currentIndex + 1} of {session.questions.length}
        </p>
        <p
          aria-live="polite"
          className={`rounded-full px-3 py-1 text-sm font-semibold ${
            session.secondsRemaining <= 60
              ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
              : "bg-slate-100 dark:bg-zinc-800"
          }`}
        >
          {formatTime(session.secondsRemaining)}
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 p-4 dark:border-zinc-800">
        <p className="font-medium leading-relaxed">{question.question}</p>
        <div className="mt-4 space-y-2">
          {question.options.map((option, optionIndex) => {
            const selected = session.answers[String(session.currentIndex)] === optionIndex;
            return (
              <button
                key={`${question.id}-${optionIndex}`}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  updateSession((current) => ({
                    ...current,
                    answers: {
                      ...current.answers,
                      [String(current.currentIndex)]: optionIndex,
                    },
                  }))
                }
                className={`min-h-[48px] w-full rounded-xl border px-3 py-2 text-left text-sm ${
                  selected
                    ? "border-sky-600 bg-sky-50 dark:bg-sky-950"
                    : "border-slate-200 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-800"
                }`}
              >
                <span className="mr-2 font-semibold">{String.fromCharCode(65 + optionIndex)}.</span>
                {option}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() =>
            updateSession((current) => ({
              ...current,
              flaggedQuestions: current.flaggedQuestions.includes(current.currentIndex)
                ? current.flaggedQuestions.filter((index) => index !== current.currentIndex)
                : [...current.flaggedQuestions, current.currentIndex],
            }))
          }
          aria-pressed={session.flaggedQuestions.includes(session.currentIndex)}
          className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-medium dark:border-zinc-700"
        >
          <Flag className="h-4 w-4" />
          {session.flaggedQuestions.includes(session.currentIndex)
            ? "Unflag question"
            : "Flag for review"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            disabled={session.currentIndex === 0}
            onClick={() =>
              updateSession((current) => ({
                ...current,
                currentIndex: Math.max(0, current.currentIndex - 1),
              }))
            }
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm disabled:opacity-40 dark:border-zinc-700"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={session.currentIndex === session.questions.length - 1}
            onClick={() =>
              updateSession((current) => ({
                ...current,
                currentIndex: Math.min(
                  current.questions.length - 1,
                  current.currentIndex + 1
                ),
              }))
            }
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm disabled:opacity-40 dark:border-zinc-700"
          >
            Next
          </button>
        </div>
        <button
          type="button"
          onClick={() => void submitSession(session)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          <Send className="h-4 w-4" />
          Submit exam
        </button>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Question navigation">
        {session.questions.map((item, index) => (
          <button
            key={item.id}
            type="button"
            aria-label={`Go to question ${index + 1}`}
            aria-current={index === session.currentIndex ? "step" : undefined}
            onClick={() => updateSession((current) => ({ ...current, currentIndex: index }))}
            className={`h-10 min-w-10 rounded-lg border px-2 text-xs ${
              index === session.currentIndex
                ? "border-sky-600 bg-sky-50 font-bold dark:bg-sky-950"
                : "border-slate-200 dark:border-zinc-800"
            }`}
          >
            {index + 1}
            {session.flaggedQuestions.includes(index) ? " ⚑" : ""}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    </section>
  );
}


function ReviewQuestion({
  question,
  index,
  onCitation,
}: {
  question: ExamReviewQuestion;
  index: number;
  onCitation: (pageNumber: number) => void;
}) {
  return (
    <article className="rounded-xl border border-slate-200 p-3 dark:border-zinc-800">
      <h4 className="text-sm font-semibold">
        {index + 1}. {question.question}
      </h4>
      <ul className="mt-2 space-y-1 text-xs">
        {question.options.map((option, optionIndex) => (
          <li
            key={`${question.id}-review-${optionIndex}`}
            className={
              optionIndex === question.correctIndex
                ? "font-semibold text-emerald-700 dark:text-emerald-300"
                : optionIndex === question.answer
                  ? "text-rose-700 dark:text-rose-300"
                  : "text-slate-600 dark:text-zinc-400"
            }
          >
            {String.fromCharCode(65 + optionIndex)}. {option}
            {optionIndex === question.correctIndex ? " — correct" : ""}
            {optionIndex === question.answer && question.answer !== question.correctIndex
              ? " — your answer"
              : ""}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
        {question.explanation}
      </p>
      <button
        type="button"
        onClick={() => onCitation(question.sourcePage)}
        className="mt-2 inline-flex min-h-[36px] items-center rounded-full border border-sky-300 px-3 text-xs font-semibold text-sky-800 hover:bg-sky-50 dark:border-sky-800 dark:text-sky-300 dark:hover:bg-sky-950"
      >
        [Page {question.sourcePage}]
      </button>
    </article>
  );
}
