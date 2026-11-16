"use client";
import { type SpaceDto } from "@shared/index";
import { type FC, useEffect, useId, useMemo, useState } from "react";
import { Icon } from "../icon/icon";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
} from "../ui/ui";
import { cn, getMovePlaces, getPlaceValue } from "~/libs/helpers/helpers";
import {
  type DocumentPlace,
  type MoveDocumentTarget,
} from "~/libs/types/types";
import { spaceSharingGetAction } from "~/packages/spaces/spaces";

type Properties = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  documents: readonly MoveDocumentTarget[];
  // The user's own spaces with their folders, as the page read them.
  spaces: readonly SpaceDto[];
  // A move is out: the choice, the search and the buttons are inert and the
  // dialog does not close.
  isPending: boolean;
  onConfirm: (target: DocumentPlace) => void;
  // Called when the dialog has closed, so focus can go back to the button
  // that asked (Radix would return it to a menu item that is gone).
  onCloseAutoFocus: (event: Event) => void;
};

type FormProperties = Omit<
  Properties,
  "isOpen" | "onCloseAutoFocus" | "onOpenChange"
> & { onCancel: () => void };

// The place every document lies in now, if it is the same one: it is marked
// "Current" in the list.
const getCurrentValue = (
  documents: readonly MoveDocumentTarget[],
): string | null => {
  const values = new Set(
    documents.map(({ space }) =>
      getPlaceValue({
        spaceId: space?.id ?? null,
        folderId: space?.folder?.id ?? null,
      }),
    ),
  );

  return values.size === 1 ? ([...values][0] ?? null) : null;
};

// How many people a space has besides its owner, as far as the dialog has
// read it: not yet (`undefined`), a count, or unknown (the read failed).
type MemberCounts = Readonly<Record<string, null | number>>;

const getSourceSpaces = (
  documents: readonly MoveDocumentTarget[],
): { id: string; name: string }[] => {
  const sources = new Map<string, string>();

  for (const { space } of documents) {
    if (space !== null) {
      sources.set(space.id, space.name);
    }
  }

  return [...sources].map(([id, name]) => ({ id, name }));
};

// Taking a document out of a space, or into another one, ends the access its
// members had through the source space, except what was shared with them
// separately (ADR-0020, decision 1). The warning is shown before the request,
// from `GET /spaces/:id/sharing` of each source space; a source whose members
// could not be read gets a cautious line instead of silence.
const getMoveWarnings = (
  sources: readonly { id: string; name: string }[],
  counts: MemberCounts,
  target: DocumentPlace | null,
): string[] => {
  if (target === null) {
    return [];
  }

  const warnings: string[] = [];

  for (const { id, name } of sources) {
    if (id === target.spaceId || !(id in counts)) {
      continue;
    }

    const count = counts[id];

    if (count === null) {
      warnings.push(
        `Couldn't check who has access to “${name}”. People who do may lose access to the moved documents, except those shared with them separately.`,
      );
    } else if (count !== undefined && count > 0) {
      warnings.push(
        `${count === 1 ? "1 person has" : `${count} people have`} access to “${name}” and will lose access to the moved documents, except those shared with them separately.`,
      );
    }
  }

  return warnings;
};

