import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  extractPdfPageTexts,
  inspectPdfPageCount,
} from "@/features/upload/extract";

describe("PDF page extraction", () => {
  it("counts pages and extracts text for requested page numbers", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);

    const first = pdf.addPage();
    first.drawText("Nile Archive first page", { x: 40, y: 700, font });
    const second = pdf.addPage();
    second.drawText("Page-indexed second page", { x: 40, y: 700, font });

    const bytes = new Uint8Array(await pdf.save());

    await expect(inspectPdfPageCount(bytes)).resolves.toBe(2);
    await expect(extractPdfPageTexts(bytes, [2])).resolves.toEqual([
      "Page-indexed second page",
    ]);
  });
});
