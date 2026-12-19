import { describe, expect, it } from "vitest";
import { parsePageCitations } from "@/features/tutor/citations";
import {
  buildSlideContext,
  getPageRetrievalPlan,
  isOverviewQuestion,
} from "@/features/tutor/retrieval";

describe("tutor page citation parsing", () => {
  it("extracts page citations while preserving surrounding text", () => {
    expect(
      parsePageCitations("Use this equation [Page 4], then compare [Page 12].")
    ).toEqual([
      { type: "text", value: "Use this equation " },
      { type: "citation", pageNumber: 4 },
      { type: "text", value: ", then compare " },
      { type: "citation", pageNumber: 12 },
      { type: "text", value: "." },
    ]);
  });

  it("leaves invalid or incomplete citation forms as regular text", () => {
    expect(parsePageCitations("Page [Page 0], [Page x], and [Page ")).toEqual([
      { type: "text", value: "Page [Page 0], [Page x], and [Page " },
    ]);
  });
});

describe("tutor page retrieval selection", () => {
  it("recognizes broad overview questions for first-page fallback", () => {
    expect(isOverviewQuestion("Give me an overview of these slides")).toBe(true);
    expect(isOverviewQuestion("Summarize the main topics")).toBe(true);
    expect(isOverviewQuestion("Derive the equation on page 8")).toBe(false);
    expect(getPageRetrievalPlan("Summarize the main topics")).toEqual({
      strategy: "overview",
      limit: 6,
    });
    expect(getPageRetrievalPlan("Derive the equation on page 8")).toEqual({
      strategy: "search",
      limit: 8,
    });
  });

  it("formats page-indexed context and bounds individual page excerpts", () => {
    expect(
      buildSlideContext(
        [
          { page_number: 1, text: "Introduction" },
          { page_number: 2, text: "x".repeat(12) },
        ],
        5
      )
    ).toBe(`[Page 1]\nIntro\n\n[Page 2]\n${"x".repeat(5)}`);
  });
});
