import { TUS_THRESHOLD_BYTES } from "@/features/upload/pdf-utils";
import type { FileStatus } from "@/lib/types/database";

export type UploadTransport = "signed_put" | "tus";

export interface ExistingFileCandidate {
  id: string;
  sha256: string;
  status: FileStatus;
  page_count: number;
}

export type UploadPlan =
  | {
      kind: "deduplicated";
      fileId: string;
      fileStatus: FileStatus;
      skipUpload: true;
      skipExtraction: boolean;
    }
  | {
      kind: "upload_required";
      transport: UploadTransport;
      tempPath: string;
      skipUpload: false;
    };

/**
 * Pure decision planner for deduplicated PDF upload initialization.
 * - If a file with matching SHA-256 already exists, reuse it with 0 bytes uploaded.
 * - Skip extraction when status is `ready` or `extracting`; failed/uploaded files can resume.
 * - Otherwise select `tus` (> 6 MB) or `signed_put` (<= 6 MB) to a user-scoped temp path.
 */
export function planUploadInit(params: {
  existingFile: ExistingFileCandidate | null;
  userId: string;
  uploadSessionId: string;
  byteSize: number;
}): UploadPlan {
  const { existingFile, userId, uploadSessionId, byteSize } = params;

  if (existingFile) {
    return {
      kind: "deduplicated",
      fileId: existingFile.id,
      fileStatus: existingFile.status,
      skipUpload: true,
      skipExtraction:
        existingFile.status === "ready" || existingFile.status === "extracting",
    };
  }

  const transport: UploadTransport =
    byteSize > TUS_THRESHOLD_BYTES ? "tus" : "signed_put";

  return {
    kind: "upload_required",
    transport,
    tempPath: `temp/${userId}/${uploadSessionId}.pdf`,
    skipUpload: false,
  };
}
