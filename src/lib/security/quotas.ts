import "server-only";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";

export type AiEndpoint = "tutor" | "theory" | "cbt_gen" | "ocr_pages";

export interface QuotaCheckResult {
  allowed: boolean;
  reason: string;
  remaining: number;
  dailyLimit: number;
}

/**
 * Atomically consumes daily AI quota for a user and checks global ceiling + kill switch + 18+ gate.
 */
export async function consumeAiQuota(
  userId: string,
  endpoint: AiEndpoint,
  units = 1
): Promise<QuotaCheckResult> {
  const secret = createSecretSupabaseClient();
  const { data, error } = await secret.rpc("consume_ai_quota", {
    p_user_id: userId,
    p_endpoint: endpoint,
    p_units: units,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    throw new Error(error?.message ?? "Failed to evaluate AI quota");
  }

  const row = data[0] as {
    allowed: boolean;
    reason: string;
    remaining: number;
    daily_limit: number;
  };

  return {
    allowed: Boolean(row.allowed),
    reason: row.reason,
    remaining: Number(row.remaining ?? 0),
    dailyLimit: Number(row.daily_limit ?? 0),
  };
}

export async function logAiUsage(params: {
  userId: string | null;
  endpoint: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  units?: number;
  status: "success" | "error" | "quota_blocked";
}) {
  const secret = createSecretSupabaseClient();
  await secret.from("ai_usage").insert({
    user_id: params.userId,
    endpoint: params.endpoint,
    model: params.model,
    input_tokens: params.inputTokens ?? 0,
    output_tokens: params.outputTokens ?? 0,
    units: params.units ?? 1,
    status: params.status,
  });
}
