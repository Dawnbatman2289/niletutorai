import { NextResponse } from "next/server";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { UploadCompleteSchema } from "@/features/upload/schemas";
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  computeSha256Hex,
  isValidPdfMagicBytes,
} from "@/features/upload/pdf-utils";
import { inspectPdfPageCount } from "@/features/upload/extract";
import type { FileStatus, MaterialType } from "@/lib/types/database";

export const runtime = "nodejs";

const BUCKET_NAME = "course-files";

interface UploadSessionRecord {
  id: string;
  user_id: string;
  course_id: string;
  expected_sha256: string;
  temp_path: string;
  byte_size: number;
  title: string;
  material_type: MaterialType;
  expires_at: string;
  completed_at: string | null;
}

interface StoredFileRecord {
  id: string;
  sha256: string;
  storage_path: string;
  byte_size: number;
  page_count: number;
  status: FileStatus;
}

interface MaterialRecord {
  id: string;
  uploaded_by?: string | null;
}

async function findStoredFile(
  secret: ReturnType<typeof createSecretSupabaseClient>,
  sha256: string
) {
  return secret
    .from("files")
    .select("id, sha256, storage_path, byte_size, page_count, status")
    .eq("sha256", sha256)
    .maybeSingle<StoredFileRecord>();
}

async function ensureMaterialLink(
  secret: ReturnType<typeof createSecretSupabaseClient>,
  session: UploadSessionRecord,
  userId: string,
  fileId: string
): Promise<{ materialId: string; alreadyLinked: boolean }> {
  const { data: existing, error: lookupError } = await secret
    .from("materials")
    .select("id")
    .eq("course_id", session.course_id)
    .eq("file_id", fileId)
    .maybeSingle<MaterialRecord>();

  if (lookupError) throw new Error(lookupError.message);
  if (existing) return { materialId: existing.id, alreadyLinked: true };

  const { data: material, error: insertError } = await secret
    .from("materials")
    .insert({
      course_id: session.course_id,
      file_id: fileId,
      uploaded_by: userId,
      title: session.title,
      material_type: session.material_type,
      approval_status: "pending",
      rights_confirmed_at: new Date().toISOString(),
    })
    .select("id")
    .single<MaterialRecord>();

  if (!insertError && material) {
    return { materialId: material.id, alreadyLinked: false };
  }

  if (insertError?.code === "23505") {
    const { data: concurrent, error: concurrentLookupError } = await secret
      .from("materials")
      .select("id")
      .eq("course_id", session.course_id)
      .eq("file_id", fileId)
      .maybeSingle<MaterialRecord>();
    if (concurrentLookupError) throw new Error(concurrentLookupError.message);
    if (concurrent) {
      return { materialId: concurrent.id, alreadyLinked: true };
    }
  }

  throw new Error(insertError?.message ?? "Could not link the uploaded PDF.");
}

