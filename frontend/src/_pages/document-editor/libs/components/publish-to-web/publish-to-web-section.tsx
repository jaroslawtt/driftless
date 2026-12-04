"use client";
import { type DocumentPublicationDto } from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { PUBLISH_TO_WEB_TEXT } from "../../constants/constants";
import { type RunOneChange } from "../../hooks/hooks";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  Label,
  Switch,
} from "~/libs/components/ui/ui";
import {
  formatUtcDateTime,
  getPublishedPagePath,
} from "~/libs/helpers/helpers";
import {
  documentPublicationPublishAction,
  documentPublicationUnpublishAction,
} from "~/packages/document-publications/document-publications";

// aria-disabled rather than disabled: a disabled control drops keyboard
// focus, and focus would fall out of the popover.
const INERT_CLASS = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
const SMALL_BUTTON_CLASS = `h-[30px] px-2.5 text-[12.5px] text-foreground-700 ${INERT_CLASS}`;

type PublishToWebSectionProperties = {
  documentId: string;
  // `null`: not published.
  publication: DocumentPublicationDto | null;
  isSaving: boolean;
  run: RunOneChange;
  announce: (text: string) => void;
  onChange: (next: DocumentPublicationDto | null) => void;
};

// The contents of the owner's Publish to web popover (ADR-0029, decisions 2,
// 3 and 16): a switch, the guest link with its time, and "Update published
// version" once the document has moved on. The link and the time are only
// what the backend answered; every change goes through the popover's one
// change at a time (`run`), so while one is out every control here is inert.
// The confirmations are AlertDialogs rendered inside the popover's React
// tree: Radix counts focus and clicks in them as inside the popover, so it
// stays open under them.
const PublishToWebSection: FC<PublishToWebSectionProperties> = ({
  documentId,
  publication,
  isSaving,
  run,
  announce,
  onChange,
}) => {
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [isUnpublishOpen, setIsUnpublishOpen] = useState(false);
  const publishSwitch = useRef<HTMLButtonElement>(null);
  const ids = {
    switch: useId(),
    description: useId(),
    field: useId(),
  };
  const url =
    publication === null
      ? ""
      : `${window.location.origin}${getPublishedPagePath(publication.token)}`;

  const onToggle = (isOn: boolean): void => {
    if (isSaving) {
      return;
    }

    if (isOn) {
      setIsPublishOpen(true);
    } else {
      setIsUnpublishOpen(true);
    }
  };

  const onPublish = (): void => {
    run({
      request: () => {
        return documentPublicationPublishAction(documentId);
      },
      onSuccess: onChange,
      notice: "Published",
    });
  };

  const onUpdate = (): void => {
    if (isSaving) {
      return;
    }

    run({
      request: () => {
        return documentPublicationPublishAction(documentId);
      },
      onSuccess: onChange,
      notice: "Published version updated",
    });
  };

  const onUnpublish = (): void => {
    run({
      request: () => {
        return documentPublicationUnpublishAction(documentId);
      },
      onSuccess: () => {
        onChange(null);
      },
      notice: "Unpublished",
    });
  };

  // Inert while a change is in flight: the link on screen may be about to
  // stop working.
  const onCopy = async (): Promise<void> => {
    if (isSaving) {
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      announce("Copied");
    } catch {
      announce("Couldn't copy. Select the link and copy it.");
    }
  };

  // No trigger to return to: focus goes back to the switch.
  const returnFocus = (event: Event): void => {
    event.preventDefault();
    publishSwitch.current?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.switch} className="text-[13px]">
            Publish to web
          </Label>
          <p
            id={ids.description}
            className="text-[12.5px] text-muted-foreground"
          >
            {publication === null
              ? PUBLISH_TO_WEB_TEXT.off
              : PUBLISH_TO_WEB_TEXT.on}
          </p>
        </div>
        <Switch
          ref={publishSwitch}
          id={ids.switch}
          checked={publication !== null}
          aria-describedby={ids.description}
          aria-disabled={isSaving}
          className={INERT_CLASS}
          onCheckedChange={onToggle}
        />
      </div>

      {publication !== null && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.field} className="text-[12.5px]">
              Public link
            </Label>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id={ids.field}
                readOnly
                value={url}
                spellCheck={false}
                className="h-[30px] font-mono text-[12px]"
                onFocus={(event) => {
                  event.currentTarget.select();
                }}
              />
              <Button
                type="button"
                variant="outline"
                aria-label="Copy public link"
                aria-disabled={isSaving}
                className={SMALL_BUTTON_CLASS}
                onClick={() => {
                  void onCopy();
                }}
              >
                Copy link
              </Button>
            </div>
          </div>
          <p className="text-[12.5px] text-foreground-600">
            {`Published version from ${formatUtcDateTime(publication.updatedAt)}`}
          </p>
          {!publication.isCurrent && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] text-foreground-600">
                {PUBLISH_TO_WEB_TEXT.outdated}
              </p>
              <Button
                type="button"
                variant="outline"
                aria-disabled={isSaving}
                className={SMALL_BUTTON_CLASS}
                onClick={onUpdate}
              >
                Update published version
              </Button>
            </div>
          )}
        </>
      )}

      <AlertDialog open={isPublishOpen} onOpenChange={setIsPublishOpen}>
        <AlertDialogContent onCloseAutoFocus={returnFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish to web?</AlertDialogTitle>
            <AlertDialogDescription>
              Anyone with the link can read this page without signing in. It
              shows the document as it is now, with its pictures; comments,
              history and names are not shown.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onPublish}>Publish</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isUnpublishOpen} onOpenChange={setIsUnpublishOpen}>
        <AlertDialogContent onCloseAutoFocus={returnFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>Unpublish this page?</AlertDialogTitle>
            <AlertDialogDescription>
              The link will stop working for good. Publishing again makes a new
              link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onUnpublish}>
              Unpublish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export { PublishToWebSection };
