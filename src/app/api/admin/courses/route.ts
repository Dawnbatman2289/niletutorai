import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";

const CreateCourseSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,4}\s?\d{3}$/, "Course code must look like MTH 101"),
  title: z.string().trim().max(200).default(""),
  level: z.coerce
    .number()
    .int()
    .refine((v) => [100, 200, 300, 400, 500, 600].includes(v)),
  semester: z.enum(["first", "second"]).nullable().default(null),
});

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = CreateCourseSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid course payload."
    );
  }

  const normalizedCode = parsed.data.code.replace(/^([A-Z]{2,4})\s*(\d{3})$/, "$1 $2");
  const secret = createSecretSupabaseClient();
  const { data: course, error } = await secret
    .from("courses")
    .insert({
      code: normalizedCode,
      title: parsed.data.title,
      level: parsed.data.level,
      semester: parsed.data.semester,
    })
    .select("*")
    .single();

  if (error) {
    return jsonError(409, "COURSE_CREATE_FAILED", error.message);
  }

  return NextResponse.json({ course }, { status: 201 });
}