async function markSessionCompleted(
  secret: ReturnType<typeof createSecretSupabaseClient>,
  sessionId: string,
  userId: string
) {
  const { error } = await secret
    .from("upload_sessions")
    .update({ completed_at: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .is("completed_at", null);

  if (error) throw new Error(error.message);
}

function completionResponse(params: {
  file: StoredFileRecord;
  materialId: string;
  alreadyLinkedToCourse: boolean;
  deduplicated: boolean;
}) {
  return NextResponse.json({
    deduplicated: params.deduplicated,
    alreadyLinkedToCourse: params.alreadyLinkedToCourse,
    fileId: params.file.id,
    materialId: params.materialId,
    fileStatus: params.file.status,
    skipExtraction:
      params.file.status === "ready" || params.file.status === "extracting",
  });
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

  const parsed = UploadCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid upload completion request."
    );
  }

  const userId = auth.ctx.user.id;
  const secret = createSecretSupabaseClient();
  const { data: session, error: sessionError } = await secret
    .from("upload_sessions")
    .select("*")
    .eq("id", parsed.data.uploadSessionId)
    .eq("user_id", userId)
    .maybeSingle<UploadSessionRecord>();

  if (sessionError) {
    return jsonError(500, "UPLOAD_SESSION_LOOKUP_FAILED", sessionError.message);
  }
  if (!session) {
    return jsonError(404, "UPLOAD_SESSION_NOT_FOUND", "Upload session not found.");
  }
  if (session.temp_path !== `temp/${userId}/${session.id}.pdf`) {
    return jsonError(409, "UPLOAD_SESSION_INVALID", "Upload session path is invalid.");
  }

  if (session.completed_at) {
    const { data: file, error: fileError } = await findStoredFile(
      secret,
      session.expected_sha256
    );
    if (fileError) {
      return jsonError(500, "FILE_LOOKUP_FAILED", fileError.message);
    }
    if (!file) {
      return jsonError(
        409,
        "COMPLETED_UPLOAD_MISSING_FILE",
        "The completed upload has no stored PDF record."
      );
    }

    const { data: material, error: materialError } = await secret
      .from("materials")
      .select("id, uploaded_by")
      .eq("course_id", session.course_id)
      .eq("file_id", file.id)
      .maybeSingle<MaterialRecord>();
    if (materialError) {
      return jsonError(500, "MATERIAL_LOOKUP_FAILED", materialError.message);
    }
    if (!material) {
      return jsonError(
        409,
        "COMPLETED_UPLOAD_MISSING_LINK",
        "The completed upload has no course material link."
      );
    }
    return completionResponse({
      file,
      materialId: material.id,
      alreadyLinkedToCourse: material.uploaded_by !== userId,
      deduplicated: true,
    });
  }

  if (Date.parse(session.expires_at) <= Date.now()) {
    return jsonError(410, "UPLOAD_SESSION_EXPIRED", "Upload session has expired.");
  }

  const { data: tempFile, error: downloadError } = await secret.storage
    .from(BUCKET_NAME)
    .download(session.temp_path);

  if (downloadError || !tempFile) {
    return jsonError(
      400,
      "UPLOAD_NOT_FOUND",
      downloadError?.message ?? "The uploaded PDF could not be found."
    );
  }
  if (
    tempFile.size !== session.byte_size ||
    tempFile.size < 1 ||
    tempFile.size > MAX_PDF_BYTES
  ) {
    return jsonError(400, "UPLOAD_SIZE_MISMATCH", "Uploaded PDF size is invalid.");
  }

  const buffer = await tempFile.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!isValidPdfMagicBytes(bytes)) {
    return jsonError(400, "INVALID_PDF", "Uploaded file does not have a valid PDF signature.");
  }

  const actualHash = await computeSha256Hex(bytes);
  if (actualHash !== session.expected_sha256) {
    return jsonError(400, "SHA256_MISMATCH", "Uploaded PDF fingerprint did not match.");
  }

  let pageCount: number;
  try {
    pageCount = await inspectPdfPageCount(bytes);
  } catch {
    return jsonError(
      400,
      "PDF_PARSE_FAILED",
      "PDF could not be parsed. Upload a valid, unencrypted PDF."
    );
  }
  if (pageCount < 1 || pageCount > MAX_PDF_PAGES) {
    return jsonError(
      400,
      "PDF_PAGE_LIMIT",
      `PDF must contain between 1 and ${MAX_PDF_PAGES} pages.`
    );
  }

  const { data: existingFile, error: existingFileError } = await findStoredFile(
    secret,
    actualHash
  );
  if (existingFileError) {
    return jsonError(500, "FILE_LOOKUP_FAILED", existingFileError.message);
  }

  let storedFile = existingFile;
  let deduplicated = Boolean(existingFile);

  if (!storedFile) {
    const storagePath = `files/${actualHash}.pdf`;
    const { error: storageError } = await secret.storage
      .from(BUCKET_NAME)
      .upload(storagePath, new Blob([buffer], { type: "application/pdf" }), {
        contentType: "application/pdf",
        upsert: true,
      });

    if (storageError) {
      const { data: racedFile, error: raceLookupError } = await findStoredFile(
        secret,
        actualHash
      );
      if (raceLookupError) {
        return jsonError(500, "FILE_LOOKUP_FAILED", raceLookupError.message);
      }
      if (!racedFile) {
        return jsonError(500, "STORAGE_FINALIZE_FAILED", storageError.message);
      }
      storedFile = racedFile;
      deduplicated = true;
    } else {
      const { data: createdFile, error: createError } = await secret
        .from("files")
        .insert({
          sha256: actualHash,
          storage_path: storagePath,
          byte_size: tempFile.size,
          page_count: pageCount,
          status: "uploaded",
          uploaded_by: userId,
        })
        .select("id, sha256, storage_path, byte_size, page_count, status")
        .single<StoredFileRecord>();

      if (!createError && createdFile) {
        storedFile = createdFile;
      } else if (createError?.code === "23505") {
        const { data: racedFile, error: raceLookupError } = await findStoredFile(
          secret,
          actualHash
        );
        if (raceLookupError) {
          return jsonError(500, "FILE_LOOKUP_FAILED", raceLookupError.message);
        }
        if (!racedFile) {
          return jsonError(500, "FILE_CREATE_FAILED", createError.message);
        }
        storedFile = racedFile;
        deduplicated = true;
      } else {
        return jsonError(
          500,
          "FILE_CREATE_FAILED",
          createError?.message ?? "Could not create the PDF record."
        );
      }
    }
  }

  let materialLink: { materialId: string; alreadyLinked: boolean };
  try {
    materialLink = await ensureMaterialLink(secret, session, userId, storedFile.id);
  } catch (error) {
    return jsonError(
      500,
      "MATERIAL_LINK_FAILED",
      error instanceof Error ? error.message : "Could not link PDF to course."
    );
  }

  const { error: removeTempError } = await secret.storage
    .from(BUCKET_NAME)
    .remove([session.temp_path]);
  if (removeTempError) {
    return jsonError(500, "TEMP_CLEANUP_FAILED", removeTempError.message);
  }

  try {
    await markSessionCompleted(secret, session.id, userId);
  } catch (error) {
    return jsonError(
      500,
      "UPLOAD_SESSION_UPDATE_FAILED",
      error instanceof Error ? error.message : "Could not complete upload session."
    );
  }

  return completionResponse({
    file: storedFile,
    materialId: materialLink.materialId,
    alreadyLinkedToCourse: materialLink.alreadyLinked,
    deduplicated,
  });
}
