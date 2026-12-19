import { createHash, randomUUID } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  CbtResponseSchema,
  selectTopicPages,
} from "@/features/cbt/schema";
import { CBT_SECONDS_PER_QUESTION } from "@/features/cbt/session";
import { CBT_GENERATION_SYSTEM_INSTRUCTION } from "@/lib/ai/prompts/cbt";
import { getServerEnv } from "@/lib/env";
import { consumeAiQuota, logAiUsage } from "@/lib/security/quotas";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const GenerateRequestSchema = z
  .object({
    materialId: z.string().uuid(),
    fileId: z.string().uuid().optional(),
    questionCount: z.number().int().min(5).max(20).default(10),
    topic: z.string().trim().min(2).max(160).optional(),
    pageStart: z.number().int().positive().max(200).optional(),
    pageEnd: z.number().int().positive().max(200).optional(),
  })
  .refine(
    (value) =>
      (value.pageStart === undefined && value.pageEnd === undefined) ||
      (value.pageStart !== undefined &&
        value.pageEnd !== undefined &&
        value.pageEnd >= value.pageStart &&
        value.pageEnd - value.pageStart <= 79),
    { message: "Provide a valid page range of no more than 80 pages." }
  );

interface MaterialRow {
  id: string;
  file_id: string;
  course_id: string;
  title: string;
}

interface PageRow {
  id: string;
  page_number: number;
  text: string;
}

const MODEL = "gemini-3.8-flash";
const GeneratedQuestionsSchema = z.toJSONSchema(CbtResponseSchema);

