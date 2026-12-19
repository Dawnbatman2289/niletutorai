import "server-only";
import type { User } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { jsonError } from "@/lib/security/errors";
import type { Profile } from "@/lib/types/database";

export interface AuthContext {
  user: User;
  profile: Profile | null;
}

export async function getAuthenticatedContext(): Promise<AuthContext | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<Profile>();

  return {
    user,
    profile: profile ?? null,
  };
}

export async function requireUser() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return {
      ok: false as const,
      response: jsonError(401, "UNAUTHORIZED", "Authentication required."),
    };
  }
  return { ok: true as const, ctx };
}

export async function requireAdultUser() {
  const res = await requireUser();
  if (!res.ok) return res;

  const { profile } = res.ctx;
  if (
    !profile?.confirmed_18_plus ||
    !profile.confirmed_18_plus_at ||
    !profile.privacy_accepted_at ||
    !profile.ai_notice_accepted_at
  ) {
    return {
      ok: false as const,
      response: jsonError(
        403,
        "ADULT_GATE_REQUIRED",
        "Complete onboarding (18+ confirmation and privacy/AI notice acceptance) before continuing."
      ),
    };
  }
  return res;
}

export async function requireModeratorOrAdmin() {
  const res = await requireAdultUser();
  if (!res.ok) return res;

  const role = res.ctx.profile?.role;
  if (role !== "moderator" && role !== "admin") {
    return {
      ok: false as const,
      response: jsonError(
        403,
        "FORBIDDEN",
        "Moderator or administrator privileges required."
      ),
    };
  }
  return res;
}

export async function requireAdmin() {
  const res = await requireAdultUser();
  if (!res.ok) return res;

  if (res.ctx.profile?.role !== "admin") {
    return {
      ok: false as const,
      response: jsonError(403, "FORBIDDEN", "Administrator privileges required."),
    };
  }
  return res;
}
