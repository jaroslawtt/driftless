"use client";

import { DocumentListScope, DocumentValidationRule } from "@shared/index";
import { useRouter } from "next/navigation";
import {
  type FC,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  DOCUMENTS_EDITED_ANY_TIME,
  DOCUMENTS_EDITED_OPTIONS,
  DOCUMENTS_FILTER_DELAY,
} from "../../constants/constants";
import {
  getDocumentsPath,
  removeDocumentsFilters,
} from "../../helpers/helpers";
import {
  type DocumentsQuery,
  type DocumentsTab,
  type DocumentsView,
} from "../../types/types";
import { Icon } from "~/libs/components/components";
import {
  Button,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
} from "~/libs/components/ui/ui";

// What the panel edits: the period and the two texts as typed, untrimmed
// (getDocumentsPath trims them for the URL).
type Filters = {
  edited: DocumentsQuery["edited"];
  title: string;
  owner: string;
};

type Properties = {
  tab: DocumentsTab;
  view: DocumentsView;
  // The list's filters, order and search, from the URL.
  query: DocumentsQuery;
  // The header's tool button classes, shared with its other buttons.
  className: string;
};

type PanelProperties = {
  tab: DocumentsTab;
  query: DocumentsQuery;
  // Puts the filters into the URL at once, or after the typing pause.
  onApply: (filters: Filters) => void;
  onType: (filters: Filters) => void;
  onClear: () => void;
};

const toFilters = ({ edited, title, owner }: DocumentsQuery): Filters => ({
  edited,
  title: title ?? "",
  owner: owner ?? "",
});

const EMPTY_FILTERS: Filters = { edited: undefined, title: "", owner: "" };

const isEditedValue = (
  value: string,
): value is NonNullable<Filters["edited"]> => {
  return DOCUMENTS_EDITED_OPTIONS.some(
    (option) =>
      option.value !== DOCUMENTS_EDITED_ANY_TIME && option.value === value,
  );
};