const MoveForm: FC<FormProperties> = ({
  documents,
  spaces,
  isPending,
  onConfirm,
  onCancel,
}) => {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const places = useMemo(() => getMovePlaces(spaces, query), [spaces, query]);
  const all = useMemo(() => getMovePlaces(spaces, ""), [spaces]);
  const current = getCurrentValue(documents);
  const target = all.find(({ value }) => value === selected)?.place ?? null;
  const sources = getSourceSpaces(documents);
  // The parent may hand a new array every render; the effect follows the ids.
  const sourceKey = sources.map(({ id }) => id).join(",");
  const [counts, setCounts] = useState<MemberCounts>({});
  const warnings = getMoveWarnings(sources, counts, target);
  const ownedCount = spaces.filter(({ access }) => access === "owner").length;

  // Reads the members of each source space once, when the dialog opens: the
  // owner may be warned before choosing, and a failed read is a line of its
  // own, not an empty answer.
  useEffect(() => {
    let isCurrent = true;

    for (const id of sourceKey === "" ? [] : sourceKey.split(",")) {
      void spaceSharingGetAction(id).then(
        (result) => {
          if (isCurrent) {
            setCounts((current) => ({
              ...current,
              [id]:
                result.status === "success" ? result.data.members.length : null,
            }));
          }
        },
        () => {
          if (isCurrent) {
            setCounts((current) => ({ ...current, [id]: null }));
          }
        },
      );
    }

    return () => {
      isCurrent = false;
    };
  }, [sourceKey]);

  return (
    <>
      <div className="flex flex-col gap-3">
        <Label htmlFor={searchId} className="sr-only">
          Search places
        </Label>
        <div className="relative">
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-foreground-400"
          />
          <Input
            id={searchId}
            type="search"
            value={query}
            placeholder="Search places"
            autoComplete="off"
            readOnly={isPending}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            className="pl-8"
          />
        </div>
        <p role="status" className="sr-only">
          {places.length === 0
            ? "No places match"
            : `${places.length} ${places.length === 1 ? "place" : "places"}`}
        </p>
        {places.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">
            No places match &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : (
          <RadioGroup
            aria-label="Place"
            value={selected ?? ""}
            onValueChange={(value) => {
              if (!isPending) {
                setSelected(value);
              }
            }}
            className="max-h-64 gap-0.5 overflow-y-auto"
          >
            {places.map(({ value, label, depth }) => {
              const id = `${searchId}-${value}`;

              return (
                <Label
                  key={value}
                  htmlFor={id}
                  className={cn(
                    "flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] font-normal hover:bg-accent",
                    depth === 1 && "ml-5",
                    selected === value && "bg-accent font-medium",
                  )}
                >
                  <RadioGroupItem value={value} id={id} />
                  <Icon
                    name={
                      value === "none"
                        ? "file"
                        : depth === 0
                          ? "layers"
                          : "folder"
                    }
                    className="size-3.5 shrink-0 text-foreground-400"
                  />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {value === current && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      Current
                    </span>
                  )}
                </Label>
              );
            })}
          </RadioGroup>
        )}
        {warnings.length > 0 && (
          <div
            role="status"
            className="flex flex-col gap-1 rounded-md border border-callout-warning-border bg-callout-warning px-3 py-2 text-[12.5px]"
          >
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}
        {ownedCount === 0 && (
          <p className="text-[12.5px] text-muted-foreground">
            You have no spaces yet. Create one with &ldquo;New space&rdquo; in
            the sidebar.
          </p>
        )}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={isPending ? "true" : undefined}
          className="aria-disabled:cursor-not-allowed"
          onClick={() => {
            if (!isPending) {
              onCancel();
            }
          }}
        >
          Cancel
        </Button>
        <Button
          type="button"
          aria-disabled={isPending || target === null ? "true" : undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => {
            if (!isPending && target !== null) {
              onConfirm(target);
            }
          }}
        >
          {isPending ? "Moving…" : "Move"}
        </Button>
      </DialogFooter>
    </>
  );
};

// "Move to…" (ADR-0020, decisions 3 and 6): a list of the user's places, "No
// space" first, then each space with its folders, with a search by name.
// Choosing a place and pressing Move sends one request for every document
// (the provider's runMove). While it is out the dialog is inert and Escape,
// Cancel and a click outside do not close it. The search and the choice live
// in the form, which Radix unmounts on close, so every opening starts clean.
const MoveDocumentsDialog: FC<Properties> = ({
  isOpen,
  onOpenChange,
  documents,
  spaces,
  isPending,
  onConfirm,
  onCloseAutoFocus,
}) => {
  const [single] = documents;
  const isSingle = documents.length === 1 && single !== undefined;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!isPending) {
          onOpenChange(open);
        }
      }}
    >
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Move to…</DialogTitle>
          <DialogDescription>
            {isSingle
              ? `Choose where to put “${single.title}”.`
              : `Choose where to put ${documents.length} documents.`}
          </DialogDescription>
        </DialogHeader>
        <MoveForm
          documents={documents}
          spaces={spaces}
          isPending={isPending}
          onConfirm={onConfirm}
          onCancel={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

export { MoveDocumentsDialog };
