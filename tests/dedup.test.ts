import { describe, expect, it } from "vitest";
import { planUploadInit } from "@/features/upload/dedup";
import { TUS_THRESHOLD_BYTES } from "@/features/upload/pdf-utils";

describe("planUploadInit (SHA-256 deduplication)", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const sessionId = "22222222-2222-4222-8222-222222222222";
  const sha = "a".repeat(64);

  it("skips upload and extraction when a ready file with same SHA-256 exists", () => {
    const plan = planUploadInit({
      existingFile: { id: "file-1", sha256: sha, status: "ready", page_count: 25 },
      userId,
      uploadSessionId: sessionId,
      byteSize: 2_000_000,
    });

    expect(plan).toEqual({
      kind: "deduplicated",
      fileId: "file-1",
      fileStatus: "ready",
      skipUpload: true,
      skipExtraction: true,
    });
  });

  it("does not restart extraction for a file already being processed", () => {
    const plan = planUploadInit({
      existingFile: {
        id: "file-3",
        sha256: sha,
        status: "extracting",
        page_count: 25,
      },
      userId,
      uploadSessionId: sessionId,
      byteSize: 2_000_000,
    });

    expect(plan).toEqual({
      kind: "deduplicated",
      fileId: "file-3",
      fileStatus: "extracting",
      skipUpload: true,
      skipExtraction: true,
    });
  });

  it("skips upload but allows resuming extraction when existing file is uploaded", () => {
    const plan = planUploadInit({
      existingFile: { id: "file-2", sha256: sha, status: "uploaded", page_count: 10 },
      userId,
      uploadSessionId: sessionId,
      byteSize: 2_000_000,
    });

    expect(plan).toEqual({
      kind: "deduplicated",
      fileId: "file-2",
      fileStatus: "uploaded",
      skipUpload: true,
      skipExtraction: false,
    });
  });

  it("reuses failed files and selects signed_put for new files <= 6 MB or tus above 6 MB", () => {
    const small = planUploadInit({
      existingFile: null,
      userId,
      uploadSessionId: sessionId,
      byteSize: TUS_THRESHOLD_BYTES,
    });
    expect(small).toEqual({
      kind: "upload_required",
      transport: "signed_put",
      tempPath: `temp/${userId}/${sessionId}.pdf`,
      skipUpload: false,
    });

    const failed = planUploadInit({
      existingFile: { id: "file-failed", sha256: sha, status: "failed", page_count: 0 },
      userId,
      uploadSessionId: sessionId,
      byteSize: TUS_THRESHOLD_BYTES + 1,
    });
    expect(failed).toEqual({
      kind: "deduplicated",
      fileId: "file-failed",
      fileStatus: "failed",
      skipUpload: true,
      skipExtraction: false,
    });

    const large = planUploadInit({
      existingFile: null,
      userId,
      uploadSessionId: sessionId,
      byteSize: TUS_THRESHOLD_BYTES + 1,
    });
    expect(large).toEqual({
      kind: "upload_required",
      transport: "tus",
      tempPath: `temp/${userId}/${sessionId}.pdf`,
      skipUpload: false,
    });
  });
});
