import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, ShieldAlert } from "lucide-react";
import { getAuthenticatedContext } from "@/lib/security/auth";
import { SignOutButton } from "@/components/SignOutButton";

export default async function ProfilePage() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) redirect("/auth/login");
  if (!ctx.profile?.confirmed_18_plus) redirect("/onboarding");

  const { profile, user } = ctx;

  return (
    <main className="py-6 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Student Profile</h1>
          <p className="text-xs text-slate-600 dark:text-zinc-400">
            Account details, 18+ compliance status, and session controls.
          </p>
        </div>
        <SignOutButton />
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Full Name</p>
            <p className="font-medium">{profile.full_name || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Email</p>
            <p className="font-medium">{user.email || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Department</p>
            <p className="font-medium">{profile.department || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Level</p>
            <p className="font-medium">{profile.level ? `${profile.level}L` : "—"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Matric Number</p>
            <p className="font-medium">{profile.matric_no || "Not provided"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Role</p>
            <p className="font-medium capitalize">{profile.role}</p>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-3 dark:border-zinc-800 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            18+ verified ({profile.confirmed_18_plus_at?.slice(0, 10)}) • NDPA 2023 &
            AI notices accepted
          </span>
        </div>
      </section>

      {(profile.role === "moderator" || profile.role === "admin") && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <div>
                <h2 className="text-sm font-semibold">Moderation & Staff Tools</h2>
                <p className="text-xs text-slate-600 dark:text-zinc-300">
                  Review pending PDF uploads and course material reports.
                </p>
              </div>
            </div>
            <Link
              href="/admin/moderation"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Open Queue
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
