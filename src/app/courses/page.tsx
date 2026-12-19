import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ChevronRight, ShieldAlert } from "lucide-react";
import { getAuthenticatedContext } from "@/lib/security/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Course } from "@/lib/types/database";

export default async function CoursesPage() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) redirect("/auth/login");
  if (!ctx.profile?.confirmed_18_plus) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const { data: courses, error } = await supabase
    .from("courses")
    .select("*")
    .order("level", { ascending: true })
    .order("code", { ascending: true })
    .returns<Course[]>();

  return (
    <main className="py-6 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Course Shelves</h1>
          <p className="text-xs text-slate-600 dark:text-zinc-400">
            Select a course to read extracted [Page X] notes or upload lecture slides.
          </p>
        </div>

        {(ctx.profile.role === "moderator" || ctx.profile.role === "admin") && (
          <Link
            href="/admin/moderation"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          >
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <span>Moderation Queue</span>
          </Link>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          Failed to load courses: {error.message}
        </div>
      )}

      {!courses || courses.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          No courses found. Run Supabase migrations to seed the course directory.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <Link
              key={course.id}
              href={`/courses/${encodeURIComponent(course.code)}`}
              className="group flex min-h-[76px] items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-sky-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-sky-600"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-sky-600" aria-hidden="true" />
                  <span className="text-sm font-bold">{course.code}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {course.level}L
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  {course.title?.trim() ? course.title : "Title editable by admin"}
                </p>
              </div>
              <ChevronRight
                className="h-4 w-4 text-slate-400 group-hover:text-sky-600"
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
