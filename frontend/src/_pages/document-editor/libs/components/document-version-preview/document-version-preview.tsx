"use client";
import { type DocumentVersionMetadataDto } from "@shared/index";
import { type JSONContent } from "@tiptap/react";
import { type FC, useMemo, useState } from "react";
import { getDocumentExtensions } from "../../extensions/get-document-extensions";
import {
  formatDocumentVersionDate,
  getDocumentVersionAuthor,
  getDocumentVersionTitle,
} from "../../helpers/helpers";
import { type VersionView } from "../../hooks/use-document-version-history.hook";
import { StaticDocumentContent } from "../static-document-content/static-document-content";
import { DocumentVersionChanges } from "./document-version-changes";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "~/libs/components/ui/ui";

type PaneProperties = {
  heading: string;
  version: DocumentVersionMetadataDto | undefined;
  view: VersionView;
  userId: string;
  memberEmails: ReadonlyMap<string, string>;
  onRetry: (versionId: string) => void;
};

// One version, read-only: its name, date and author, then the rich text drawn
// by the static render with its own extension list. No editor, no Y.Doc and
// no UndoManager is created for it, and nothing here can write to the
// document (ticket version-history/05). A version written by another editor
// schema has metadata only.
const VersionPane: FC<PaneProperties> = ({
  heading,
  version,
  view,
  userId,
  memberEmails,
  onRetry,
}) => {
  const extensions = useMemo(() => {
    return getDocumentExtensions("", { isEditable: false });
  }, []);
  const meta = view.status === "ready" ? view.detail.version : version;

  return (
    <section
      aria-label={heading}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-4"
    >
      <header className="flex min-w-0 flex-col gap-0.5 border-b pb-3">
        <p className="text-[11px] tracking-wide text-foreground-600 uppercase">
          {heading}
        </p>
        <h3 className="text-[14px] font-medium break-words">
          {meta === undefined ? "Version" : getDocumentVersionTitle(meta)}
        </h3>
        {meta !== undefined && (
          <p className="text-[12.5px] text-foreground-600">
            {formatDocumentVersionDate(meta.createdAt)} ·{" "}
            {getDocumentVersionAuthor(meta, userId, memberEmails)}
          </p>
        )}
      </header>
      {view.status === "loading" && (
        <p
          role="status"
          className="flex items-center gap-2 text-[13px] text-foreground-600"
        >
          <Spinner className="size-4" /> Loading this version…
        </p>
      )}
      {view.status === "error" && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-[13px] text-destructive">{view.message}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onRetry(view.versionId);
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {view.status === "ready" && !view.detail.compatible && (
        <p role="note" className="text-[13px] text-foreground-700">
          This version was written by another version of the editor, so it
          can&apos;t be shown here. Its date and name are kept.
        </p>
      )}
      {view.status === "ready" && view.detail.compatible && (
        <article aria-label={`${heading} content`} className="min-w-0">
          <StaticDocumentContent
            // Checked against the shared content schema when it was read; only
            // exactOptionalPropertyTypes keeps the two types apart.
            content={view.detail.content as JSONContent}
            extensions={extensions}
            editedLabel=""
            hasPlaceholders={false}
          />
        </article>
      )}
    </section>
  );
};

type Properties = {
  view: VersionView;
  compare: null | VersionView;
  items: DocumentVersionMetadataDto[];
  userId: string;
  memberEmails: ReadonlyMap<string, string>;
  // The owner's delete of a protected version (the panel asks first), or
  // null where the caller may not delete this one.
  onDelete: null | ((versionId: string) => void);
  // The owner's restore of the selected version (ADR-0017, decision 6), or
  // null where it is not offered: not the owner, restore is off on the
  // server, the document is archived, or the version can't be shown.
  onRestore: null | ((versionId: string) => void);
  onBack: () => void;
  onCompareWith: (versionId: null | string) => void;
  onRetry: (versionId: string) => void;
};

const NO_COMPARISON = "none";

type CompareMode = "changes" | "side-by-side";

const COMPARE_MODES = [
  { id: "changes", label: "Changes" },
  { id: "side-by-side", label: "Side by side" },
] as const satisfies { id: CompareMode; label: string }[];

// The preview of one version, or, when a second one is chosen, the changes
// between the two in one document ("Changes", ADR-0027) or the two side by
// side. A version written by another editor schema is not compared: both
// are shown side by side, the way it was explained before. Back returns to
// the timeline and drops what was loaded.
const DocumentVersionPreview: FC<Properties> = ({
  view,
  compare,
  items,
  userId,
  memberEmails,
  onDelete,
  onRestore,
  onBack,
  onCompareWith,
  onRetry,
}) => {
  const candidates = items.filter((item) => item.id !== view.versionId);
  const [mode, setMode] = useState<CompareMode>("changes");
  // Earlier to later by history sequence, whichever was opened first.
  const comparison = (() => {
    if (
      compare === null ||
      view.status !== "ready" ||
      !view.detail.compatible ||
      compare.status !== "ready" ||
      !compare.detail.compatible
    ) {
      return null;
    }

    const first = {
      version: view.detail.version,
      content: view.detail.content,
    };
    const second = {
      version: compare.detail.version,
      content: compare.detail.content,
    };

    return first.version.historySequence <= second.version.historySequence
      ? { earlier: first, later: second }
      : { earlier: second, later: first };
  })();
  const isChangesView = comparison !== null && mode === "changes";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          Back to history
        </Button>
        {candidates.length > 0 && (
          <div className="flex items-center gap-2">
            <span
              id="version-compare-label"
              className="text-[12.5px] text-foreground-600"
            >
              Compare with
            </span>
            <Select
              value={compare?.versionId ?? NO_COMPARISON}
              onValueChange={(value) => {
                onCompareWith(value === NO_COMPARISON ? null : value);
              }}
            >
              <SelectTrigger
                aria-labelledby="version-compare-label"
                className="h-[30px] w-[200px] text-[12.5px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_COMPARISON}>No comparison</SelectItem>
                {candidates.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {getDocumentVersionTitle(item)} ·{" "}
                    {formatDocumentVersionDate(item.createdAt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {compare !== null && (
          <div role="group" aria-label="Comparison view" className="flex">
            {COMPARE_MODES.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={mode === item.id ? "default" : "outline"}
                aria-pressed={mode === item.id}
                onClick={() => {
                  setMode(item.id);
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
        )}
        {onRestore !== null &&
          view.status === "ready" &&
          view.detail.compatible && (
            <Button
              type="button"
              size="sm"
              className="ml-auto"
              onClick={() => {
                onRestore(view.versionId);
              }}
            >
              Restore this version
            </Button>
          )}
        {onDelete !== null && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={
              onRestore === null
                ? "ml-auto text-destructive"
                : "text-destructive"
            }
            onClick={() => {
              onDelete(view.versionId);
            }}
          >
            Delete this version
          </Button>
        )}
      </div>
      {isChangesView ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DocumentVersionChanges
            key={`${comparison.earlier.version.id}:${comparison.later.version.id}`}
            earlier={comparison.earlier}
            later={comparison.later}
          />
        </div>
      ) : (
        <div
          className={
            compare === null
              ? "min-h-0 flex-1 overflow-y-auto"
              : "grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto md:grid-cols-2"
          }
        >
          <VersionPane
            heading={compare === null ? "Selected version" : "Version A"}
            version={items.find((item) => item.id === view.versionId)}
            view={view}
            userId={userId}
            memberEmails={memberEmails}
            onRetry={onRetry}
          />
          {compare !== null && (
            <VersionPane
              heading="Version B"
              version={items.find((item) => item.id === compare.versionId)}
              view={compare}
              userId={userId}
              memberEmails={memberEmails}
              onRetry={onRetry}
            />
          )}
        </div>
      )}
    </div>
  );
};

export { DocumentVersionPreview };
