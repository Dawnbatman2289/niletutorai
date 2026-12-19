import { extractText, getDocumentProxy } from "unpdf";
import { cleanExtractedPageText } from "@/features/upload/pdf-utils";

export async function inspectPdfPageCount(bytes: Uint8Array): Promise<number> {
  const data = new Uint8Array(bytes);
  const document = await getDocumentProxy(data, {
    maxImageSize: 16_777_216,
  });

  try {
    return document.numPages;
  } finally {
    await document.loadingTask.destroy();
  }
}

export async function extractPdfPageTexts(
  bytes: Uint8Array,
  pageNumbers: number[]
): Promise<string[]> {
  if (pageNumbers.length === 0) return [];

  const result = await extractText(new Uint8Array(bytes), {
    pages: pageNumbers,
    mergePages: false,
  });
  if (!Array.isArray(result.text) || result.text.length !== pageNumbers.length) {
    throw new Error("PDF text extraction returned an unexpected page count.");
  }

  return result.text.map(cleanExtractedPageText);
}
