import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeAiQuota } from "@/lib/security/quotas";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { ProcessFileSchema } from "@/features/upload/schemas";
import {
  cleanExtractedPageText,
  needsOcrForPage,
} from "@/features/upload/pdf-utils";
import { extractPdfPageTexts } from "@/features/upload/extract";
import { transcribePdfPageWithGemini } from "@/features/upload/ocr";
import { getServerEnv } from "@/lib/env";
import type { FileStatus, PageExtractMethod } from "@/lib/types/database";

export const runtime = "nodejs";
export const maxDuration = 300;

const FileIdSchema = z.string().uuid();

interface ProcessableFile {
  id: string;
  storage_path: string;
  page_count: number;
  status: FileStatus;
  next_page_to_process: number;
}

interface PageMaterial {
  id: string;
  uploaded_by: string | null;
}

function quotaResponse(reason: string) {
  if (reason === "ai_disabled") {
    return jsonError(503, "AI_DISABLED", "AI processing is temporarily disabled.");
  }
  if (reason.endsWith("quota_exceeded")) {
    return jsonError(429, "OCR_QUOTA_EXCEEDED", "Daily OCR quota has been reached.");
  }
  return jsonError(403, "OCR_NOT_ALLOWED", "OCR processing is not currently allowed.");
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdultUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const parsedId = FileIdSchema.safeParse(id);
  if (!parsedId.success) {
    return jsonError(400, "INVALID_FILE_ID", "Invalid file ID.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsedBody = ProcessFileSchema.safeParse(body);
  if (!parsedBody.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsedBody.error.issues[0]?.message ?? "Invalid extraction request."
    );
  }

  const secret = createSecretSupabaseClient();
  const { data: ownedLinks, error: linksError } = await secret
    .from("materials")
    .select("id, uploaded_by")
    .eq("file_id", parsedId.data)
    .returns<PageMaterial[]>();

  if (linksError) {
    return jsonError(500, "MATERIAL_LOOKUP_FAILED", linksError.message);
  }

  const role = auth.ctx.profile?.role;
  const isModerator = role === "moderator" || role === "admin";
  if (!ownedLinks?.length || (!isModerator && !ownedLinks.some(
    (material) => material.uploaded_by === auth.ctx.user.id
  ))) {
    return jsonError(404, "FILE_NOT_FOUND", "PDF file not found.");
  }

  const { data: file, error: fileError } = await secret
    .from("files")
    .select("id, storage_path, page_count, status, next_page_to_process")
    .eq("id", parsedId.data)
    .maybeSingle<ProcessableFile>();

  if (fileError) {
    return jsonError(500, "FILE_LOOKUP_FAILED", fileError.message);
  }
  if (!file) {
    return jsonError(404, "FILE_NOT_FOUND", "PDF file not found.");
  }

  if (file.status === "ready") {
    return NextResponse.json({
      status: "ready",
      processedPages: file.page_count,
      totalPages: file.page_count,
    });
  }
  if (file.page_count < 1) {
    return jsonError(409, "INVALID_PAGE_COUNT", "PDF has no pages to extract.");
  }

  const firstPage = file.next_page_to_process;
  if (firstPage > file.page_count) {
    const { error: readyError } = await secret
      .from("files")
      .update({ status: "ready", failure_reason: null })
      .eq("id", file.id)
      .eq("next_page_to_process", firstPage);
    if (readyError) {
      return jsonError(500, "FILE_STATE_UPDATE_FAILED", readyError.message);
    }
    return NextResponse.json({
      status: "ready",
      processedPages: file.page_count,
      totalPages: file.page_count,
    });
  }

  const pageNumbers = Array.from(
    {
      length: Math.min(parsedBody.data.batchSize, file.page_count - firstPage + 1),
    },
    (_, index) => firstPage + index
  );
  const lastPage = pageNumbers[pageNumbers.length - 1]!;

  const { data: started, error: startError } = await secret
    .from("files")
    .update({ status: "extracting", failure_reason: null })
    .eq("id", file.id)
    .eq("next_page_to_process", firstPage)
    .select("id")
    .maybeSingle();
  if (startError) {
    return jsonError(500, "FILE_STATE_UPDATE_FAILED", startError.message);
  }
  if (!started) {
    return jsonError(
      409,
      "EXTRACTION_ALREADY_ADVANCED",
      "Another request advanced PDF extraction. Retry to get the latest status."
    );
  }

  const failExtraction = async (reason: string) => {
    const { data: updated, error } = await secret
      .from("files")
      .update({ status: "failed", failure_reason: reason })
      .eq("id", file.id)
      .eq("next_page_to_process", firstPage)
      .select("id")
      .maybeSingle();
    if (error) {
      return jsonError(500, "FILE_STATE_UPDATE_FAILED", error.message);
    }
    if (!updated) {
      return jsonError(
        409,
        "EXTRACTION_ALREADY_ADVANCED",
        "Another request advanced PDF extraction. Retry to get the latest status."
      );
    }
    return jsonError(502, "PAGE_EXTRACTION_FAILED", reason);
  };

  const { data: pdf, error: downloadError } = await secret.storage
    .from("course-files")
    .download(file.storage_path);
  if (downloadError || !pdf) {
    return failExtraction(
      downloadError?.message ?? "Stored PDF could not be downloaded."
    );
  }

  let pageTexts: string[];
  try {
    pageTexts = await extractPdfPageTexts(
      new Uint8Array(await pdf.arrayBuffer()),
      pageNumbers
    );
  } catch {
    return failExtraction("PDF page text extraction failed. Retry processing.");
  }

  const rows: {
    file_id: string;
    page_number: number;
    text: string;
    method: PageExtractMethod;
  }[] = [];

  let gemini: GoogleGenAI | null = null;

  for (let index = 0; index < pageTexts.length; index += 1) {
    const pageNumber = pageNumbers[index]!;
    let text = cleanExtractedPageText(pageTexts[index]!);
    let method: PageExtractMethod = "text";

    if (parsedBody.data.enableOcr && needsOcrForPage(text).needsOcr) {
      const quota = await consumeAiQuota(auth.ctx.user.id, "ocr_pages");
      if (!quota.allowed) return quotaResponse(quota.reason);

      if (!gemini) {
        try {
          const env = getServerEnv();
          gemini = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
        } catch {
          return failExtraction(
            "OCR requires valid server-side Gemini and Supabase configuration."
          );
        }
      }

      try {
        text = await transcribePdfPageWithGemini(
          gemini,
          new Uint8Array(await pdf.arrayBuffer()),
          pageNumber
        );
      } catch {
        return failExtraction(
          `OCR failed on page ${pageNumber}. Retry processing after checking the AI configuration.`
        );
      }
      method = "ocr";
    }

    rows.push({
      file_id: file.id,
      page_number: pageNumber,
      text,
      method,
    });
  }

  const { error: pageWriteError } = await secret
    .from("file_pages")
    .upsert(rows, { onConflict: "file_id,page_number" });
  if (pageWriteError) {
    return failExtraction(pageWriteError.message);
  }

  const status = lastPage === file.page_count ? "ready" : "extracting";
  const { data: updated, error: updateError } = await secret
    .from("files")
    .update({
      next_page_to_process: lastPage + 1,
      status,
      failure_reason: null,
    })
    .eq("id", file.id)
    .eq("next_page_to_process", firstPage)
    .select("id")
    .maybeSingle();

  if (updateError) {
    return jsonError(500, "FILE_STATE_UPDATE_FAILED", updateError.message);
  }
  if (!updated) {
    return jsonError(
      409,
      "EXTRACTION_ALREADY_ADVANCED",
      "Another request advanced PDF extraction. Retry to get the latest status."
    );
  }

  return NextResponse.json({
    status,
    processedPages: lastPage,
    totalPages: file.page_count,
  });
}
