import { describe, expect, it } from "vitest";
import {
  computeSha256Hex,
  formatPageBlock,
  isValidPdfMagicBytes,
  needsOcrForPage,
} from "@/features/upload/pdf-utils";

describe("pdf-utils", () => {
  it("validates %PDF- magic bytes and rejects non-PDFs", () => {
    const valid = new TextEncoder().encode("%PDF-1.7\n...");
    const withLeadingSpace = new TextEncoder().encode("  \n%PDF-1.4\n...");
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const empty = new Uint8Array([]);

    expect(isValidPdfMagicBytes(valid)).toBe(true);
    expect(isValidPdfMagicBytes(withLeadingSpace)).toBe(true);
    expect(isValidPdfMagicBytes(pngHeader)).toBe(false);
    expect(isValidPdfMagicBytes(empty)).toBe(false);
  });

  it("computes deterministic lowercase SHA-256 hex digest", async () => {
    const bytes = new TextEncoder().encode("nile-archive-slide-deck");
    const hash1 = await computeSha256Hex(bytes);
    const hash2 = await computeSha256Hex(bytes.buffer);

    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    expect(hash1).toBe(hash2);
    expect(await computeSha256Hex(new Uint8Array(0))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });

  it("formats [Page X] text cleanly and strips null bytes", () => {
    const formatted = formatPageBlock(
      14,
      "  Newton's Second Law\u0000\r\n\r\n\r\nF = ma   \n"
    );
    expect(formatted).toBe("[Page 14]\nNewton's Second Law\n\nF = ma");
  });

  it("decides per-page OCR accurately", () => {
    expect(needsOcrForPage("Slide 1")).toEqual({
      needsOcr: true,
      reason: "too_short",
    });

    const longCleanText =
      "Thermodynamics First Law: Energy cannot be created or destroyed in an isolated system; internal energy change equals heat added minus work done.";
    expect(needsOcrForPage(longCleanText)).toEqual({
      needsOcr: false,
      reason: null,
    });

    const cidGarbage =
      "(cid:12)(cid:19)(cid:42) Thermodynamics lecture notes on enthalpy and entropy calculations across reversible cycles.";
    expect(needsOcrForPage(cidGarbage)).toEqual({
      needsOcr: true,
      reason: "broken_cid_glyphs",
    });

    const unicodeGarbage = `${"\uFFFD".repeat(12)} ${"a".repeat(120)}`;
    expect(needsOcrForPage(unicodeGarbage)).toEqual({
      needsOcr: true,
      reason: "garbled_encoding",
    });
  });
});
