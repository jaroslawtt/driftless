"use client";
import {
  DocumentAccess,
  type DocumentPublicationDto,
  DocumentRole,
  type DocumentRoleValue,
  type ShareLinkResponseDto,
} from "@shared/index";
import {
  type FC,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  SHARE_DIALOG_TEXT,
  SHARE_ROLE_OPTIONS,
} from "../../constants/constants";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { PublishToWebSection } from "./publish-to-web-section";
import {
  DEFAULT_SHARE_DIALOG_SHAPE,
  getShareDialogShape,
  ShareDialogSkeleton,
  type ShareDialogShape,
} from "./share-dialog-skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "~/libs/components/ui/ui";
import { getSharePath } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";
import { documentPublicationGetAction } from "~/packages/document-publications/document-publications";
import {
  documentMemberDeleteAction,
  documentMemberUpdateAction,
  documentSharingGetAction,
  type DocumentSharing,
  type DocumentSharingMember,
  shareLinkDeleteAction,
  shareLinkRegenerateAction,
  shareLinkUpdateAction,
} from "~/packages/documents/documents";

// How long a notice ("Copied", "Removed …") stays in the notice line.
const NOTICE_MS = 2000;

const SAVING_NOTICE = "Saving…";

const TOP_BAR_BUTTON_CLASS = "h-[30px] px-3 text-[12.5px] text-foreground-700";
// aria-disabled rather than disabled: a disabled control drops keyboard
// focus, and focus would fall out of the dialog.
const INERT_CLASS = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
const SMALL_BUTTON_CLASS = `h-[30px] px-2.5 text-[12.5px] text-foreground-700 ${INERT_CLASS}`;
const ROLE_TRIGGER_CLASS = `h-[30px] w-[108px] text-[12.5px] ${INERT_CLASS}`;

// While loading, and after a failed load, `shape` is what the skeleton draws
// (the last load's, or the common case before any).
type Sharing =
  | { status: "error"; message: string; shape: ShareDialogShape }
  | { status: "loading"; shape: ShareDialogShape }
  | {
      status: "ready";
      sharing: DocumentSharing;
      // `undefined`: web publishing is off (the backend answered 404), so
      // the section is not drawn; `null`: not published.
      publication: DocumentPublicationDto | null | undefined;
      // The read failed for another reason than 404 (a 500, no network): the
      // section says so instead of a switch that could lie.
      isPublicationUnreadable: boolean;
    };

// A line for a live region. The id changes with every message and the
// region renders the text in an element keyed by it, so the same text
// twice ("Copied", then "Copied" again) is a new node and is read out again.
type Message = {
  id: number;
  text: string;
};

// One change to the link or the members: the request, and what the dialog
// shows once the backend has made it.
type Operation<T> = {
  request: () => Promise<ActionResult<T>>;
  onSuccess: (data: T) => void;
  // Read out once the change is made: "Removed ada@example.com".
  notice?: string;
};

type Run = <T>(operation: Operation<T>) => void;

type UpdateSharing = (
  update: (sharing: DocumentSharing) => DocumentSharing,
) => void;

// What the skeleton draws on the next load: the shape of the sharing state
// on screen, or the one the skeleton already draws.
const getShape = (sharing: Sharing): ShareDialogShape => {
  return sharing.status === "ready"
    ? getShareDialogShape(
        sharing.sharing,
        sharing.publication,
        sharing.isPublicationUnreadable,
      )
    : sharing.shape;
};

const isDocumentRole = (value: string): value is DocumentRoleValue => {
  return SHARE_ROLE_OPTIONS.some((option) => option.value === value);
};

type RoleSelectProperties = {
  value: DocumentRoleValue;
  label: string;
  isInert: boolean;
  onChange: (role: DocumentRoleValue) => void;
};

// "Can view" / "Can edit": the link's role or a member's, named for a
// screen reader by `label`. While a change is in flight it does not open.
const RoleSelect: FC<RoleSelectProperties> = ({
  value,
  label,
  isInert,
  onChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Select
      value={value}
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next && !isInert);
      }}
      onValueChange={(next) => {
        if (!isInert && isDocumentRole(next) && next !== value) {
          onChange(next);
        }
      }}
    >
      <SelectTrigger
        aria-label={label}
        aria-disabled={isInert}
        className={ROLE_TRIGGER_CLASS}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SHARE_ROLE_OPTIONS.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="text-[12.5px]"
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

