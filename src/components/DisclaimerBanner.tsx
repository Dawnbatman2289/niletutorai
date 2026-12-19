import { Info } from "lucide-react";

export function DisclaimerBanner() {
  return (
    <div
      role="region"
      aria-label="Project disclaimer"
      className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-2">
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <p>
          <strong>Nile Archive</strong> is an independent student study project —{" "}
          <span>not an official Nile University of Nigeria product.</span>
        </p>
      </div>
    </div>
  );
}
