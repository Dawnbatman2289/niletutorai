import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAuthenticatedContext } from "@/lib/security/auth";
import { createSecretSupabaseClient } from "@/lib/supabase/secret";
import {
  ModerationQueueClient,
  type PendingModerationItem,
} from "@/components/ModerationQueueClient";

export default async function ModerationPage() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) redirect("/auth/login");
  if (!ctx.profile?.confirmed_18_plus) redirect("/onboarding");
  if (ctx.profile.role !== "moderator" && ctx.profile.role !== "admin") {
    redirect("/courses");
  }

  const secret = createSecretSupabaseClient();
  const { data: rows } = await secret
    .from("materials")
    .select(
      "id, title, material_type, approval_status, created_at, file_id, courses(code), files(page_count, byte_size, status)"
    )
    .eq("approval_status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);

  const fileIds = (rows ?? []).map((r) => r.file_id).filter(Boolean);
  const page1Map = new Map<string, string>();
  if (fileIds.length > 0) {
    const { data: pages } = await secret
      .from("file_pages")
      .select("file_id, text")
      .in("file_id", fileIds)
      .eq("page_number", 1);

    for (const p of pages ?? []) {
      page1Map.set(p.file_id, p.text);
    }
  }

  const items: PendingModerationItem[] = (rows ?? []).map((r) => {
    const courseRel = Array.isArray(r.courses) ? r.courses[0] : r.courses;
    const fileRel = Array.isArray(r.files) ? r.files[0] : r.files;
    return {
      id: r.id,
      title: r.title,
      material_type: r.material_type,
      approval_status: r.approval_status,
      created_at: r.created_at,
      course_code: courseRel?.code ?? "Unknown",
      file_id: r.file_id,
      page_count: fileRel?.page_count ?? 0,
      byte_size: fileRel?.byte_size ?? 0,
      file_status: fileRel?.status ?? "unknown",
      sample_page_text: page1Map.get(r.file_id) ?? null,
    };
  });

  return (
    <main className="py-6 space-y-5">
      <header className="space-y-2">
        <Link
          href="/courses"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Courses</span>
        </Link>
        <h1 className="text-xl font-bold">Pending Material Moderation</h1>
        <p className="text-xs text-slate-600 dark:text-zinc-400">
          Approve verified slides for all students, reject with a clear reason, or
          unlink from a course.
        </p>
      </header>

      <ModerationQueueClient items={items} />
    </main>
  );
}
