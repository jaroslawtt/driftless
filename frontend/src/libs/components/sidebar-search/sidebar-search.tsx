"use client";

import { DocumentValidationRule } from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, type FormEvent, type ReactNode, useState } from "react";
import { Icon } from "../icon/icon";
import { Input, Label } from "../ui/ui";
import { AppRoute } from "~/libs/enums/enums";

type SearchParameter = {
  name: string;
  value: string;
};

type Properties = {
  // The parameters of the URL a search leads to, in that URL's order. The
  // one named `q` is the field, its value the search on screen; the others
  // go as they are, in hidden fields. Without a `q` the field comes last.
  parameters?: readonly SearchParameter[];
  placeholder?: string;
};

const SEARCH_INPUT_ID = "document-search";

const SEARCH_PARAMETER = "q";

const NO_PARAMETERS: readonly SearchParameter[] = [];

const toHiddenFields = (parameters: readonly SearchParameter[]): ReactNode => {
  return parameters.map(({ name, value }) => (
    <input key={name} type="hidden" name={name} value={value} />
  ));
};

// The sidebar's search (ADR-0012, decision 6): a GET form on `/`, so it
// works as a plain navigation without JavaScript too, the fields in the
// URL's order. With JavaScript, Enter pushes the URL (`router.push`, so
// Back returns to the list before the search) with the text trimmed and no
// `q` for a blank one. The field follows the search on screen when that
// changes (Back, the chip's reset) and keeps focus. Escape clears it, as
// Chrome and Safari do for a search field, in every browser.
const SidebarSearch: FC<Properties> = ({
  parameters = NO_PARAMETERS,
  placeholder = "Search",
}) => {
  const router = useRouter();
  const fieldIndex = parameters.findIndex(
    ({ name }) => name === SEARCH_PARAMETER,
  );
  const before =
    fieldIndex === -1 ? parameters : parameters.slice(0, fieldIndex);
  const after =
    fieldIndex === -1 ? NO_PARAMETERS : parameters.slice(fieldIndex + 1);
  const query = parameters[fieldIndex]?.value ?? "";
  const [value, setValue] = useState(query);
  const [shownQuery, setShownQuery] = useState(query);

  // Another search on screen replaces what the field holds; adjusting state
  // while rendering keeps the field, and its focus, mounted.
  if (query !== shownQuery) {
    setShownQuery(query);
    setValue(query);
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    const text = value.trim();
    const search = new URLSearchParams([
      ...before.map(({ name, value: parameter }) => [name, parameter]),
      ...(text === "" ? [] : [[SEARCH_PARAMETER, text]]),
      ...after.map(({ name, value: parameter }) => [name, parameter]),
    ]);
    const searchString = search.toString();

    router.push(
      searchString === "" ? AppRoute.ROOT : `${AppRoute.ROOT}?${searchString}`,
    );
  };

  return (
    <form
      role="search"
      action={AppRoute.ROOT}
      method="get"
      onSubmit={handleSubmit}
      className="relative mb-[18px]"
    >
      {toHiddenFields(before)}
      <Label htmlFor={SEARCH_INPUT_ID} className="sr-only">
        Search documents
      </Label>
      <Icon
        name="search"
        className="pointer-events-none absolute top-[11px] left-2.5 size-3.5 text-muted-foreground"
      />
      <Input
        id={SEARCH_INPUT_ID}
        type="search"
        name={SEARCH_PARAMETER}
        enterKeyHint="search"
        maxLength={DocumentValidationRule.LIST_TEXT_MAX_LENGTH}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            setValue("");
          }
        }}
        className="h-9 border-border bg-background pr-3 pl-[31px] text-[13px] md:text-[13px]"
      />
      {toHiddenFields(after)}
    </form>
  );
};

export { SidebarSearch };
