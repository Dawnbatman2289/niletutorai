import { NextResponse } from "next/server";
import { requireModeratorOrAdmin } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import { ModerateMaterialSchema } from "@/features/upload/schemas";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireModeratorOrAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = ModerateMaterialSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid moderation payload."
    );
  }

  const secret = createSecretSupabaseClient();
  const { data: existing, error: fetchErr } = await secret
    .from("materials")
    .select("id, file_id")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return jsonError(404, "MATERIAL_NOT_FOUND", "Material not found.");
  }

  if (parsed.data.action === "approve" || parsed.data.action === "reject") {
    const approvalStatus =
      parsed.data.action === "approve" ? "approved" : "rejected";
    const { data: updated, error: updateErr } = await secret
      .from("materials")
      .update({
        approval_status: approvalStatus,
        rejection_reason:
          parsed.data.action === "reject" ? parsed.data.reason ?? null : null,
        reviewed_by: auth.ctx.user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr) {
      return jsonError(500, "MODERATION_FAILED", updateErr.message);
    }

    return NextResponse.json({ material: updated });
  }

  // action === "remove": delete only this course material link; only delete file + storage if orphaned
  const { error: delErr } = await secret.from("materials").delete().eq("id", id);
  if (delErr) {
    return jsonError(500, "DELETE_FAILED", delErr.message);
  }

  const { count } = await secret
    .from("materials")
    .select("id", { count: "exact", head: true })
    .eq("file_id", existing.file_id);

  let orphanFileDeleted = false;
  if ((count ?? 0) === 0) {
    const { data: fileRow } = await secret
      .from("files")
      .select("id, storage_path")
      .eq("id", existing.file_id)
      .maybeSingle();

    if (fileRow?.storage_path) {
      await secret.storage.from("course-files").remove([fileRow.storage_path]);
    }
    await secret.from("files").delete().eq("id", existing.file_id);
    orphanFileDeleted = true;
  }

  return NextResponse.json({ removed: true, orphanFileDeleted });
}
