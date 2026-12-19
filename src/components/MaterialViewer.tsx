"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  FileText,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  ClipboardCheck,
} from "lucide-react";
import { formatBytes } from "@/features/upload/pdf-utils";
import type { FilePage, MaterialWithFile } from "@/lib/types/database";
import { TutorChat } from "@/components/TutorChat";
import { CbtSimulator } from "@/components/CbtSimulator";

interface MaterialViewerProps {
  material: MaterialWithFile;
  initialPages: FilePage[];
  canRetryProcess: boolean;
}

export function MaterialViewer({
  material,
  initialPages,
  canRetryProcess,
}: MaterialViewerProps) {
  const router = useRouter();
  const [activePanel, setActivePanel] = useState<
    "text" | "tutor" | "cbt" | null
  >(null);
  const [highlightedPage, setHighlightedPage] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInfo = material.files;

  useEffect(() => {
    if (activePanel !== "text" || highlightedPage === null) return;
    const target = document.getElementById(
      `material-${material.id}-page-${highlightedPage}`
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activePanel, highlightedPage, material.id]);

  function showSourcePage(pageNumber: number) {
    if (!initialPages.some((page) => page.page_number === pageNumber)) return;
    setHighlightedPage(pageNumber);
    setActivePanel("text");
  }

  async function handleDownloadPdf() {
    setError(null);
    setDownloading(true);
    try {
      const res = await fetch(`/api/materials/${material.id}/download`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Could not fetch download link.");
      }
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setDownloading(false);
    }
  }

  async function handleRetryExtraction() {
    if (!fileInfo?.id) return;
    setError(null);
    setRetrying(true);
    try {
      const res = await fetch(`/api/files/${fileInfo.id}/process`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize: 10, enableOcr: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Extraction batch failed.");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetrying(false);
    }
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{material.title}</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
              {material.material_type.replace("_", " ")}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                material.approval_status === "approved"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                  : material.approval_status === "rejected"
                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
              }`}
            >
              {material.approval_status}
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {fileInfo
              ? `${fileInfo.page_count} pages • ${formatBytes(fileInfo.byte_size)} • Text status: ${fileInfo.status}`
              : "File metadata unavailable"}
          </p>
          {material.rejection_reason && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              Rejection reason: {material.rejection_reason}
            </p>
          )}
          {fileInfo?.failure_reason && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              Extraction note: {fileInfo.failure_reason}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setActivePanel((current) => (current === "text" ? null : "text"))
            }
            aria-expanded={activePanel === "text"}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <FileText className="h-4 w-4" />
            <span>{activePanel === "text" ? "Hide Text" : `Read Text (${initialPages.length}p)`}</span>
            {activePanel === "text" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {fileInfo && (
            <button
              type="button"
              onClick={() =>
                setActivePanel((current) =>
                  current === "tutor" ? null : "tutor"
                )
              }
              aria-expanded={activePanel === "tutor"}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                activePanel === "tutor"
                  ? "border-sky-600 bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
                  : "border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              }`}
            >
              <MessageCircle className="h-4 w-4" />
              <span>Ask Tutor</span>
            </button>
          )}

          {fileInfo && (
            <button
              type="button"
              onClick={() =>
                setActivePanel((current) => (current === "cbt" ? null : "cbt"))
              }
              aria-expanded={activePanel === "cbt"}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                activePanel === "cbt"
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  : "border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              }`}
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>Practice CBT</span>
            </button>
          )}

          {fileInfo && (
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Download className="h-4 w-4" />
              <span>
                {downloading
                  ? "Preparing..."
                  : `PDF (${formatBytes(fileInfo.byte_size)})`}
              </span>
            </button>
          )}

          {canRetryProcess &&
            fileInfo &&
            fileInfo.status !== "ready" && (
              <button
                type="button"
                onClick={handleRetryExtraction}
                disabled={retrying}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} />
                <span>{retrying ? "Extracting..." : "Process Next Batch"}</span>
              </button>
            )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}

      {activePanel === "text" && (
        <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-zinc-800">
          {initialPages.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No extracted text pages yet. Use &ldquo;Process Next Batch&rdquo; if extraction has not finished.
            </p>
          ) : (
            initialPages.map((p) => (
              <div
                key={p.id}
                id={`material-${material.id}-page-${p.page_number}`}
                tabIndex={-1}
                aria-label={`Source excerpt from page ${p.page_number}`}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
                data-highlighted={highlightedPage === p.page_number}
                style={
                  highlightedPage === p.page_number
                    ? { borderColor: "#0284c7", boxShadow: "0 0 0 2px #bae6fd" }
                    : undefined
                }
              >
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  <span>[Page {p.page_number}]</span>
                  <span className="uppercase">{p.method}</span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 dark:text-zinc-200">
                  {p.text || "[No text on this page]"}
                </pre>
              </div>
            ))
          )}
        </div>
      )}
      {activePanel === "tutor" && fileInfo && (
        <div className="mt-4 border-t border-slate-200 pt-4 dark:border-zinc-800">
          <TutorChat
            materialId={material.id}
            fileId={material.file_id}
            availablePages={initialPages.map((page) => page.page_number)}
            onCitation={showSourcePage}
          />
        </div>
      )}
      {activePanel === "cbt" && fileInfo && (
        <div className="mt-4 border-t border-slate-200 pt-4 dark:border-zinc-800">
          <CbtSimulator
            materialId={material.id}
            fileId={material.file_id}
            availablePages={initialPages.map((page) => page.page_number)}
            onCitation={showSourcePage}
          />
        </div>
      )}
    </article>
  );
}
