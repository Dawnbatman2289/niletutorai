import { z } from "zod";

export const OcrPageOutputSchema = z.object({
  pageNumber: z.number().int().min(1),
  extractedText: z.string(),
  hasImportantDiagram: z.boolean(),
  diagramSummary: z.string().nullable(),
});

export type OcrPageOutput = z.infer<typeof OcrPageOutputSchema>;
