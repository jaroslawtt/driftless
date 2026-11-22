"use client";
import { type AccountPublicationsResponseDto } from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { type PublicationsSettings } from "../../types/types";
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
} from "~/libs/components/ui/ui";
import { getPublishedPagePath } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  accountPublicationsListAction,
  documentPublicationUnpublishAction,
} from "~/packages/document-publications/document-publications";

type Item = AccountPublicationsResponseDto["items"][number];

type Properties = {
  // The list as the server read it for this page (never `off`: the section
  // is not drawn then).
  initial: Exclude<PublicationsSettings, { status: "off" }>;
};

// "Published 2026-11-22", the UTC date of the first publication.
const getPublishedLabel = (publishedAt: string): string => {
  return `Published ${publishedAt.slice(0, 10)}`;
};

// The Published pages section of /settings (ADR-0029, decisions 3 and 16):
// the owner's published documents, most recently refreshed first, each with
// "Copy link" (the guest address, the page's origin and /p/<token>) and
// "Unpublish" behind a confirmation. One request at a time: while one is out
// every button is aria-disabled and ignored. The list on screen is only the
// server's answer, read again after each change; the result is spoken in a
// polite status line, a refusal in an alert.
const PublishedPagesSection: FC<Properties> = ({ initial }) => {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isPendingRef = useRef(false);
  const [list, setList] = useState(initial);
  const [isPending, setIsPending] = useState(false);
  const [confirming, setConfirming] = useState<Item | null>(null);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");

  const reload = async (): Promise<null | string> => {
    const result = await accountPublicationsListAction();

    if (result.status === "success") {
      setList({ status: "on", items: result.data.items });

      return null;
    }

    setList({ status: "error" });

    return result.message;
  };

  const run = async (
    request: () => Promise<{ message: string } | { refusal: string }>,
  ): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");

    try {
      const outcome = await request();
      const readFailure = await reload();

      if ("refusal" in outcome) {
        setRefusal(outcome.refusal);
      } else if (readFailure === null) {
        setNotice(outcome.message);
      }
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);

      // The row of the button that was pressed is gone: focus goes to the
      // heading rather than to the page's body.
      if (
        document.activeElement === null ||
        document.activeElement === document.body
      ) {
        headingRef.current?.focus();
      }
    }
  };

  const unpublish = (item: Item): void => {
    setConfirming(null);
    void run(async () => {
      const result = await documentPublicationUnpublishAction(item.documentId);

      return result.status === "success"
        ? { message: `Unpublished ${item.title}.` }
        : { refusal: result.message };
    });
  };

  const copy = async (item: Item): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${getPublishedPagePath(item.token)}`,
      );
      setRefusal(null);
      setNotice(`Link to ${item.title} copied.`);
    } catch {
      setNotice("");
      setRefusal("Couldn't copy the link.");
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="text-[15px] font-semibold outline-none"
        >
          Published pages
        </h2>
        <p className="text-[13px] text-foreground-600">
          Documents anyone with the link can read without signing in.
        </p>
      </div>

      {list.status === "error" ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Couldn&apos;t load your published pages.
          </p>
          <Button
            variant="outline"
            aria-disabled={isPending}
            onClick={() => {
              void run(() => Promise.resolve({ message: "" }));
            }}
          >
            Try again
          </Button>
        </div>
      ) : list.items.length === 0 ? (
        <p className="text-[13px] text-foreground-600">
          You haven&apos;t published anything
        </p>
      ) : (
        <ul
          aria-busy={isPending}
          className="flex flex-col divide-y divide-border rounded-lg border border-border"
        >
          {list.items.map((item) => (
            <li
              key={item.documentId}
              className="flex items-center gap-3 px-4 py-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13.5px] font-medium">
                  {item.title}
                </span>
                <span className="text-[12.5px] text-foreground-600">
                  {getPublishedLabel(item.publishedAt)}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-disabled={isPending}
                aria-label={`Copy link to ${item.title}`}
                onClick={() => {
                  void copy(item);
                }}
              >
                Copy link
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-disabled={isPending}
                aria-label={`Unpublish ${item.title}`}
                onClick={() => {
                  if (!isPendingRef.current) {
                    setConfirming(item);
                  }
                }}
              >
                Unpublish
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog
        open={confirming !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setConfirming(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unpublish this page?</AlertDialogTitle>
            <AlertDialogDescription>
              The link will stop working for good. Publishing again makes a new
              link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (confirming !== null) {
                  unpublish(confirming);
                }
              }}
            >
              Unpublish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p role="alert" className="text-sm text-destructive empty:hidden">
        {refusal}
      </p>
      <p role="status" className="text-sm empty:hidden">
        {notice}
      </p>
    </section>
  );
};

export { PublishedPagesSection };
