import { type FC } from "react";
import { type EditorDocument } from "../../types/types";
import { Checkbox } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  document: EditorDocument;
};

const TITLE_ID = "document-title";
const PRIORITIES_HEADING_ID = "document-priorities";
const NOTES_HEADING_ID = "document-notes";

const SUBHEADING_CLASS = "font-serif text-xl font-semibold";

// The document itself, drawn from static data: nothing here is editable and
// there is no caret. The checklist only shows each item's state, so its
// checkboxes are disabled: out of the tab order, their checked state still
// announced. They keep the full colour of the design rather than the faded
// look of a disabled control.
const DocumentBody: FC<Properties> = ({ document }) => {
  return (
    <article aria-labelledby={TITLE_ID} className="w-full max-w-[640px]">
      <h1
        id={TITLE_ID}
        className="mb-2 font-serif text-4xl leading-[normal] font-semibold tracking-[-0.02em]"
      >
        {document.title}
      </h1>
      <p className="mb-7 text-[12.5px] leading-[normal] text-muted-foreground">
        {document.editedLabel}
      </p>

      <p className="mb-5 font-serif text-[17px] leading-[1.7] text-primary">
        {document.intro}
      </p>

      <h2 id={PRIORITIES_HEADING_ID} className={cn(SUBHEADING_CLASS, "mb-3")}>
        Priorities
      </h2>
      <ul
        aria-labelledby={PRIORITIES_HEADING_ID}
        className="flex flex-col gap-2.5 pb-6"
      >
        {document.priorities.map(({ text, isDone }, index) => {
          const checkboxId = `priority-${index}`;

          return (
            <li key={text} className="flex items-start gap-2.5">
              <Checkbox
                id={checkboxId}
                checked={isDone}
                disabled
                className="mt-[3px] disabled:cursor-default disabled:opacity-100"
              />
              <label
                htmlFor={checkboxId}
                className={cn(
                  "font-serif text-[17px] leading-normal",
                  isDone
                    ? "text-muted-foreground line-through"
                    : "text-primary",
                )}
              >
                {text}
              </label>
            </li>
          );
        })}
      </ul>

      <blockquote className="mb-6 border-l-2 border-border py-0.5 pl-4">
        <p className="font-serif text-base leading-[1.6] text-foreground-600">
          {document.quote}
        </p>
      </blockquote>

      <h2 id={NOTES_HEADING_ID} className={cn(SUBHEADING_CLASS, "mb-2.5")}>
        Notes
      </h2>
      <ul
        aria-labelledby={NOTES_HEADING_ID}
        className="list-disc pl-5 font-serif text-[17px] leading-[1.7] text-primary"
      >
        {document.notes.map((note) => (
          <li key={note} className="mb-1 last:mb-0">
            {note}
          </li>
        ))}
      </ul>
    </article>
  );
};

export { DocumentBody };
