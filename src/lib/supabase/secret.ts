import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerEnv } from "@/lib/env";

/**
 * Secret-key Supabase client (bypasses RLS).
 * Every caller MUST explicitly verify auth, ownership, or moderator/admin role before mutating or returning data.
 */
export function createSecretSupabaseClient() {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } =
    getSupabaseServerEnv();

  return createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
