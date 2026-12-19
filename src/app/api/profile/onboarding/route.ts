import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/security/auth";
import { jsonError } from "@/lib/security/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const OnboardingSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  department: z.string().trim().min(2, "Department is required").max(120),
  level: z.coerce
    .number()
    .int()
    .refine((v) => [100, 200, 300, 400, 500, 600].includes(v), {
      message: "Level must be 100, 200, 300, 400, 500, or 600",
    }),
  matricNo: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  confirmed18Plus: z.literal(true, {
    error: "You must confirm that you are 18 years or older to use Nile Archive.",
  }),
  privacyAccepted: z.literal(true, {
    error: "You must accept the privacy notice (Nigeria Data Protection Act 2023).",
  }),
  aiNoticeAccepted: z.literal(true, {
    error: "You must acknowledge the AI data processing and accuracy notice.",
  }),
});

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = OnboardingSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid onboarding input."
    );
  }

  const now = new Date().toISOString();
  const supabase = await createServerSupabaseClient();

  const { data: updated, error } = await supabase
    .from("profiles")
    .upsert(
      {
        id: auth.ctx.user.id,
        full_name: parsed.data.fullName,
        department: parsed.data.department,
        level: parsed.data.level,
        matric_no: parsed.data.matricNo,
        confirmed_18_plus: true,
        confirmed_18_plus_at: now,
        privacy_accepted_at: now,
        ai_notice_accepted_at: now,
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();

  if (error) {
    return jsonError(500, "PROFILE_UPDATE_FAILED", error.message);
  }

  return NextResponse.json({ profile: updated });
}
