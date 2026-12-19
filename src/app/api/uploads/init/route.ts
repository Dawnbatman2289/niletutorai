import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { UploadInitSchema } from "@/features/upload/schemas";
import { planUploadInit, type ExistingFileCandidate } from "@/features/upload/dedup";
import { getPublicEnv } from "@/lib/env";

const BUCKET_NAME = "course-files";

export async function POST(request: Request) {
  const auth = await requireAdultUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = UploadInitSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid upload request."
    );
  }

  const { courseId, sha256, byteSize, title, materialType } = parsed.data;
  const userId = auth.ctx.user.id;
  const secret = createSecretSupabaseClient();

  // Verify course exists
  const { data: course, error: courseErr } = await secret
    .from("courses")
    .select("id")
    .eq("id", courseId)
    .maybeSingle();

  if (courseErr) {
    return jsonError(500, "COURSE_LOOKUP_FAILED", courseErr.message);
  }
  if (!course) {
    return jsonError(404, "COURSE_NOT_FOUND", "Selected course was not found.");
  }

  // Clean up any expired temp upload sessions for this user (best-effort)
  const { error: cleanupErr } = await secret
    .from("upload_sessions")
    .delete()
    .eq("user_id", userId)
    .is("completed_at", null)
    .lt("expires_at", new Date().toISOString());
  if (cleanupErr) {
    console.error("Failed to clean up expired upload sessions:", cleanupErr.message);
  }

  // Check if file with same SHA-256 already exists
  const { data: existingFile, error: existingFileErr } = await secret
    .from("files")
    .select("id, sha256, status, page_count")
    .eq("sha256", sha256)
    .maybeSingle<ExistingFileCandidate>();
  if (existingFileErr) {
    return jsonError(500, "FILE_LOOKUP_FAILED", existingFileErr.message);
  }

  const uploadSessionId = randomUUID();
  const plan = planUploadInit({
    existingFile: existingFile ?? null,
    userId,
    uploadSessionId,
    byteSize,
  });

  if (plan.kind === "deduplicated") {
    // Check if this course already links to the same file
    const { data: existingLink, error: existingLinkErr } = await secret
      .from("materials")
      .select("id, approval_status")
      .eq("course_id", courseId)
      .eq("file_id", plan.fileId)
      .maybeSingle();
    if (existingLinkErr) {
      return jsonError(500, "MATERIAL_LOOKUP_FAILED", existingLinkErr.message);
    }

    if (existingLink) {
      return NextResponse.json({
        deduplicated: true,
        alreadyLinkedToCourse: true,
        materialId: existingLink.id,
        fileId: plan.fileId,
        fileStatus: plan.fileStatus,
        skipExtraction: plan.skipExtraction,
      });
    }

    const { data: material, error: matErr } = await secret
      .from("materials")
      .insert({
        course_id: courseId,
        file_id: plan.fileId,
        uploaded_by: userId,
        title,
        material_type: materialType,
        approval_status: "pending",
        rights_confirmed_at: new Date().toISOString(),
      })
      .select("id, approval_status")
      .single();

    if (matErr || !material) {
      return jsonError(
        500,
        "MATERIAL_LINK_FAILED",
        matErr?.message ?? "Could not link deduplicated file to course."
      );
    }

    return NextResponse.json({
      deduplicated: true,
      alreadyLinkedToCourse: false,
      materialId: material.id,
      fileId: plan.fileId,
      fileStatus: plan.fileStatus,
      skipExtraction: plan.skipExtraction,
    });
  }

  // Create upload session & signed upload token for temp path
  const { error: sessionErr } = await secret.from("upload_sessions").insert({
    id: uploadSessionId,
    user_id: userId,
    course_id: courseId,
    expected_sha256: sha256,
    temp_path: plan.tempPath,
    byte_size: byteSize,
    title,
    material_type: materialType,
  });

  if (sessionErr) {
    return jsonError(500, "UPLOAD_SESSION_FAILED", sessionErr.message);
  }

  const { data: signed, error: signErr } = await secret.storage
    .from(BUCKET_NAME)
    .createSignedUploadUrl(plan.tempPath, { upsert: true });

  if (signErr || !signed) {
    return jsonError(
      500,
      "SIGNED_URL_FAILED",
      signErr?.message ?? "Failed to create signed upload URL."
    );
  }

  const { NEXT_PUBLIC_SUPABASE_URL } = getPublicEnv();
  const projectRef = new URL(NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];

  return NextResponse.json({
    deduplicated: false,
    uploadSessionId,
    transport: plan.transport,
    bucket: BUCKET_NAME,
    tempPath: plan.tempPath,
    signedUrl: signed.signedUrl,
    token: signed.token,
    tusEndpoint: projectRef
      ? `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
      : `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
  });
}
