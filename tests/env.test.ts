import { describe, expect, it } from "vitest";
import { resolveThinkingLevel } from "@/lib/env";

describe("resolveThinkingLevel", () => {
  it("clamps minimal to low for gemini-3.8-flash and gemini-4-hydrogen", () => {
    expect(resolveThinkingLevel("gemini-3.8-flash", "minimal")).toBe("low");
    expect(resolveThinkingLevel("gemini-4-hydrogen", "minimal")).toBe("low");
    expect(resolveThinkingLevel("gemini-3.8-flash", "medium")).toBe("medium");
  });

  it("preserves minimal for gemini-3.5-flash-lite", () => {
    expect(resolveThinkingLevel("gemini-3.5-flash-lite", "minimal")).toBe("minimal");
    expect(resolveThinkingLevel("gemini-3.5-flash-lite", "low")).toBe("low");
  });
});
