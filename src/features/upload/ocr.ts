import "server-only";
import { GoogleGenAI } from "@google/genai";
import { PDFDocument } from "pdf-lib";
import { cleanExtractedPageText } from "@/features/upload/pdf-utils";
import {
  buildOcrUserPrompt,
  OCR_SYSTEM_INSTRUCTION,
} from "@/lib/ai/prompts/ocr";
import { OcrPageOutputSchema } from "@/lib/ai/schemas/ocr";

const OCR_MODEL = "gemini-3.8-flash";

export async function transcribePdfPageWithGemini(
  ai: GoogleGenAI,
  pdfBytes: Uint8Array,
  pageNumber: number
): Promise<string> {
  const source = await PDFDocument.load(pdfBytes);
  const pagePdf = await PDFDocument.create();
  const [page] = await pagePdf.copyPages(source, [pageNumber - 1]);
  if (!page) {
    throw new Error("Requested PDF page does not exist.");
  }
  pagePdf.addPage(page);
  const pageBytes = await pagePdf.save();

  const interaction = await ai.interactions.create({
    model: OCR_MODEL,
    input: [
      {
        type: "document",
        mime_type: "application/pdf",
        data: Buffer.from(pageBytes).toString("base64"),
      },
      {
        type: "text",
        text: buildOcrUserPrompt(pageNumber),
      },
    ],
    store: false,
    system_instruction: OCR_SYSTEM_INSTRUCTION,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          pageNumber: { type: "integer" },
          extractedText: { type: "string" },
          hasImportantDiagram: { type: "boolean" },
          diagramSummary: { type: "string", nullable: true },
        },
        required: [
          "pageNumber",
          "extractedText",
          "hasImportantDiagram",
          "diagramSummary",
        ],
      },
    },
  });

  if (!interaction.output_text) {
    throw new Error("Gemini OCR returned an empty response.");
  }

  let output: unknown;
  try {
    output = JSON.parse(interaction.output_text);
  } catch {
    throw new Error("Gemini OCR returned invalid JSON.");
  }

  const parsed = OcrPageOutputSchema.safeParse(output);
  if (!parsed.success || parsed.data.pageNumber !== pageNumber) {
    throw new Error("Gemini OCR response did not match the requested page.");
  }

  const text = cleanExtractedPageText(parsed.data.extractedText);
  const diagramSummary =
    parsed.data.hasImportantDiagram && parsed.data.diagramSummary
      ? `Diagram: ${cleanExtractedPageText(parsed.data.diagramSummary)}`
      : "";

  return [text, diagramSummary].filter(Boolean).join("\n\n");
}
