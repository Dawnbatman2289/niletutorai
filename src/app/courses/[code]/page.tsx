import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAuthenticatedContext } from "@/lib/security/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { UploadMaterialCard } from "@/components/UploadMaterialCard";
import { MaterialViewer } from "@/components/MaterialViewer";
import type { Course, FilePage, MaterialWithFile } from "@/lib/types/database";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) redirect("/auth/login");
  if (!ctx.profile?.confirmed_18_plus) redirect("/onboarding");

  const { code } = await params;
  const decodedCode = decodeURIComponent(code);

  const supabase = await createServerSupabaseClient();
  const { data: course } = await supabase
    .from("courses")
    .select("*")
    .eq("code", decodedCode)
    .maybeSingle<Course>();

  if (!course) {
    notFound();
  }

  const { data: materials } = await supabase
    .from("materials")
    .select(
      "*, files(id, sha256, byte_size, page_count, status, failure_reason, next_page_to_process)"
    )
    .eq("course_id", course.id)
    .order("created_at", { ascending: false })
    .returns<MaterialWithFile[]>();

  const fileIds = (materials ?? [])
    .map((m) => m.file_id)
    .filter((id): id is string => Boolean(id));

  const pagesByFile = new Map<string, FilePage[]>();
  if (fileIds.length > 0) {
    const { data: pages } = await supabase
      .from("file_pages")
      .select("*")
      .in("file_id", fileIds)
      .order("page_number", { ascending: true })
      .returns<FilePage[]>();

    for (const p of pages ?? []) {
      const list = pagesByFile.get(p.file_id) ?? [];
      list.push(p);
      pagesByFile.set(p.file_id, list);
    }
  }

  const isModOrAdmin =
    ctx.profile.role === "moderator" || ctx.profile.role === "admin";

  return (
    <main className="py-6 space-y-6">
      <div className="space-y-2">
        <Link
          href="/courses"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>All Courses</span>
        </Link>

        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-2xl font-bold">{course.code}</h1>
          <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium dark:bg-zinc-800">
            {course.level} Level
          </span>
        </div>
        <p className="text-sm text-slate-600 dark:text-zinc-400">
          {course.title?.trim()
            ? course.title
            : "Course title not yet set (editable by an admin)."}
        </p>
      </div>

      <UploadMaterialCard courseId={course.id} courseCode={course.code} />

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Course Materials</h2>
        {!materials || materials.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            No materials uploaded to {course.code} yet. Upload the first slide deck above.
          </div>
        ) : (
          <div className="space-y-3">
            {materials.map((mat) => (
              <MaterialViewer
                key={mat.id}
                material={mat}
                initialPages={pagesByFile.get(mat.file_id) ?? []}
                canRetryProcess={
                  isModOrAdmin || mat.uploaded_by === ctx.user.id
                }
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
