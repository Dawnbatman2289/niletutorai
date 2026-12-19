import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(1, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required"),
});

const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SECRET_KEY: z.string().min(1, "SUPABASE_SECRET_KEY is required"),
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),
  GEMINI_TUTOR_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  GEMINI_LIGHT_MODEL: z.string().min(1).default("gemini-3.8-flash"),
});

export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
  );
}

export function getPublicEnv() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim(),
  });
  if (!parsed.success) {
    throw new Error(
      `Invalid public environment configuration: ${parsed.error.issues
        .map((i) => i.message)
        .join("; ")}`
    );
  }
  return parsed.data;
}

export function getServerEnv() {
  const tutorModel =
    process.env.GEMINI_TUTOR_MODEL?.trim() ||
    process.env.GEMINI_MODEL_REASONING?.trim() ||
    "gemini-3.8-flash";
  const lightModel =
    process.env.GEMINI_LIGHT_MODEL?.trim() ||
    process.env.GEMINI_MODEL_LIGHT?.trim() ||
    "gemini-3.8-flash";

  const parsed = serverEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim(),
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY?.trim(),
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim(),
    GEMINI_TUTOR_MODEL: tutorModel,
    GEMINI_LIGHT_MODEL: lightModel,
  });

  if (!parsed.success) {
    throw new Error(
      `Invalid server environment configuration: ${parsed.error.issues
        .map((i) => i.message)
        .join("; ")}`
    );
  }
  return parsed.data;
}

export function getSupabaseServerEnv() {
  const publicEnv = getPublicEnv();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error("SUPABASE_SECRET_KEY is required");
  }
  return {
    ...publicEnv,
    SUPABASE_SECRET_KEY: secretKey,
  };
}

/**
 * Enforces per-model minimum thinking level constraints verified from Gemini API docs:
 * - gemini-3.8-flash and gemini-4-hydrogen reject "minimal" (400 INVALID_ARGUMENT), so clamp to "low".
 * - gemini-3.5-flash-lite supports "minimal" through "high".
 */
export function resolveThinkingLevel(
  modelId: string,
  preferred: ThinkingLevel = "minimal"
): ThinkingLevel {
  const normalized = modelId.toLowerCase();
  const supportsMinimal = normalized.includes("flash-lite");
  if (!supportsMinimal && preferred === "minimal") {
    return "low";
  }
  return preferred;
}
