"use client";
import { type JSONContent } from "@tiptap/react";
import { type FC, useEffect, useMemo, useRef } from "react";
import { PRINT_IMAGES_TIMEOUT_MS } from "../../constants/constants";
import { waitForImages } from "../../helpers/helpers";
import { StaticDocumentContent } from "~/_pages/document-editor/libs/components/static-document-content/static-document-content";
import { getDocumentExtensions } from "~/_pages/document-editor/libs/extensions/extensions";
import { Button } from "~/libs/components/ui/ui";

type Properties = {
  content: JSONContent;
  documentId: string;
  title: string;
};

// The text of one document, as the editor's static render draws it, for the
// browser's print dialog (ADR-0025, decision 3): no editor, sidebar or top
// bar. Pictures load at once (`isImageEager`, a lazy one far down the page
// would never start), and the dialog opens when every one has loaded or
// failed, at most PRINT_IMAGES_TIMEOUT_MS later. The "Print" button stays,
// for a dialog the user closed or a browser that blocked the first call; it
// is not printed itself (`print:hidden`). "Save as PDF" in the dialog is the
// PDF export.
const PrintDocument: FC<Properties> = ({ content, documentId, title }) => {
  const articleReference = useRef<HTMLElement>(null);
  const extensions = useMemo(() => {
    return getDocumentExtensions("", {
      attachmentSource: { kind: "document", documentId },
      isImageEager: true,
    });
  }, [documentId]);

  useEffect(() => {
    const article = articleReference.current;
    let isActive = true;

    if (article === null) {
      return;
    }

    void waitForImages(
      [...article.querySelectorAll("img")],
      PRINT_IMAGES_TIMEOUT_MS,
    ).then(() => {
      if (isActive) {
        window.print();
      }
    });

    return (): void => {
      isActive = false;
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-[720px] px-6 py-8 print:max-w-none print:p-0">
      <div className="mb-6 flex items-center justify-between gap-4 rounded-lg border px-4 py-3 print:hidden">
        <p className="text-sm text-muted-foreground">
          The print dialog opens once the pictures have loaded. Choose Save as
          PDF to get a PDF.
        </p>
        <Button
          type="button"
          onClick={() => {
            window.print();
          }}
        >
          Print
        </Button>
      </div>
      <article ref={articleReference} aria-label={title}>
        <StaticDocumentContent
          content={content}
          extensions={extensions}
          editedLabel=""
          hasPlaceholders={false}
        />
      </article>
    </main>
  );
};

export { PrintDocument };
