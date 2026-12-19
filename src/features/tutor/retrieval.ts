export const TUTOR_RETRIEVAL_LIMIT = 8;
export const TUTOR_OVERVIEW_FALLBACK_LIMIT = 6;

export interface PageRetrievalPlan {
  strategy: "overview" | "search";
  limit: number;
}

const OVERVIEW_QUESTION_PATTERN =
  /\b(overview|summari[sz]e|summari[sz]ation|main (ideas|points|topics)|key (ideas|points|topics)|what (is|are) (this|these|the) (about|slides? about)|explain (the )?(whole|entire|overall)|teach me (the )?(whole|entire|overall))\b/i;

export function isOverviewQuestion(question: string): boolean {
  return OVERVIEW_QUESTION_PATTERN.test(question.trim());
}

export function getPageRetrievalPlan(question: string): PageRetrievalPlan {
  return isOverviewQuestion(question)
    ? { strategy: "overview", limit: TUTOR_OVERVIEW_FALLBACK_LIMIT }
    : { strategy: "search", limit: TUTOR_RETRIEVAL_LIMIT };
}

export function buildSlideContext(
  pages: Array<{ page_number: number; text: string }>,
  maxCharactersPerPage = 5000
): string {
  return pages
    .map(
      (page) =>
        `[Page ${page.page_number}]\n${page.text.slice(0, maxCharactersPerPage)}`
    )
    .join("\n\n");
}
