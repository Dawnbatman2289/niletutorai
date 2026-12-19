export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
export const TUS_THRESHOLD_BYTES = 6 * 1024 * 1024; // 6 MB
export const MAX_PDF_PAGES = 200;
export const MIN_PAGE_TEXT_CHARS = 100;

/**
 * Checks that the buffer starts with the PDF magic signature `%PDF-`
 * (allowing optional leading UTF-8 BOM or whitespace within the first 16 bytes).
 */
export function isValidPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  const headerSlice = bytes.subarray(0, Math.min(bytes.length, 32));
  const decoded = new TextDecoder("ascii", { fatal: false }).decode(headerSlice);
  return decoded.trimStart().startsWith("%PDF-");
}

/**
 * Computes lowercase SHA-256 hex digest using Web Crypto (works in browser, edge, and Node 20+).
 */
export async function computeSha256Hex(
  data: ArrayBuffer | Uint8Array
): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  // Copy into a plain ArrayBuffer to satisfy strict TS BufferSource typing
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Normalizes extracted PDF page text without destroying line structure or math symbols.
 */
export function cleanExtractedPageText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Formats a single page with the canonical `[Page X]` marker.
 */
export function formatPageBlock(pageNumber: number, rawText: string): string {
  const cleaned = cleanExtractedPageText(rawText);
  return `[Page ${pageNumber}]\n${cleaned}`.trim();
}

export interface OcrDecision {
  needsOcr: boolean;
  reason: "too_short" | "garbled_encoding" | "broken_cid_glyphs" | null;
}

/**
 * Decides per-page whether embedded PDF text is sufficient or requires Gemini OCR fallback.
 */
export function needsOcrForPage(rawText: string): OcrDecision {
  const cleaned = cleanExtractedPageText(rawText);
  const nonWhitespace = cleaned.replace(/\s+/g, "");

  if (nonWhitespace.length < MIN_PAGE_TEXT_CHARS) {
    return { needsOcr: true, reason: "too_short" };
  }

  // Detect PDF CID font extraction failures like (cid:12) or excessive replacement chars
  const cidMatches = cleaned.match(/\(cid:\d+\)/gi) ?? [];
  if (cidMatches.length >= 3) {
    return { needsOcr: true, reason: "broken_cid_glyphs" };
  }

  // Detect garbled Unicode replacement or control characters (> 3% of non-whitespace text)
  let badChars = 0;
  for (const ch of nonWhitespace) {
    const code = ch.charCodeAt(0);
    if (ch === "\uFFFD" || (code < 32 && code !== 10 && code !== 13 && code !== 9)) {
      badChars += 1;
    }
  }
  if (badChars / nonWhitespace.length > 0.03) {
    return { needsOcr: true, reason: "garbled_encoding" };
  }

  return { needsOcr: false, reason: null };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
