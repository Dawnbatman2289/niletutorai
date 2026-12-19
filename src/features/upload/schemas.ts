import { z } from "zod";
import { MAX_PDF_BYTES } from "@/features/upload/pdf-utils";

export const MaterialTypeSchema = z.enum([
  "lecture_slide",
  "past_question",
  "handout",
]);

export const UploadInitSchema = z.object({
  courseId: z.string().uuid("Invalid course ID"),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/, "SHA-256 must be a 64-char lowercase hex string"),
  byteSize: z
    .number()
    .int()
    .positive("File cannot be empty")
    .max(MAX_PDF_BYTES, "File exceeds 15 MB maximum upload limit"),
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(200, "Title must be 200 characters or fewer"),
  materialType: MaterialTypeSchema,
  rightsConfirmed: z.literal(true, {
    error: "You must confirm you have permission to share this study material",
  }),
});

export const UploadCompleteSchema = z.object({
  uploadSessionId: z.string().uuid("Invalid upload session ID"),
});

export const ProcessFileSchema = z.object({
  batchSize: z.number().int().min(1).max(20).default(10),
  enableOcr: z.boolean().default(true),
});

export const ModerateMaterialSchema = z
  .object({
    action: z.enum(["approve", "reject", "remove"]),
    reason: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) => data.action !== "reject" || (data.reason && data.reason.length >= 3),
    {
      message: "Please provide a rejection reason (at least 3 characters).",
      path: ["reason"],
    }
  );
