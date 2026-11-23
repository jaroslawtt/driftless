import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type FC } from "react";
import { PrintDocument } from "./libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getDocumentPath } from "~/libs/helpers/helpers";
import { getDocument } from "~/packages/documents/api/api";

type Properties = {
  params: Promise<{ id: string }>;
};

// `/documents/<id>/print` (ADR-0025, decision 3): the document's text for
// the browser's print dialog, which is also how a PDF is made. The rights
// are those of reading the document (`GET /documents/:id`): a stranger, a
// missing document and a malformed id are the same 404, a member's document
// in Trash too. The owner's document in Trash is not printed (like the
// export, "Restore it first, or export all documents"). A GET of a page
// under the session cookie, so, like the editor, it needs no
// `Sec-Fetch-Site` check.
const DocumentPrintPage: FC<Properties> = async ({ params }) => {
  const { id } = await params;
  const document = await getDocument(id);

  if (document === null) {
    notFound();
  }

  if (document.trashedAt !== null) {
    return (
      <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            This document is in Trash
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Restore it first, or export all documents.
          </p>
        </div>
        <div>
          <Button asChild>
            <Link href={getDocumentPath(document.id)}>Open the document</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <PrintDocument
      content={document.content}
      documentId={document.id}
      title={document.title}
    />
  );
};

// The 404 of the print page: the same answer for every document the user may
// not read.
const DocumentPrintNotFoundPage: FC = () => {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          This document isn&rsquo;t available
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          It may have been deleted, or you no longer have access to it.
        </p>
      </div>
      <div>
        <Button asChild>
          <Link href={AppRoute.ROOT}>Go to your documents</Link>
        </Button>
      </div>
    </main>
  );
};

// The browser tab, and the name "Save as PDF" proposes: the document's title.
const generateDocumentPrintMetadata = async ({
  params,
}: Properties): Promise<Metadata> => {
  const { id } = await params;
  const document = await getDocument(id);

  return { title: document === null ? PRODUCT_NAME : document.title };
};

export {
  DocumentPrintNotFoundPage,
  DocumentPrintPage,
  generateDocumentPrintMetadata,
};
