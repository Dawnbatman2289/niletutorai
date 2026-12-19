import { z } from "zod";
import { gradeExam } from "@/features/cbt/schema";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const SyncRequestSchema = z.object({
  sessionId: z.string().uuid(),
  materialId: z.string().uuid(),
  answers: z.record(z.string(), z.number().int().min(0).max(3).nullable()),
});

interface AttemptRow {
  id: string;
  course_id: string;
  question_ids: unknown;
  ends_at: string;
  status: "in_progress" | "submitted" | "expired";
  score: number | null;
  total_questions: number;
  answers: unknown;
}

interface QuestionRow {
  id: string;
  file_id: string;
  prompt: string;
  options: unknown;
  page_ref: number;
}

interface KeyRow {
  question_id: string;
  correct_option_id: string | null;
  explanation: string;
}

export async function POST(request: Request) {
  const auth = await requireAdultUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  const parsed = SyncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "VALIDATION_ERROR", "Invalid CBT submission.");
  }

  const sessionClient = await createServerSupabaseClient();
  const { data: material, error: materialError } = await sessionClient
    .from("materials")
    .select("id, file_id, course_id")
    .eq("id", parsed.data.materialId)
    .maybeSingle<{ id: string; file_id: string; course_id: string }>();
  if (materialError) {
    return jsonError(500, "MATERIAL_LOOKUP_FAILED", materialError.message);
  }
  if (!material) {
    return jsonError(404, "MATERIAL_NOT_FOUND", "Selected material was not found.");
  }

  const secret = createSecretSupabaseClient();
  const { data: attempt, error: attemptError } = await secret
    .from("exam_attempts")
    .select("id, course_id, question_ids, ends_at, status, score, total_questions, answers")
    .eq("id", parsed.data.sessionId)
    .eq("user_id", auth.ctx.user.id)
    .maybeSingle<AttemptRow>();
  if (attemptError) {
    return jsonError(500, "ATTEMPT_LOOKUP_FAILED", attemptError.message);
  }
  if (!attempt || attempt.course_id !== material.course_id) {
    return jsonError(404, "ATTEMPT_NOT_FOUND", "Exam attempt was not found.");
  }
  if (!Array.isArray(attempt.question_ids) || attempt.question_ids.length !== attempt.total_questions) {
    return jsonError(409, "ATTEMPT_INVALID", "Exam attempt data is incomplete.");
  }
  const questionIds = attempt.question_ids.filter(
    (id): id is string => typeof id === "string"
  );
  if (questionIds.length !== attempt.question_ids.length) {
    return jsonError(409, "ATTEMPT_INVALID", "Exam attempt questions are invalid.");
  }

  const { data: questions, error: questionsError } = await secret
    .from("questions")
    .select("id, file_id, prompt, options, page_ref")
    .in("id", questionIds)
    .returns<QuestionRow[]>();
  if (questionsError) {
    return jsonError(500, "QUESTIONS_LOOKUP_FAILED", questionsError.message);
  }
  if (
    !questions ||
    questions.length !== questionIds.length ||
    questions.some((question) => question.file_id !== material.file_id)
  ) {
    return jsonError(409, "ATTEMPT_INVALID", "Exam questions do not match this material.");
  }
  const { data: keys, error: keysError } = await secret
    .from("question_keys")
    .select("question_id, correct_option_id, explanation")
    .in("question_id", questionIds)
    .returns<KeyRow[]>();
  if (keysError) {
    return jsonError(500, "ANSWER_KEY_LOOKUP_FAILED", keysError.message);
  }
  if (!keys || keys.length !== questionIds.length) {
    return jsonError(409, "ANSWER_KEY_MISSING", "Exam answer keys are unavailable.");
  }

  const questionById = new Map(questions.map((question) => [question.id, question]));
  const keyByQuestion = new Map(
    keys.map((key) => [key.question_id, key])
  );
  const orderedQuestions = questionIds.map((id) => ({
    correctIndex: Number(keyByQuestion.get(id)?.correct_option_id),
  }));
  if (orderedQuestions.some((question) => question.correctIndex < 0 || question.correctIndex > 3)) {
    return jsonError(409, "ANSWER_KEY_INVALID", "Exam answer keys are invalid.");
  }
  let submittedAnswers = parsed.data.answers;
  if (attempt.status === "submitted") {
    const savedAnswers = z
      .record(z.string(), z.number().int().min(0).max(3).nullable())
      .safeParse(attempt.answers);
    if (!savedAnswers.success) {
      return jsonError(409, "ATTEMPT_INVALID", "Saved exam answers are invalid.");
    }
    submittedAnswers = savedAnswers.data;
  }
  const grade = gradeExam(orderedQuestions, submittedAnswers);
  const review = [];
  for (const [index, id] of questionIds.entries()) {
    const question = questionById.get(id);
    const key = keyByQuestion.get(id);
    const correctIndex = orderedQuestions[index]?.correctIndex;
    if (!question || !key || correctIndex === undefined) {
      return jsonError(409, "ATTEMPT_INVALID", "Exam review data is incomplete.");
    }
    const options = z.array(z.string()).length(4).safeParse(question.options);
    if (!options.success || question.page_ref < 1) {
      return jsonError(409, "ATTEMPT_INVALID", "Exam review data is invalid.");
    }
    review.push({
      id,
      question: question.prompt,
      options: options.data,
      correctIndex,
      explanation: key.explanation,
      sourcePage: question.page_ref,
      answer: submittedAnswers[String(index)] ?? null,
    });
  }
  if (attempt.status !== "submitted") {
    const now = new Date();
    const { error: updateError } = await secret
      .from("exam_attempts")
      .update({
        answers: parsed.data.answers,
        score: grade.score,
        submitted_at: now.toISOString(),
        is_late_sync: now.getTime() > new Date(attempt.ends_at).getTime(),
        status: "submitted",
      })
      .eq("id", attempt.id)
      .eq("user_id", auth.ctx.user.id)
      .eq("status", "in_progress");
    if (updateError) {
      return jsonError(500, "ATTEMPT_SAVE_FAILED", updateError.message);
    }
  }
  return Response.json({
    score: grade.score,
    total: grade.total,
    percentage: grade.percentage,
    correctQuestionIndexes: grade.correctQuestionIndexes,
    incorrectQuestionIndexes: grade.incorrectQuestionIndexes,
    review,
    alreadySubmitted: attempt.status === "submitted",
  });
}
