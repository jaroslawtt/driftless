import { type FC } from "react";
import { type EditorDocument } from "../../types/types";

type Properties = {
  document: EditorDocument;
};

// Word count and creation date, as static text.
const EditorStatusBar: FC<Properties> = ({ document }) => {
  return (
    <footer className="flex h-9 shrink-0 items-center justify-between border-t border-muted px-5 text-[11.5px] text-muted-foreground">
      <span>{`${document.wordCount} words`}</span>
      <span>{document.createdLabel}</span>
    </footer>
  );
};

export { EditorStatusBar };
