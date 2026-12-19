"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import * as tus from "tus-js-client";
import { UploadCloud, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import {
  MAX_PDF_BYTES,
  computeSha256Hex,
  formatBytes,
} from "@/features/upload/pdf-utils";
import type { MaterialType } from "@/lib/types/database";

interface UploadMaterialCardProps {
  courseId: string;
  courseCode: string;
}

export function UploadMaterialCard({
  courseId,
  courseCode,
}: UploadMaterialCardProps) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [materialType, setMaterialType] = useState<MaterialType>("lecture_slide");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function processFileBatches(fileId: string) {
    let done = false;
    let guard = 0;
    while (!done && guard < 25) {
      guard += 1;
      const res = await fetch(`/api/files/${fileId}/process`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize: 10, enableOcr: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Page extraction failed.");
      }
      setStatusMsg(
        `Extracting pages (${Math.min(
          data.processedPages ?? 0,
          data.totalPages ?? 0
        )}/${data.totalPages ?? "?"})...`
      );
      if (data.status === "ready") {
        done = true;
      } else if (data.status === "failed") {
        throw new Error(data.failureReason ?? "PDF extraction failed.");
      }
    }
    if (!done) {
      throw new Error("Page extraction did not finish. Please retry the upload.");
    }
  }

  async function uploadWithTus(params: {
    file: File;
    endpoint: string;
    bucket: string;
    tempPath: string;
    token: string;
  }) {
    return new Promise<void>((resolve, reject) => {
      const upload = new tus.Upload(params.file, {
        endpoint: params.endpoint,
        retryDelays: [0, 3000, 5000, 10000],
        chunkSize: 6 * 1024 * 1024,
        metadata: {
          bucketName: params.bucket,
          objectName: params.tempPath,
          contentType: "application/pdf",
          cacheControl: "3600",
        },
        headers: {
          "x-signature": params.token,
        },
        onError(err) {
          reject(err);
        },
        onProgress(bytesUploaded, bytesTotal) {
          const pct = Math.round((bytesUploaded / bytesTotal) * 100);
          setProgressPct(pct);
          setStatusMsg(`Uploading PDF (${pct}%)...`);
        },
        onSuccess() {
          resolve();
        },
      });
      upload.start();
    });
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setProgressPct(null);

    if (!file) {
      setError("Please select a PDF file.");
      return;
    }
    if (file.type && file.type !== "application/pdf") {
      setError("Only PDF files are accepted. Export PPTX/DOCX to PDF first.");
      return;
    }
    if (file.size === 0 || file.size > MAX_PDF_BYTES) {
      setError("File must be between 1 byte and 15 MB.");
      return;
    }
    if (!rightsConfirmed) {
      setError("Please confirm you have permission to share this material.");
      return;
    }

    setBusy(true);
    try {
      setStatusMsg("Computing SHA-256 fingerprint locally...");
      const buffer = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(buffer);

      setStatusMsg("Checking for duplicate slides...");
      const initRes = await fetch("/api/uploads/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          sha256,
          byteSize: file.size,
          title: title.trim() || file.name.replace(/\.pdf$/i, ""),
          materialType,
          rightsConfirmed: true,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok) {
        throw new Error(initData?.error?.message ?? "Upload initialization failed.");
      }

      if (initData.deduplicated) {
        if (initData.alreadyLinkedToCourse) {
          setStatusMsg("This identical PDF is already linked to this course.");
        } else {
          setStatusMsg(
            "Duplicate detected via SHA-256! Linked existing file with 0 bytes uploaded."
          );
        }
        if (
          !initData.alreadyLinkedToCourse &&
          !initData.skipExtraction &&
          initData.fileId
        ) {
          await processFileBatches(initData.fileId);
        }
        setFile(null);
        setTitle("");
        router.refresh();
        return;
      }

      if (initData.transport === "tus") {
        await uploadWithTus({
          file,
          endpoint: initData.tusEndpoint,
          bucket: initData.bucket,
          tempPath: initData.tempPath,
          token: initData.token,
        });
      } else {
        setStatusMsg("Uploading PDF directly to private storage...");
        const putRes = await fetch(initData.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error("Direct storage upload failed. Please retry.");
        }
        setProgressPct(100);
      }

      setStatusMsg("Verifying PDF signature, hash, and page count...");
      const completeRes = await fetch("/api/uploads/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadSessionId: initData.uploadSessionId }),
      });
      const completeData = await completeRes.json();
      if (!completeRes.ok) {
        throw new Error(completeData?.error?.message ?? "PDF verification failed.");
      }

      if (
        !completeData.alreadyLinkedToCourse &&
        !completeData.skipExtraction &&
        completeData.fileId
      ) {
        await processFileBatches(completeData.fileId);
      }

      setStatusMsg(
        "Upload ready! You can study it immediately; a moderator will review it for the shared shelf."
      );
      setFile(null);
      setTitle("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center gap-2">
        <UploadCloud className="h-5 w-5 text-sky-600" aria-hidden="true" />
        <h2 className="text-base font-semibold">Upload PDF to {courseCode}</h2>
      </div>
      <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
        PDF only (max 15 MB, 200 pages). Export PPTX/DOCX to PDF before uploading.
        Identical files are deduplicated automatically via SHA-256.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200"
        >
          {busy ? (
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <div className="flex-1">
            <p>{statusMsg}</p>
            {progressPct !== null && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sky-200 dark:bg-sky-900">
                <div
                  className="h-full bg-sky-600 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleUpload} className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="matTitle" className="block text-xs font-medium">
              Material title
            </label>
            <input
              id="matTitle"
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Week 3 — Differentiation Slides"
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div>
            <label htmlFor="matType" className="block text-xs font-medium">
              Material type
            </label>
            <select
              id="matType"
              value={materialType}
              onChange={(e) => setMaterialType(e.target.value as MaterialType)}
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            >
              <option value="lecture_slide">Lecture Slide</option>
              <option value="past_question">Past Question</option>
              <option value="handout">Handout / Note</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="pdfFile" className="block text-xs font-medium">
            PDF File
          </label>
          <input
            id="pdfFile"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              setFile(selected);
              if (selected && !title.trim()) {
                setTitle(selected.name.replace(/\.pdf$/i, ""));
              }
            }}
            className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-2 text-xs file:mr-3 file:min-h-[36px] file:rounded-lg file:border-0 file:bg-sky-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white dark:border-zinc-700 dark:bg-zinc-950"
          />
          {file && (
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Selected: {file.name} ({formatBytes(file.size)})
            </p>
          )}
        </div>

        <label className="flex min-h-[44px] items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs dark:border-zinc-800">
          <input
            type="checkbox"
            checked={rightsConfirmed}
            onChange={(e) => setRightsConfirmed(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
            required
          />
          <span>
            I confirm I have the right to share this material for academic revision
            and that it contains no personal student data.
          </span>
        </label>

        <button
          type="submit"
          disabled={busy || !file}
          className="min-h-[44px] w-full rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {busy ? "Processing..." : "Upload & Extract Text"}
        </button>
      </form>
    </section>
  );
}