type PanelProperties = {
  documentId: string;
  sharing: DocumentSharing;
  publication: DocumentPublicationDto | null | undefined;
  isPublicationUnreadable: boolean;
  onRetryPublication: () => void;
  updateSharing: UpdateSharing;
  updatePublication: (next: DocumentPublicationDto | null) => void;
  // A change is in flight: nothing else that changes the sharing starts.
  isSaving: boolean;
  run: Run;
  announce: (text: string) => void;
  // Set by every load: the switch takes focus once the loaded panel is up.
  focusOnMountRef: RefObject<boolean>;
};

// The loaded dialog: the link and the members, and every change to them.
//
// One change at a time: while one is in flight, every control that changes
// the sharing is inert (aria-disabled; its handler does nothing), and the
// notice line says "Saving…". The dialog shows only what the backend
// answered — nothing changes before the answer, so nothing has to be put
// back after a refusal.
const SharingPanel: FC<PanelProperties> = ({
  documentId,
  sharing,
  publication,
  isPublicationUnreadable,
  onRetryPublication,
  updateSharing,
  updatePublication,
  isSaving,
  run,
  announce,
  focusOnMountRef,
}) => {
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isTurnOffOpen, setIsTurnOffOpen] = useState(false);
  const linkSwitch = useRef<HTMLButtonElement>(null);
  const membersHeading = useRef<HTMLHeadingElement>(null);
  const ids = {
    linkSwitch: useId(),
    linkDescription: useId(),
    linkField: useId(),
    membersHeading: useId(),
  };
  const { link, members } = sharing;
  const shareUrl =
    link === null ? "" : `${window.location.origin}${getSharePath(link.token)}`;

  // Once the loaded panel is up — on opening, and after Try again — focus
  // goes to its first control.
  useEffect(() => {
    if (focusOnMountRef.current) {
      focusOnMountRef.current = false;
      linkSwitch.current?.focus();
    }
  }, [focusOnMountRef]);

  const setLink = (next: null | ShareLinkResponseDto): void => {
    updateSharing((current) => ({ ...current, link: next }));
  };

  const setMember = (next: DocumentSharingMember): void => {
    updateSharing((current) => ({
      ...current,
      members: current.members.map((member) =>
        member.userId === next.userId ? next : member,
      ),
    }));
  };

  const onLinkToggle = (isOn: boolean): void => {
    if (isSaving) {
      return;
    }

    if (!isOn) {
      // Turning the link off asks first: the link stops working.
      setIsTurnOffOpen(true);

      return;
    }

    // A new link lets people read; the owner raises it to Can edit.
    run({
      request: () => {
        return shareLinkUpdateAction(documentId, {
          role: DocumentRole.VIEWER,
        });
      },
      onSuccess: setLink,
    });
  };

  const onLinkTurnOff = (): void => {
    run({
      request: () => {
        return shareLinkDeleteAction(documentId);
      },
      onSuccess: () => {
        setLink(null);
      },
      notice: "Link turned off",
    });
  };

  const onLinkRoleChange = (role: DocumentRoleValue): void => {
    run({
      request: () => {
        return shareLinkUpdateAction(documentId, { role });
      },
      onSuccess: setLink,
    });
  };

  const onLinkReset = (): void => {
    run({
      request: () => {
        return shareLinkRegenerateAction(documentId);
      },
      onSuccess: setLink,
      notice: "Link reset. The old link no longer works.",
    });
  };

  // Inert while a change is in flight too: during Reset or turning the link
  // off, the link on screen is about to stop working.
  const onCopy = async (): Promise<void> => {
    if (isSaving) {
      return;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      announce("Copied");
    } catch {
      announce("Couldn't copy. Select the link and copy it.");
    }
  };

  const onMemberRoleChange = (
    member: DocumentSharingMember,
    role: DocumentRoleValue,
  ): void => {
    run({
      request: () => {
        return documentMemberUpdateAction(documentId, member.userId, {
          role,
        });
      },
      onSuccess: setMember,
    });
  };

  const onMemberRemove = (
    member: DocumentSharingMember,
    button: HTMLElement,
  ): void => {
    if (isSaving) {
      return;
    }

    run({
      request: () => {
        return documentMemberDeleteAction(documentId, member.userId);
      },
      onSuccess: () => {
        const active = window.document.activeElement;

        // The member's row goes, and with it the Remove button. If focus
        // was on it (or already fell to the page), it moves to the list's
        // heading instead of falling out of the dialog; focus the user
        // moved elsewhere in the meantime stays where it is.
        if (
          active === null ||
          active === button ||
          active === window.document.body
        ) {
          membersHeading.current?.focus();
        }

        updateSharing((current) => ({
          ...current,
          members: current.members.filter(
            ({ userId }) => userId !== member.userId,
          ),
        }));
      },
      notice: `Removed ${member.email}`,
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-5 text-[13px]">
      <section
        data-share-section="link"
        className="flex flex-col gap-3"
        aria-label="Link"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids.linkSwitch} className="text-[13px]">
              Anyone with the link
            </Label>
            <p
              id={ids.linkDescription}
              className="text-[12.5px] text-muted-foreground"
            >
              {link === null
                ? SHARE_DIALOG_TEXT.linkOff
                : SHARE_DIALOG_TEXT.linkOn}
            </p>
          </div>
          <Switch
            ref={linkSwitch}
            id={ids.linkSwitch}
            checked={link !== null}
            aria-describedby={ids.linkDescription}
            aria-disabled={isSaving}
            className={INERT_CLASS}
            onCheckedChange={onLinkToggle}
          />
          <AlertDialog open={isTurnOffOpen} onOpenChange={setIsTurnOffOpen}>
            <AlertDialogContent
              onCloseAutoFocus={(event) => {
                // There is no trigger to return to: focus goes back to the
                // switch, turned off or not.
                event.preventDefault();
                linkSwitch.current?.focus();
              }}
            >
              <AlertDialogHeader>
                <AlertDialogTitle>Turn off the link?</AlertDialogTitle>
                <AlertDialogDescription>
                  People who haven&rsquo;t opened it yet won&rsquo;t be able to
                  join. Turning it on again creates a new link. People who
                  already joined keep access.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={onLinkTurnOff}
                >
                  Turn off
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        {link !== null && (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] text-foreground-600">
                People with the link
              </span>
              <RoleSelect
                value={link.role}
                label="People with the link"
                isInert={isSaving}
                onChange={onLinkRoleChange}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.linkField} className="text-[12.5px]">
                Share link
              </Label>
              <div className="flex min-w-0 items-center gap-2">
                <Input
                  id={ids.linkField}
                  readOnly
                  value={shareUrl}
                  spellCheck={false}
                  className="h-[30px] font-mono text-[12px]"
                  onFocus={(event) => {
                    event.currentTarget.select();
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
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
            <div className="flex justify-end">
              <AlertDialog
                open={isResetOpen}
                onOpenChange={(next) => {
                  setIsResetOpen(next && !isSaving);
                }}
              >
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-disabled={isSaving}
                    className={SMALL_BUTTON_CLASS}
                  >
                    Reset link
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reset the share link?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Anyone with the old link won&rsquo;t be able to join.
                      People who already joined keep access.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={onLinkReset}
                    >
                      Reset link
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>
        )}
      </section>

      {isPublicationUnreadable && (
        <section
          data-share-section="publication"
          className="flex flex-col items-start gap-2 border-t pt-4"
          aria-label="Publish to web"
        >
          <p role="alert" className="text-[13px] text-destructive">
            Couldn&apos;t check whether this page is published.
          </p>
          <Button
            type="button"
            variant="outline"
            aria-disabled={isSaving}
            className={SMALL_BUTTON_CLASS}
            onClick={() => {
              if (!isSaving) {
                onRetryPublication();
              }
            }}
          >
            Try again
          </Button>
        </section>
      )}

      {publication !== undefined && (
        <PublishToWebSection
          documentId={documentId}
          publication={publication}
          isSaving={isSaving}
          run={run}
          announce={announce}
          onChange={updatePublication}
        />
      )}

      <section
        data-share-section="members"
        className="flex flex-col gap-2 border-t pt-4"
        aria-labelledby={ids.membersHeading}
      >
        <h3
          id={ids.membersHeading}
          ref={membersHeading}
          tabIndex={-1}
          className="rounded-sm text-[12.5px] font-medium text-foreground-700 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          People with access
        </h3>
        {members.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground">
            Only you have access
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {members.map((member) => (
              <li key={member.userId} className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="min-w-0 truncate" title={member.email}>
                    {member.email}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <RoleSelect
                      value={member.role}
                      label={`Role of ${member.email}`}
                      isInert={isSaving}
                      onChange={(role) => {
                        onMemberRoleChange(member, role);
                      }}
                    />
                    {member.directRole !== null && (
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`Remove ${member.email}`}
                        aria-disabled={isSaving}
                        className={SMALL_BUTTON_CLASS}
                        onClick={(event) => {
                          onMemberRemove(member, event.currentTarget);
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
                {member.space !== null && (
                  <p className="text-[12px] wrap-break-word text-muted-foreground">
                    <span className="font-medium text-foreground-600">
                      Via {member.space.name}
                    </span>
                    {member.directRole === null
                      ? SHARE_DIALOG_TEXT.spaceOnly
                      : SHARE_DIALOG_TEXT.spaceAndDirect}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

type LoadStateProperties = {
  sharing: Exclude<Sharing, { status: "ready" }>;
  onRetry: () => void;
};

// The dialog before the sharing state is in. Loading: the skeleton of the
// loaded dialog, and a status line for a screen reader. Failed: the error
// and Try again over the same skeleton, unseen, so the dialog keeps its size.
const LoadState: FC<LoadStateProperties> = ({ sharing, onRetry }) => {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
      <ShareDialogSkeleton
        shape={sharing.shape}
        isHidden={sharing.status === "error"}
      />
      {sharing.status === "loading" ? (
        <p role="status" className="sr-only">
          Loading sharing settings…
        </p>
      ) : (
        <div className="col-start-1 row-start-1 flex flex-col items-start gap-3">
          <p role="alert" className="text-[13px] text-destructive">
            {`Couldn't load sharing settings. ${sharing.message}`}
          </p>
          <Button
            type="button"
            variant="outline"
            className={SMALL_BUTTON_CLASS}
            onClick={onRetry}
          >
            Try again
          </Button>
        </div>
      )}
    </div>
  );
};

type ShareDialogRootProperties = {
  documentId: string;
};

// The dialog's state lives here, outside the content Radix unmounts on
// close: a change still in flight when the dialog closes keeps its
// "Saving…", its answer lands in the sharing state, and a refusal that came
// back while the dialog was closed shows on the next opening.
const ShareDialogRoot: FC<ShareDialogRootProperties> = ({ documentId }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [sharing, setSharing] = useState<Sharing>({
    status: "loading",
    shape: DEFAULT_SHARE_DIALOG_SHAPE,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [notice, setNotice] = useState<Message | null>(null);
  const messageCount = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // The change in flight, if any: a load waits for it.
  const inFlight = useRef<null | Promise<void>>(null);
  // Each load counts up; an answer to an earlier load is dropped (the dialog
  // was closed and opened again while it was on its way).
  const loadCount = useRef(0);
  const focusOnMountRef = useRef(false);
  const content = useRef<HTMLDivElement>(null);

  const toMessage = (text: string): Message => {
    messageCount.current += 1;

    return { id: messageCount.current, text };
  };

  const showNotice = (text: string, isLasting = false): void => {
    clearTimeout(noticeTimer.current);
    setNotice(text === "" ? null : toMessage(text));

    if (!isLasting && text !== "") {
      noticeTimer.current = setTimeout(() => {
        setNotice(null);
      }, NOTICE_MS);
    }
  };

  const updateSharing: UpdateSharing = (update) => {
    setSharing((current) =>
      current.status === "ready"
        ? { ...current, sharing: update(current.sharing) }
        : current,
    );
  };

  const updatePublication = (next: DocumentPublicationDto | null): void => {
    setSharing((current) =>
      current.status === "ready" ? { ...current, publication: next } : current,
    );
  };

  // Reads only the publication again, through the one change at a time. A
  // 404 is "publishing is off": the section goes away.
  const retryPublication = (): void => {
    run({
      request: async () => {
        const result = await documentPublicationGetAction(documentId);

        if (result.status === "success") {
          return { status: "success", data: result.data.publication };
        }

        return result.reason === "not-found"
          ? { status: "success", data: undefined }
          : { status: "error", message: result.message };
      },
      onSuccess: (next) => {
        setSharing((current) =>
          current.status === "ready"
            ? { ...current, publication: next, isPublicationUnreadable: false }
            : current,
        );
      },
    });
  };

  const run: Run = ({ request, onSuccess, notice: doneNotice = "" }) => {
    if (inFlight.current !== null) {
      return;
    }

    setIsSaving(true);
    showNotice(SAVING_NOTICE, true);

    let task: null | Promise<void> = null;
    const settle = async (): Promise<void> => {
      // Yield first, so `inFlight` holds this change before it can settle:
      // a request that throws at once would otherwise run `finally` before
      // the assignment below and leave the dialog inert for good.
      await Promise.resolve();

      try {
        const result = await request();

        if (result.status === "error") {
          setError(toMessage(result.message));
          showNotice("");

          return;
        }

        setError(null);
        onSuccess(result.data);
        showNotice(doneNotice);
      } catch {
        setError(toMessage(GENERIC_ERROR_MESSAGE));
        showNotice("");
      } finally {
        if (inFlight.current === task) {
          inFlight.current = null;
        }

        setIsSaving(false);
      }
    };

    task = settle();
    inFlight.current = task;
  };

  const load = (): void => {
    loadCount.current += 1;

    const current = loadCount.current;
    const start = async (): Promise<void> => {
      if (current !== loadCount.current) {
        return;
      }

      focusOnMountRef.current = true;
      setSharing((previous) => ({
        status: "loading",
        shape: getShape(previous),
      }));

      try {
        const [result, published] = await Promise.all([
          documentSharingGetAction(documentId),
          documentPublicationGetAction(documentId),
        ]);

        if (current === loadCount.current) {
          // A 404 of the publication read is "publishing is off": no
          // section. Any other failure draws a line with "Try again" in its
          // place, since a switch that cannot say whether the page is
          // published would lie.
          setSharing((previous) =>
            result.status === "success"
              ? {
                  status: "ready",
                  sharing: result.data,
                  publication:
                    published.status === "success"
                      ? published.data.publication
                      : undefined,
                  isPublicationUnreadable:
                    published.status === "error" &&
                    published.reason !== "not-found",
                }
              : {
                  status: "error",
                  message: result.message,
                  shape: getShape(previous),
                },
          );
        }
      } catch {
        if (current === loadCount.current) {
          setSharing((previous) => ({
            status: "error",
            message: GENERIC_ERROR_MESSAGE,
            shape: getShape(previous),
          }));
        }
      }
    };

    // A change still in flight (the dialog was closed and opened again
    // before its answer): the dialog keeps showing it with "Saving…", and
    // loads once it is back, so the load sees the change.
    if (inFlight.current === null) {
      void start();
    } else {
      void inFlight.current.then(start);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);

        if (next) {
          load();
        } else if (inFlight.current === null) {
          // The user has seen the refusal; one that comes back after the
          // dialog closed waits for the next opening.
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={TOP_BAR_BUTTON_CLASS}
        >
          Share
        </Button>
      </DialogTrigger>
      <DialogContent
        ref={content}
        className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-w-[440px]"
        onOpenAutoFocus={(event) => {
          // Nothing to focus until the sharing state is in: the dialog
          // itself takes focus, and the switch once the panel is up.
          event.preventDefault();
          content.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-[15px]">Share document</DialogTitle>
          <DialogDescription className="text-[12.5px]">
            Share a link to this document and choose what people can do.
          </DialogDescription>
        </DialogHeader>
        <div
          role="alert"
          className="text-[12.5px] wrap-break-word text-destructive empty:hidden"
        >
          {error !== null && <span key={error.id}>{error.text}</span>}
        </div>
        {sharing.status === "ready" ? (
          <SharingPanel
            documentId={documentId}
            sharing={sharing.sharing}
            publication={sharing.publication}
            isPublicationUnreadable={sharing.isPublicationUnreadable}
            onRetryPublication={retryPublication}
            updateSharing={updateSharing}
            updatePublication={updatePublication}
            isSaving={isSaving}
            run={run}
            announce={(text) => {
              // "Saving…" stays until the change in flight is back.
              if (inFlight.current === null) {
                showNotice(text);
              }
            }}
            focusOnMountRef={focusOnMountRef}
          />
        ) : (
          <LoadState sharing={sharing} onRetry={load} />
        )}
        <p
          aria-live="polite"
          className="min-h-[1lh] text-[12.5px] wrap-break-word text-foreground-600"
        >
          {notice !== null && <span key={notice.id}>{notice.text}</span>}
        </p>
      </DialogContent>
    </Dialog>
  );
};

// Share in the editor's top bar and the dialog it opens (ADR-0008), for the
// document's owner only: a member sees neither. A new document gets it once
// its first edit has created it — before that there is nothing to share.
//
// The dialog loads the link and the members each time it opens, and every
// change goes to the backend through the sharing server actions, one at a
// time. The link shown is absolute, this page's origin and /share/<token>,
// since it is meant to be sent to someone. Radix Dialog keeps focus inside
// while it is open and returns it to Share when it closes; Reset and
// turning the link off ask first in an AlertDialog.
//
// The dialog's single grid column is as wide as the dialog
// (minmax(0, 1fr)): a grid item's minimum width is its content's, so a long
// member email would otherwise widen the column past the dialog and push
// the controls out on the right. The email truncates, with the whole
// address in its title. The role list and the AlertDialogs share the
// dialog's z-index and portal into body after it, so they sit above it.
const ShareDialog: FC = () => {
  const { access, document } = useDocumentSave();

  if (access !== DocumentAccess.OWNER || document === null) {
    return null;
  }

  return <ShareDialogRoot documentId={document.id} />;
};

export { ShareDialog };
