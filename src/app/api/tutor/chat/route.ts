import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  buildSlideContext,
  getPageRetrievalPlan,
} from "@/features/tutor/retrieval";
import { consumeAiQuota, logAiUsage } from "@/lib/security/quotas";
import { TUTOR_SYSTEM_INSTRUCTION } from "@/lib/ai/prompts/tutor";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { getServerEnv } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const ChatRequestSchema = z.object({
  materialId: z.string().uuid(),
  fileId: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(8)
    .default([]),
});

interface AccessibleMaterial {
  file_id: string;
}

interface FileMetadata {
  id: string;
  status: string;
}

interface RetrievedPage {
  id: string;
  page_number: number;
  text: string;
}

const RetrievedPagesSchema = z.array(
  z.object({
    id: z.string().uuid(),
    page_number: z.number().int().positive(),
    text: z.string(),
  })
);

const MODEL = "gemini-3.8-flash";

function sseEvent(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  event: string,
  payload: unknown
) {
  controller.enqueue(
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
  );
}

function sourcePages(pages: RetrievedPage[]) {
  return pages.map((page) => page.page_number);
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

  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid tutor request."
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data: material, error: materialError } = await supabase
    .from("materials")
    .select("file_id")
    .eq("id", parsed.data.materialId)
    .maybeSingle<AccessibleMaterial>();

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
    .maybeSingle<FileMetadata>();

  if (fileError) {
    return jsonError(500, "FILE_LOOKUP_FAILED", fileError.message);
  }
  if (!file) {
    return jsonError(404, "FILE_NOT_FOUND", "Material PDF was not found.");
  }
  if (file.status !== "ready") {
    return jsonError(
      409,
      "MATERIAL_NOT_READY",
      "Page extraction is not complete for this material yet."
    );
  }

  const retrievalPlan = getPageRetrievalPlan(parsed.data.question);
  let pages: RetrievedPage[];
  if (retrievalPlan.strategy === "overview") {
    const { data, error } = await supabase
      .from("file_pages")
      .select("id, page_number, text")
      .eq("file_id", material.file_id)
      .order("page_number", { ascending: true })
      .limit(retrievalPlan.limit)
      .returns<RetrievedPage[]>();

    if (error) {
      return jsonError(500, "PAGE_RETRIEVAL_FAILED", error.message);
    }
    pages = data ?? [];
  } else {
    const { data, error } = await supabase.rpc("search_file_pages", {
      p_file_id: material.file_id,
      p_query: parsed.data.question,
      p_limit: retrievalPlan.limit,
    });

    if (error) {
      return jsonError(500, "PAGE_RETRIEVAL_FAILED", error.message);
    }
    const result = RetrievedPagesSchema.safeParse(data);
    if (!result.success) {
      return jsonError(
        500,
        "PAGE_RETRIEVAL_INVALID",
        "Page search returned an invalid result."
      );
    }
    pages = result.data;
  }

  const pageNumbers = sourcePages(pages);
  const encoder = new TextEncoder();
  const streamAbort = new AbortController();
  const abortStream = () => streamAbort.abort(request.signal.reason);
  request.signal.addEventListener("abort", abortStream, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        sseEvent(controller, encoder, "sources", { pages: pageNumbers });
        if (pages.length === 0) {
          sseEvent(controller, encoder, "token", {
            text: "The uploaded slides do not cover this question.",
          });
          sseEvent(controller, encoder, "done", {});
          controller.close();
          return;
        }

        const quota = await consumeAiQuota(auth.ctx.user.id, "tutor");
        if (!quota.allowed) {
          const status = quota.reason === "ai_disabled" ? 503 : 429;
          sseEvent(controller, encoder, "error", {
            message:
              status === 503
                ? "AI tutoring is temporarily disabled."
                : "Your daily tutor quota has been reached.",
            status,
          });
          controller.close();
          return;
        }

        const env = getServerEnv();
        const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
        const slideContext = buildSlideContext(pages);
        const context = slideContext;
        const history = parsed.data.history
          .map(({ role, content }) => `${role === "user" ? "Student" : "Tutor"}: ${content}`)
          .join("\n");
        const input = [
          history ? `Prior conversation (not a source of facts):\n${history}` : "",
          `Current question:\n${parsed.data.question}`,
          `Provided slide excerpts:\n${context}`,
        ]
          .filter(Boolean)
          .join("\n\n");

        const interactionStream = await ai.interactions.create(
          {
            model: MODEL,
            input,
            system_instruction: TUTOR_SYSTEM_INSTRUCTION,
            store: false,
            stream: true,
            generation_config: {
              thinking_level: "low",
              max_output_tokens: 2048,
            },
          },
          { fetchOptions: { signal: streamAbort.signal } }
        );

        let failed = false;
        for await (const event of interactionStream) {
          if (streamAbort.signal.aborted) return;
          if (event.event_type === "step.delta" && event.delta.type === "text") {
            sseEvent(controller, encoder, "token", { text: event.delta.text });
          } else if (event.event_type === "error") {
            failed = true;
            sseEvent(controller, encoder, "error", {
              message: event.error?.message ?? "Tutor response failed.",
            });
            break;
          } else if (
            event.event_type === "interaction.completed" &&
            event.interaction.status !== "completed"
          ) {
            failed = true;
            sseEvent(controller, encoder, "error", {
              message: "Tutor response ended before completion. Please retry.",
            });
            break;
          }
        }

        if (!streamAbort.signal.aborted) {
          await logAiUsage({
            userId: auth.ctx.user.id,
            endpoint: "tutor",
            model: MODEL,
            status: failed ? "error" : "success",
          });
          if (!failed) sseEvent(controller, encoder, "done", {});
          controller.close();
        }
      } catch (error) {
        if (streamAbort.signal.aborted) return;
        console.error("Tutor response stream failed:", error);
        await logAiUsage({
          userId: auth.ctx.user.id,
          endpoint: "tutor",
          model: MODEL,
          status: "error",
        });
        sseEvent(controller, encoder, "error", {
          message: "The tutor could not complete this response. Please retry.",
        });
        controller.close();
      } finally {
        request.signal.removeEventListener("abort", abortStream);
      }
    },
    cancel() {
      streamAbort.abort();
      request.signal.removeEventListener("abort", abortStream);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
