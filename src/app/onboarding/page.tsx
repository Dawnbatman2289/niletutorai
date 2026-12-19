"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OnboardingPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");
  const [level, setLevel] = useState("100");
  const [matricNo, setMatricNo] = useState("");
  const [confirmed18Plus, setConfirmed18Plus] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [aiNoticeAccepted, setAiNoticeAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/profile/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          department,
          level: Number(level),
          matricNo: matricNo.trim() || undefined,
          confirmed18Plus,
          privacyAccepted,
          aiNoticeAccepted,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to save onboarding details.");
        return;
      }

      router.push("/courses");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error saving profile.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-lg py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-xl font-bold">Complete Student Onboarding</h1>
        <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
          Mandatory 18+ eligibility & NDPA 2023 privacy confirmation before accessing
          course materials or AI endpoints.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {error}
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
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="department" className="block text-xs font-medium">
                Department
              </label>
              <input
                id="department"
                type="text"
                required
                minLength={2}
                placeholder="e.g. Computer Engineering"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>

            <div>
              <label htmlFor="level" className="block text-xs font-medium">
                Level
              </label>
              <select
                id="level"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="100">100 Level</option>
                <option value="200">200 Level</option>
                <option value="300">300 Level</option>
                <option value="400">400 Level</option>
                <option value="500">500 Level</option>
                <option value="600">600 Level</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="matricNo" className="block text-xs font-medium">
              Matriculation Number <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="matricNo"
              type="text"
              value={matricNo}
              onChange={(e) => setMatricNo(e.target.value)}
              placeholder="Never shared with AI models"
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="space-y-3 pt-2">
            <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <input
                type="checkbox"
                checked={confirmed18Plus}
                onChange={(e) => setConfirmed18Plus(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
                required
              />
              <span>
                <strong>18+ Confirmation (Mandatory):</strong> I confirm that I am at
                least 18 years old. Users under 18 cannot access AI endpoints under
                Gemini API terms.
              </span>
            </label>

            <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
                required
              />
              <span>
                <strong>Privacy Notice (NDPA 2023):</strong> I consent to Nile Archive
                storing my account profile, uploaded materials, and study attempts
                privately in Supabase, with full account & data deletion available.
              </span>
            </label>

            <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <input
                type="checkbox"
                checked={aiNoticeAccepted}
                onChange={(e) => setAiNoticeAccepted(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
                required
              />
              <span>
                <strong>AI & Data Notice:</strong> Free-tier Gemini requests may be
                processed and reviewed to improve Google products. I will never enter
                personal identifiers into prompts or uploads.
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {loading ? "Saving..." : "Confirm & Enter Workspace"}
          </button>
        </form>
      </div>
    </main>
  );
}
