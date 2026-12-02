"use client";
import { type AccountPublicationsResponseDto } from "@shared/index";
import { type FC, useRef, useState } from "react";
import { SettingsCardId } from "../../constants/constants";
import { type PublicationsSettings } from "../../types/types";
import { SettingsCard } from "../settings-card/settings-card";
import { SettingsRow } from "../settings-row/settings-row";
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

// The Published pages card of /settings (ADR-0029, decisions 3 and 16): a row
// for each of the owner's published documents, most recently refreshed first, with
// "Copy link" (the guest address, the page's origin and /p/<token>) and
// "Unpublish" behind a confirmation. One request at a time: while one is out
// every button is aria-disabled and ignored. The list on screen is only the
// server's answer, read again after each change; the result is spoken in a
// polite status line, a refusal in an alert.
const PublishedPagesSection: FC<Properties> = ({ initial }) => {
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
    <SettingsCard
      id={SettingsCardId.PUBLISHED_PAGES}
      title="Published pages"
      description="Documents anyone with the link can read without signing in."
      headingRef={headingRef}
    >
      {list.status === "error" ? (
        <SettingsRow
          label={
            <p role="alert" className="font-normal">
              Couldn&apos;t load your published pages.
            </p>
          }
          control={
            <Button
              variant="outline"
              size="sm"
              aria-disabled={isPending}
              onClick={() => {
                void run(() => Promise.resolve({ message: "" }));
              }}
            >
              Try again
            </Button>
          }
        />
      ) : list.items.length === 0 ? (
        <p className="border-t border-border px-5 py-4 text-[13px] text-foreground-600">
          You haven&apos;t published anything
        </p>
      ) : (
        <ul aria-busy={isPending} className="flex flex-col">
          {list.items.map((item) => (
            <SettingsRow
              key={item.documentId}
              as="li"
              label={<span className="block truncate">{item.title}</span>}
              hint={getPublishedLabel(item.publishedAt)}
              control={
                <>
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
                </>
              }
            />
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

      <p
        role="alert"
        className="border-t border-border px-5 py-3 text-sm text-destructive empty:hidden"
      >
        {refusal}
      </p>
      <p
        role="status"
        className="border-t border-border px-5 py-3 text-sm empty:hidden"
      >
        {notice}
      </p>
    </SettingsCard>
  );
};

export { PublishedPagesSection };
