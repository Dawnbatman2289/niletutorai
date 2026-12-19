import { NextResponse } from "next/server";
import { requireAdultUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdultUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  // Enforce visibility via RLS-bound user client first
  const supabase = await createServerSupabaseClient();
  const { data: material, error } = await supabase
    .from("materials")
    .select("id, title, files(id, storage_path, byte_size)")
    .eq("id", id)
    .maybeSingle();

  if (error || !material) {
    return jsonError(404, "NOT_FOUND", "Material not found or access denied.");
  }

  const fileRel = Array.isArray(material.files)
    ? material.files[0]
    : material.files;

  if (!fileRel?.storage_path) {
    return jsonError(404, "FILE_MISSING", "Associated file record is missing.");
  }

  const secret = createSecretSupabaseClient();
  const { data: signed, error: signErr } = await secret.storage
    .from("course-files")
    .createSignedUrl(fileRel.storage_path, 60, {
      download: `${material.title.replace(/[^a-zA-Z0-9._ -]/g, "_")}.pdf`,
    });

  if (signErr || !signed) {
    return jsonError(
      500,
      "SIGNED_DOWNLOAD_FAILED",
      signErr?.message ?? "Could not generate download link."
    );
  }

  return NextResponse.json({
    url: signed.signedUrl,
    byteSize: fileRel.byte_size,
    expiresInSeconds: 60,
  });
}
