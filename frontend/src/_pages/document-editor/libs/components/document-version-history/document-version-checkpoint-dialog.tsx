"use client";
import {
  DocumentVersionLimit,
  documentVersionCreateValidationSchema,
} from "@shared/index";
import { type FC, type FormEvent, useId, useState } from "react";
import { type MutationResult } from "../../hooks/use-document-version-history.hook";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "~/libs/components/ui/ui";

type Properties = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  // Resolves with what the backend answered; the dialog closes on success
  // only, so a refusal keeps the typed name and says why.
  onCreate: (name: string) => Promise<MutationResult>;
};

const NAME_ERROR = `Enter a name of 1–${DocumentVersionLimit.NAME_MAX_CHARACTERS} characters, without control characters.`;

// "Name this version" (ADR-0017): a named checkpoint of the document as the
// room holds it now. The name is checked with the shared schema before the
// request; the backend's refusal (limit, archived, access) is shown here and
// adds nothing to the timeline.
const DocumentVersionCheckpointDialog: FC<Properties> = ({
  isOpen,
  onOpenChange,
  onCreate,
}) => {
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<null | string>(null);
  const [isPending, setIsPending] = useState(false);

  const handleOpenChange = (next: boolean): void => {
    // The request is out: closing now would hide its outcome.
    if (isPending) {
      return;
    }

    if (!next) {
      setName("");
      setError(null);
    }

    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();

    if (isPending) {
      return;
    }

    if (!documentVersionCreateValidationSchema.safeParse({ name }).success) {
      setError(NAME_ERROR);

      return;
    }

    setError(null);
    setIsPending(true);

    const result = await onCreate(name);

    setIsPending(false);

    if (result.status === "error") {
      setError(result.message);

      return;
    }

    setName("");
    onOpenChange(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>Name this version</DialogTitle>
            <DialogDescription>
              Saves the document as it is now. A named version is kept until the
              owner deletes it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-[13px] font-medium">
              Version name
            </label>
            <Input
              id={inputId}
              value={name}
              autoComplete="off"
              aria-invalid={error !== null}
              aria-describedby={error === null ? undefined : errorId}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            <p
              id={errorId}
              role="alert"
              className="min-h-4 text-[12.5px] text-destructive"
            >
              {error}
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              aria-disabled={isPending}
              onClick={() => {
                handleOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" aria-disabled={isPending}>
              {isPending ? "Saving…" : "Save version"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export { DocumentVersionCheckpointDialog };
