"use client";
import { type DocumentVersionMetadataDto } from "@shared/index";
import { type FC, useState } from "react";
import {
  formatDocumentVersionBytes,
  formatDocumentVersionDate,
  getDocumentVersionTitle,
} from "../../helpers/helpers";
import { type MutationResult } from "../../hooks/use-document-version-history.hook";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/libs/components/ui/ui";

type Properties = {
  // The version asked about; null keeps the dialog closed.
  version: DocumentVersionMetadataDto | null;
  onClose: () => void;
  onDelete: (versionId: string) => Promise<MutationResult>;
};

// The owner's confirmation before a protected version is deleted (ADR-0017,
// decision 6): it names the version, says that the history is lost for good
// and that the current document stays as it is. Cancel and a refusal change
// nothing; the dialog stays open on a refusal and shows the backend's
// reason.
const DocumentVersionDeleteDialog: FC<Properties> = ({
  version,
  onClose,
  onDelete,
}) => {
  const [error, setError] = useState<null | string>(null);
  const [isPending, setIsPending] = useState(false);

  const handleOpenChange = (next: boolean): void => {
    if (next || isPending) {
      return;
    }

    setError(null);
    onClose();
  };

  const handleDelete = async (): Promise<void> => {
    if (version === null || isPending) {
      return;
    }

    setError(null);
    setIsPending(true);

    const result = await onDelete(version.id);

    setIsPending(false);

    if (result.status === "error") {
      setError(result.message);

      return;
    }

    onClose();
  };

  return (
    <AlertDialog open={version !== null} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this version forever?</AlertDialogTitle>
          <AlertDialogDescription>
            {version === null
              ? ""
              : `“${getDocumentVersionTitle(version)}” from ${formatDocumentVersionDate(version.createdAt)} (${formatDocumentVersionBytes(version.contentBytes)}) will be deleted and can't be brought back. The document itself stays as it is. Deleting it frees that space for new checkpoints.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p role="alert" className="min-h-4 text-[12.5px] text-destructive">
          {error}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel aria-disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            aria-disabled={isPending}
            onClick={(event) => {
              // Radix closes an AlertDialog on any action: stay open until
              // the backend has answered.
              event.preventDefault();
              void handleDelete();
            }}
          >
            {isPending ? "Deleting…" : "Delete version"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export { DocumentVersionDeleteDialog };
