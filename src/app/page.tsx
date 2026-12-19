import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ShieldCheck, UploadCloud, AlertTriangle } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/env";
import { getAuthenticatedContext } from "@/lib/security/auth";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="py-10">
        <div className="rounded-2xl border border-amber-300 bg-white p-6 shadow-sm dark:border-amber-800 dark:bg-zinc-900">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
            <div className="space-y-3">
              <h1 className="text-xl font-bold">Nile Archive — Setup Required</h1>
              <p className="text-sm text-slate-600 dark:text-zinc-300">
                Supabase environment variables are not configured yet. Copy{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-zinc-800">
                  .env.example
                </code>{" "}
                to{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-zinc-800">
                  .env.local
                </code>{" "}
                and fill in your Supabase URL, Publishable Key, Secret Key, and Gemini API key.
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                See README.md for Supabase SQL migration and Resend SMTP instructions.
              </p>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const ctx = await getAuthenticatedContext();
  if (ctx) {
    if (!ctx.profile?.confirmed_18_plus) {
      redirect("/onboarding");
    }
    redirect("/courses");
  }

  return (
    <main className="py-8 space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <span className="inline-flex items-center rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
          Low-Bandwidth Study Workspace
        </span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
          Nile Archive
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
          Course material shelves, slide-grounded AI explanations, timed CBT practice,
          and rubric-based theory grading built to load fast on mobile data.
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/auth/signup"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            Create Student Account (18+)
          </Link>
          <Link
            href="/auth/login"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            Sign In
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <BookOpen className="h-5 w-5 text-sky-600" aria-hidden="true" />
          <h2 className="mt-2 text-sm font-semibold">Text-First Course Shelves</h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
            Read extracted [Page X] notes without downloading multi-megabyte PDFs unless you choose to.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <UploadCloud className="h-5 w-5 text-sky-600" aria-hidden="true" />
          <h2 className="mt-2 text-sm font-semibold">Deduplicated PDF Uploads</h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
            SHA-256 checks avoid re-uploading identical lecture slides, saving student data and storage.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <ShieldCheck className="h-5 w-5 text-sky-600" aria-hidden="true" />
          <h2 className="mt-2 text-sm font-semibold">18+ & Privacy Safeguards</h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
            Aligned with NDPA 2023. Personal identifiers are never sent to AI models.
          </p>
        </div>
      </section>
    </main>
  );
}
