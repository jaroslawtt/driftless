import {
  type DocumentContent,
  type DocumentVersionDetailResponseDto,
  diffDocumentContent,
} from "@shared/index";
import { useEffect, useState } from "react";
import {
  buildDiffDocument,
  type ComparisonDocument,
} from "../helpers/build-diff-document.helper";

type VersionDiff =
  | { status: "computing" }
  | {
      status: "ready";
      comparison: ComparisonDocument;
      isLimited: boolean;
      summary: { deletions: number; formatting: number; insertions: number };
    };

// The content of a compatible version as the server's answer was checked.
type VersionContent = Extract<
  DocumentVersionDetailResponseDto,
  { compatible: true }
>["content"];

type Settled = {
  after: VersionContent;
  before: VersionContent;
  diff: Extract<VersionDiff, { status: "ready" }>;
};

// Runs the comparison of two versions' content on the main thread (ADR-0027,
// decision 5: no Web Worker). It starts after the "Comparing…" status was
// drawn (a frame, then a task), once per pair of contents. A result is kept
// with the contents it was made for and shown only while they are still the
// ones asked for, and the pending timers are cancelled when they change or
// the preview goes away, so a late answer never applies.
const useDocumentVersionDiff = (
  before: VersionContent,
  after: VersionContent,
): VersionDiff => {
  const [settled, setSettled] = useState<null | Settled>(null);

  useEffect(() => {
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (): void => {
      timer = setTimeout(() => {
        if (!isCurrent) {
          return;
        }

        // Checked against the shared content schema when it was read; only
        // exactOptionalPropertyTypes keeps the two types apart.
        const diff = diffDocumentContent(
          before as DocumentContent,
          after as DocumentContent,
        );

        setSettled({
          before,
          after,
          diff: {
            status: "ready",
            comparison: buildDiffDocument(diff),
            isLimited: diff.limited,
            summary: diff.summary,
          },
        });
      }, 0);
    };
    const frame =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(run)
        : null;

    if (frame === null) {
      run();
    }

    return () => {
      isCurrent = false;

      if (frame !== null) {
        cancelAnimationFrame(frame);
      }

      clearTimeout(timer);
    };
  }, [before, after]);

  return settled !== null &&
    settled.before === before &&
    settled.after === after
    ? settled.diff
    : { status: "computing" };
};

export { useDocumentVersionDiff, type VersionDiff };