// The panel's fields. It mounts on every opening (Radix unmounts closed
// content), so it starts from the URL then; while it is open its fields are
// its own and the URL follows them, never the other way: the URL holds the
// text trimmed, and writing it back would eat a space being typed.
const DocumentsFilterPanel: FC<PanelProperties> = ({
  tab,
  query,
  onApply,
  onType,
  onClear,
}) => {
  const id = useId();
  const [filters, setFilters] = useState(() => toFilters(query));
  const editedLabelId = `${id}-edited`;
  const titleId = `${id}-title`;
  const ownerId = `${id}-owner`;

  const changeText = (key: "owner" | "title", value: string): void => {
    const next = { ...filters, [key]: value };

    setFilters(next);
    onType(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span id={editedLabelId} className="text-[12.5px] font-medium">
          Edited
        </span>
        <RadioGroup
          aria-labelledby={editedLabelId}
          value={filters.edited ?? DOCUMENTS_EDITED_ANY_TIME}
          onValueChange={(value) => {
            const next = {
              ...filters,
              edited: isEditedValue(value) ? value : undefined,
            };

            setFilters(next);
            onApply(next);
          }}
          className="gap-1.5"
        >
          {DOCUMENTS_EDITED_OPTIONS.map(({ value, label }) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-edited-${value}`} value={value} />
              <Label
                htmlFor={`${id}-edited-${value}`}
                className="text-[13px] font-normal"
              >
                {label}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={titleId} className="text-[12.5px]">
          Title contains
        </Label>
        <Input
          id={titleId}
          type="text"
          autoComplete="off"
          maxLength={DocumentValidationRule.LIST_TEXT_MAX_LENGTH}
          value={filters.title}
          onChange={(event) => {
            changeText("title", event.target.value);
          }}
        />
      </div>
      {tab === DocumentListScope.SHARED && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ownerId} className="text-[12.5px]">
            Owner
          </Label>
          <Input
            id={ownerId}
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={DocumentValidationRule.LIST_TEXT_MAX_LENGTH}
            placeholder="Email"
            value={filters.owner}
            onChange={(event) => {
              changeText("owner", event.target.value);
            }}
          />
        </div>
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          className="h-8 px-2.5 text-[13px]"
          onClick={() => {
            setFilters(EMPTY_FILTERS);
            onClear();
          }}
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
};

// The header's Filter button and its panel (ADR-0012, decisions 5 and 8):
// "Edited", "Title contains" and, on "Shared with me", "Owner". Every change
// replaces the URL (`router.replace`, so history does not keep each letter)
// with the first page of the filtered list; the period applies at once, the
// texts 300 ms after the last keystroke, and closing the panel applies what
// is still waiting. `scroll: false` keeps Next from scrolling to and
// focusing the page segment: the page's client components are kept across
// a change of search parameters, so the panel stays open with focus in its
// field. "Clear filters" also clears the search `q` and keeps the order.
// A URL that changes by other means (Back, Forward, a link) drops a text
// still waiting: replacing the URL then would overwrite that history entry.
const DocumentsFilter: FC<Properties> = ({ tab, view, query, className }) => {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const pendingReference = useRef<{
    timeoutId: ReturnType<typeof setTimeout>;
    path: string;
  } | null>(null);
  // The last URL this component asked for, to tell its own navigation from
  // another one when the URL's query changes.
  const requestedPathReference = useRef<string | null>(null);
  const activeCount = [query.edited, query.title, query.owner].filter(
    (value) => value !== undefined,
  ).length;

  const cancelPending = useCallback((): void => {
    if (pendingReference.current !== null) {
      clearTimeout(pendingReference.current.timeoutId);
      pendingReference.current = null;
    }
  }, []);

  // Leaving the screen drops a change still waiting: replacing the URL
  // then would take the user back.
  useEffect(() => cancelPending, [cancelPending]);

  const navigate = useCallback(
    (path: string): void => {
      requestedPathReference.current = path;
      router.replace(path, { scroll: false });
    },
    [router],
  );

  const replace = (path: string): void => {
    cancelPending();
    navigate(path);
  };

  const getPath = useCallback(
    (filtersQuery: DocumentsQuery): string => {
      return getDocumentsPath({
        tab,
        ...(view === "table" ? { view } : {}),
        query: filtersQuery,
      });
    },
    [tab, view],
  );

  // The URL this screen shows, written as this component writes its own
  // (page 1, defaults left out), so its own navigation compares equal.
  const currentPath = getPath(query);

  useEffect(() => {
    if (currentPath !== requestedPathReference.current) {
      cancelPending();
    }
  }, [cancelPending, currentPath]);

  const getFilteredPath = ({ edited, title, owner }: Filters): string => {
    return getPath({
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.sort === undefined ? {} : { sort: query.sort }),
      ...(edited === undefined ? {} : { edited }),
      title,
      owner,
    });
  };

  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);

        if (!open && pendingReference.current !== null) {
          replace(pendingReference.current.path);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={className}>
          <Icon name="filter" className="size-3.5" />
          Filter
          {activeCount > 0 && (
            <>
              <span aria-hidden="true">{` · ${String(activeCount)}`}</span>
              <span className="sr-only">{`, ${String(activeCount)} active`}</span>
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Filter documents"
        className="w-72 p-4"
      >
        <DocumentsFilterPanel
          tab={tab}
          query={query}
          onApply={(filters) => {
            replace(getFilteredPath(filters));
          }}
          onType={(filters) => {
            cancelPending();
            const path = getFilteredPath(filters);
            const timeoutId = setTimeout(() => {
              pendingReference.current = null;
              navigate(path);
            }, DOCUMENTS_FILTER_DELAY);

            pendingReference.current = { timeoutId, path };
          }}
          onClear={() => {
            replace(getPath(removeDocumentsFilters(query)));
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export { DocumentsFilter };