function makeQuestionHash(requestId: string, index: number, prompt: string) {
  return createHash("sha256")
    .update(`${requestId}:${index}:${prompt}`)
    .digest("hex");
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
  const parsed = GenerateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid CBT generation request."
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data: material, error: materialError } = await supabase
    .from("materials")
    .select("id, file_id, course_id, title")
    .eq("id", parsed.data.materialId)
    .maybeSingle<MaterialRow>();

  if (materialError) {
    return jsonError(500, "MATERIAL_LOOKUP_FAILED", materialError.message);
  }
  if (!material || (parsed.data.fileId && parsed.data.fileId !== material.file_id)) {
    return jsonError(404, "MATERIAL_NOT_FOUND", "Selected material was not found.");
  }

  const { data: file, error: fileError } = await supabase
    .from("files")
    .select("id, status")
    .eq("id", material.file_id)
    .maybeSingle<{ id: string; status: string }>();
  if (fileError) {
    return jsonError(500, "FILE_LOOKUP_FAILED", fileError.message);
  }
  if (!file) return jsonError(404, "FILE_NOT_FOUND", "Material PDF was not found.");
  if (file.status !== "ready") {
    return jsonError(409, "MATERIAL_NOT_READY", "Page extraction is not complete.");
  }

  let pageQuery = supabase
    .from("file_pages")
    .select("id, page_number, text")
    .eq("file_id", material.file_id)
    .order("page_number", { ascending: true })
    .limit(200);
  if (parsed.data.pageStart !== undefined && parsed.data.pageEnd !== undefined) {
    pageQuery = pageQuery
      .gte("page_number", parsed.data.pageStart)
      .lte("page_number", parsed.data.pageEnd);
  }
  const { data: rawPages, error: pagesError } =
    await pageQuery.returns<PageRow[]>();
  if (pagesError) {
    return jsonError(500, "PAGE_RETRIEVAL_FAILED", pagesError.message);
  }

  const nonemptyPages = (rawPages ?? []).filter((page) => page.text.trim().length > 0);
  const pages = parsed.data.topic
    ? selectTopicPages(nonemptyPages, parsed.data.topic)
    : nonemptyPages;
  if (pages.length === 0) {
    return jsonError(
      422,
      "NO_SOURCE_PAGES",
      "No extracted slide pages match the selected topic or page range."
    );
  }

  let quota;
  try {
    quota = await consumeAiQuota(auth.ctx.user.id, "cbt_gen");
  } catch (error) {
    console.error("CBT quota check failed:", error);
    return jsonError(500, "QUOTA_CHECK_FAILED", "Could not check the CBT quota.");
  }
  if (!quota.allowed) {
    const status = quota.reason === "ai_disabled" ? 503 : 429;
    return jsonError(
      status,
      status === 503 ? "AI_DISABLED" : "QUOTA_EXCEEDED",
      status === 503
        ? "AI question generation is temporarily disabled."
        : "Your daily CBT generation quota has been reached."
    );
  }

  const slideContext = pages
    .map((page) => `[Page ${page.page_number}]\n${page.text.slice(0, 3000)}`)
    .join("\n\n")
    .slice(0, 50000);
  const focus = [
    parsed.data.topic ? `Topic focus: ${parsed.data.topic}` : "",
    parsed.data.pageStart !== undefined
      ? `Page range: ${parsed.data.pageStart}-${parsed.data.pageEnd}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const ai = new GoogleGenAI({ apiKey: getServerEnv().GEMINI_API_KEY });
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: `${focus ? `${focus}\n\n` : ""}Generate exactly ${
        parsed.data.questionCount
      } multiple-choice questions from these excerpts:\n\n${slideContext}`,
      system_instruction: CBT_GENERATION_SYSTEM_INSTRUCTION,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: GeneratedQuestionsSchema,
      },
      generation_config: { thinking_level: "low", max_output_tokens: 8192 },
    });

    if (!interaction.output_text) {
      throw new Error("Gemini returned no structured question output.");
    }
    let responseJson: unknown;
    try {
      responseJson = JSON.parse(interaction.output_text);
    } catch {
      throw new Error("Gemini returned malformed JSON.");
    }
    const generated = CbtResponseSchema.safeParse(responseJson);
    if (
      !generated.success ||
      generated.data.questions.length !== parsed.data.questionCount ||
      generated.data.questions.some(
        (question) => !pages.some((page) => page.page_number === question.sourcePage)
      )
    ) {
      throw new Error("Generated questions failed strict source/schema validation.");
    }

    const secret = createSecretSupabaseClient();
    const requestId = randomUUID();
    const questionRows = generated.data.questions.map((question, index) => ({
      file_id: material.file_id,
      type: "mcq",
      prompt: question.question,
      options: question.options,
      topic: parsed.data.topic ?? "Slide-grounded CBT",
      difficulty: "medium",
      page_ref: question.sourcePage,
      content_hash: makeQuestionHash(requestId, index, question.question),
    }));
    const { data: savedQuestions, error: insertQuestionsError } = await secret
      .from("questions")
      .insert(questionRows)
      .select("id");
    if (insertQuestionsError || !savedQuestions || savedQuestions.length !== questionRows.length) {
      throw new Error(
        insertQuestionsError?.message ?? "Could not save generated questions."
      );
    }

    const questionIds = savedQuestions.map((question) => question.id as string);
    const keyRows = generated.data.questions.map((question, index) => ({
      question_id: questionIds[index],
      correct_option_id: String(question.correctIndex),
      explanation: question.explanation,
      source_quote:
        pages.find((page) => page.page_number === question.sourcePage)?.text.slice(0, 2000) ??
        "",
    }));
    const { error: insertKeysError } = await secret
      .from("question_keys")
      .insert(keyRows);
    if (insertKeysError) {
      await secret.from("questions").delete().in("id", questionIds);
      throw new Error(insertKeysError.message);
    }

    const now = new Date();
    const endsAt = new Date(
      now.getTime() +
      parsed.data.questionCount * CBT_SECONDS_PER_QUESTION * 1000
    );
    const { data: attempt, error: attemptError } = await secret
      .from("exam_attempts")
      .insert({
        user_id: auth.ctx.user.id,
        course_id: material.course_id,
        question_ids: questionIds,
        option_orders: {},
        started_at: now.toISOString(),
        ends_at: endsAt.toISOString(),
        total_questions: questionIds.length,
      })
      .select("id")
      .single<{ id: string }>();
    if (attemptError || !attempt) {
      await secret.from("question_keys").delete().in("question_id", questionIds);
      await secret.from("questions").delete().in("id", questionIds);
      throw new Error(attemptError?.message ?? "Could not create exam attempt.");
    }

    await logAiUsage({
      userId: auth.ctx.user.id,
      endpoint: "cbt_gen",
      model: MODEL,
      status: "success",
    });
    const questions = generated.data.questions.map((question, index) => ({
      question: question.question,
      options: question.options,
      sourcePage: question.sourcePage,
      id: questionIds[index],
    }));
    return Response.json({
      sessionId: attempt.id,
      materialId: material.id,
      questions,
      secondsRemaining:
        parsed.data.questionCount * CBT_SECONDS_PER_QUESTION,
    });
  } catch (error) {
    console.error("CBT question generation failed:", error);
    await logAiUsage({
      userId: auth.ctx.user.id,
      endpoint: "cbt_gen",
      model: MODEL,
      status: "error",
    });
    return jsonError(
      502,
      "CBT_GENERATION_FAILED",
      error instanceof Error ? error.message : "Could not generate the exam."
    );
  }
}
