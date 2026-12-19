export type CitationSegment =
  | { type: "text"; value: string }
  | { type: "citation"; pageNumber: number };

const PAGE_CITATION_PATTERN = /\[Page\s+(\d+)\]/gi;

export function parsePageCitations(text: string): CitationSegment[] {
  const segments: CitationSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(PAGE_CITATION_PATTERN)) {
    const index = match.index;
    const pageNumber = Number(match[1]);
    if (!Number.isInteger(index) || !Number.isSafeInteger(pageNumber) || pageNumber < 1) {
      continue;
    }

    if (index > cursor) {
      segments.push({ type: "text", value: text.slice(cursor, index) });
    }
    segments.push({ type: "citation", pageNumber });
    cursor = index + match[0].length;
  }

  if (cursor < text.length || segments.length === 0) {
    segments.push({ type: "text", value: text.slice(cursor) });
  }

  return segments;
}
