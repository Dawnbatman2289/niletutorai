"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X, Trash2 } from "lucide-react";
import { formatBytes } from "@/features/upload/pdf-utils";

export interface PendingModerationItem {
  id: string;
  title: string;
  material_type: string;
  approval_status: string;
  created_at: string;
  course_code: string;
  file_id: string;
  page_count: number;
  byte_size: number;
  file_status: string;
  sample_page_text: string | null;
}

export function ModerationQueueClient({
  items,
}: {
  items: PendingModerationItem[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function handleAction(
    materialId: string,
    action: "approve" | "reject" | "remove"
  ) {
    setError(null);
    setBusyId(materialId);
    try {
      const res = await fetch(`/api/admin/materials/${materialId}/moderate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reason: reasons[materialId]?.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Moderation action failed.");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        No pending materials in the moderation queue.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {items.map((item) => {
        const disabled = busyId === item.id;
        return (
          <article
            key={item.id}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">
                  [{item.course_code}] {item.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {item.material_type.replace("_", " ")} • {item.page_count} pages •{" "}
                  {formatBytes(item.byte_size)} • File: {item.file_status}
                </p>
              </div>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {item.approval_status}
              </span>
            </div>

            {item.sample_page_text && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950">
                <p className="mb-1 font-semibold text-slate-500">[Page 1 Preview]</p>
                <p className="line-clamp-4 whitespace-pre-wrap text-slate-700 dark:text-zinc-300">
                  {item.sample_page_text}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                placeholder="Rejection reason (required if rejecting)"
                value={reasons[item.id] ?? ""}
                onChange={(e) =>
                  setReasons((prev) => ({ ...prev, [item.id]: e.target.value }))
                }
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleAction(item.id, "approve")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleAction(item.id, "reject")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleAction(item.id, "remove")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Unlink</span>
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
