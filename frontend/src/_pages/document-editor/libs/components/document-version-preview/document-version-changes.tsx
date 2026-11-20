"use client";
import {
  type DocumentVersionDetailResponseDto,
  type DocumentVersionMetadataDto,
} from "@shared/index";
import { type FC, useMemo, useRef, useState } from "react";
import { DIFF_EXTENSIONS } from "../../extensions/extensions";
import { getDocumentExtensions } from "../../extensions/get-document-extensions";
import {
  formatDocumentVersionDate,
  getDocumentVersionTitle,
} from "../../helpers/helpers";
import { useDocumentVersionDiff } from "../../hooks/hooks";
import { StaticDocumentContent } from "../static-document-content/static-document-content";
import { Button, Spinner } from "~/libs/components/ui/ui";

type ComparedVersion = {
  content: Extract<
    DocumentVersionDetailResponseDto,
    { compatible: true }
  >["content"];
  version: DocumentVersionMetadataDto;
};

type Properties = {
  // The earlier and the later of the two versions (by history sequence).
  earlier: ComparedVersion;
  later: ComparedVersion;
};

const CURRENT_CHANGE_ATTRIBUTE = "data-current-change";

const pluralize = (count: number, one: string, many: string): string => {
  return `${String(count)} ${count === 1 ? one : many}`;
};

const getSummaryText = (summary: {
  deletions: number;
  formatting: number;
  insertions: number;
}): string => {
  return [
    pluralize(summary.insertions, "insertion", "insertions"),
    pluralize(summary.deletions, "deletion", "deletions"),
    pluralize(summary.formatting, "formatting change", "formatting changes"),
  ].join(", ");
};

const describe = (item: ComparedVersion): string => {
  return `${getDocumentVersionTitle(item.version)} · ${formatDocumentVersionDate(item.version.createdAt)}`;
};

// One document with what changed between two versions marked: inserted
// text and blocks, deleted ones where they were, and blocks whose
// formatting changed (ADR-0027, decisions 3 and 6). A summary, then
// Previous / Next change, which scroll to a change and move focus to it. The
// document is the static render with the preview's extension list: no
// editor, Y.Doc or UndoManager.
const DocumentVersionChanges: FC<Properties> = ({ earlier, later }) => {
  const diff = useDocumentVersionDiff(earlier.content, later.content);
  const extensions = useMemo(() => {
    return [
      ...getDocumentExtensions("", { isEditable: false }),
      ...DIFF_EXTENSIONS,
    ];
  }, []);
  // The same element for the same comparison, so the navigation's re-renders
  // leave the drawn document (and the marks it carries) alone.
  const document = useMemo(() => {
    return diff.status === "ready" ? (
      <StaticDocumentContent
        content={diff.comparison.content}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />
    ) : null;
  }, [diff, extensions]);
  const container = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<null | number>(null);

  if (diff.status === "computing") {
    return (
      <section
        aria-label="Changes between versions"
        className="flex min-w-0 flex-col gap-3 rounded-lg border p-4"
      >
        <p
          role="status"
          className="flex items-center gap-2 text-[13px] text-foreground-600"
        >
          <Spinner className="size-4" /> Comparing…
        </p>
      </section>
    );
  }

  const { comparison, isLimited, summary } = diff;
  const total = comparison.changeCount;
  const isEmpty =
    summary.insertions === 0 &&
    summary.deletions === 0 &&
    summary.formatting === 0;

  const goTo = (index: number): void => {
    setCurrent(index);

    const root = container.current;

    if (root === null) {
      return;
    }

    for (const marked of root.querySelectorAll(
      `[${CURRENT_CHANGE_ATTRIBUTE}]`,
    )) {
      marked.removeAttribute(CURRENT_CHANGE_ATTRIBUTE);
    }

    const pieces = root.querySelectorAll<HTMLElement>(
      `[data-change="${String(index)}"]`,
    );

    for (const piece of pieces) {
      piece.setAttribute(CURRENT_CHANGE_ATTRIBUTE, "true");
    }

    const target = pieces.item(0) as HTMLElement | null;

    if (target === null) {
      return;
    }

    target.setAttribute("tabindex", "-1");
    target.scrollIntoView({ block: "center" });
    target.focus({ preventScroll: true });
  };
  const step = (delta: 1 | -1): void => {
    if (total === 0) {
      return;
    }

    const base = current ?? (delta === 1 ? -1 : 0);

    goTo((base + delta + total) % total);
  };

  return (
    <section
      aria-label="Changes between versions"
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-4"
    >
      <header className="flex min-w-0 flex-col gap-0.5 border-b pb-3">
        <p className="text-[12.5px] text-foreground-600">
          <span className="font-medium text-foreground">Earlier:</span>{" "}
          {describe(earlier)}
        </p>
        <p className="text-[12.5px] text-foreground-600">
          <span className="font-medium text-foreground">Later:</span>{" "}
          {describe(later)}
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-[13px] text-foreground">
          {isEmpty
            ? "No changes between these versions"
            : getSummaryText(summary)}
        </p>
        {total > 0 && (
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                step(-1);
              }}
            >
              Previous change
            </Button>
            <span
              aria-live="polite"
              className="min-w-[88px] text-center text-[12.5px] text-foreground-600"
            >
              {current === null
                ? `${pluralize(total, "change", "changes")}`
                : `Change ${String(current + 1)} of ${String(total)}`}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                step(1);
              }}
            >
              Next change
            </Button>
          </div>
        )}
      </div>
      {isLimited && (
        <p role="note" className="text-[12.5px] text-foreground-600">
          Too many changes to show word by word. Some blocks are shown as
          deleted and inserted.
        </p>
      )}
      <div ref={container} className="document-diff min-w-0">
        {document}
      </div>
    </section>
  );
};

export { DocumentVersionChanges };
