import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";
import { getAuthenticatedContext } from "@/lib/security/auth";

export default async function PracticePlaceholderPage() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) redirect("/auth/login");
  if (!ctx.profile?.confirmed_18_plus) redirect("/onboarding");

  return (
    <main className="py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <ClipboardCheck className="mx-auto h-8 w-8 text-sky-600" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold">CBT Exam Practice</h1>
        <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
          Choose a course material to generate a slide-grounded timed CBT. Your
          answers are saved on this device and completed results sync when online.
        </p>
        <Link
          href="/courses"
          className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
        >
          Browse Course Materials
        </Link>
      </div>
    </main>
  );
}
