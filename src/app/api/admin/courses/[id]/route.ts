import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";

const UpdateCourseSchema = z.object({
  title: z.string().trim().max(200).optional(),
  level: z.coerce
    .number()
    .int()
    .refine((v) => [100, 200, 300, 400, 500, 600].includes(v))
    .optional(),
  semester: z.enum(["first", "second"]).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = UpdateCourseSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid course update."
    );
  }

  const secret = createSecretSupabaseClient();
  const { data: course, error } = await secret
    .from("courses")
    .update(parsed.data)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return jsonError(500, "COURSE_UPDATE_FAILED", error.message);
  }

  return NextResponse.json({ course });
}
