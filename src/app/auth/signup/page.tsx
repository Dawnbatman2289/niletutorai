"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmed18Plus, setConfirmed18Plus] = useState(false);
  const [acceptedNotices, setAcceptedNotices] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!confirmed18Plus) {
      setError("You must confirm that you are 18 years or older to register.");
      return;
    }
    if (!acceptedNotices) {
      setError("Please accept the NDPA 2023 privacy and Gemini AI data notices.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding`,
          data: {
            full_name: fullName.trim(),
          },
        },
      });

      if (signUpErr) {
        setError(signUpErr.message);
        return;
      }

      if (data.session) {
        router.push("/onboarding");
        router.refresh();
      } else {
        setSuccessMsg(
          "Account created! Check your email for a verification link, then complete onboarding."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-md py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-xl font-bold">Create Student Account</h1>
        <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
          Nile Archive requires users to be 18+ due to Gemini API eligibility terms.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="fullName" className="block text-xs font-medium">
              Full name
            </label>
            <input
              id="fullName"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              placeholder="Amina Ibrahim"
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-xs font-medium">
              Email address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              placeholder="student@example.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium">
              Password (minimum 8 characters)
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
            <input
              type="checkbox"
              checked={confirmed18Plus}
              onChange={(e) => setConfirmed18Plus(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
              required
            />
            <span>
              <strong>I confirm I am 18 years of age or older.</strong> (Required
              to access AI-powered study features.)
            </span>
          </label>

          <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
            <input
              type="checkbox"
              checked={acceptedNotices}
              onChange={(e) => setAcceptedNotices(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
              required
            />
            <span>
              I accept the NDPA 2023 privacy notice and understand that Gemini Free
              Tier requests may be reviewed to improve Google products — I will not
              include personal data in AI prompts.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-600 dark:text-zinc-400">
          Already registered?{" "}
          <Link
            href="/auth/login"
            className="font-semibold text-sky-700 hover:underline dark:text-sky-400"
          >
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
