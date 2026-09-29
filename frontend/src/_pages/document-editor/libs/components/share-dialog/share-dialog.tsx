"use client";
import {
  DocumentAccess,
  DocumentRole,
  type DocumentRoleValue,
  type ShareLinkResponseDto,
} from "@shared/index";
import { type FC, type ReactNode, useId, useRef, useState } from "react";
import { SHARE_ROLE_OPTIONS } from "../../constants/constants";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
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
  Spinner,
  Switch,
} from "~/libs/components/ui/ui";
import { getSharePath } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";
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

// How long "Copied" stays after the link was copied.
const COPIED_NOTICE_MS = 2000;

const TOP_BAR_BUTTON_CLASS = "h-[30px] px-3 text-[12.5px] text-foreground-700";
const SMALL_BUTTON_CLASS = "h-[30px] px-2.5 text-[12.5px] text-foreground-700";
const ROLE_TRIGGER_CLASS = "h-[30px] w-[108px] text-[12.5px]";

type Sharing =
  | { status: "error"; message: string }
  | { status: "loading" }
  | { status: "ready"; sharing: DocumentSharing };

const isDocumentRole = (value: string): value is DocumentRoleValue => {
  return SHARE_ROLE_OPTIONS.some((option) => option.value === value);
};

type RoleSelectProperties = {
  value: DocumentRoleValue;
  label: string;
  onChange: (role: DocumentRoleValue) => void;
};

// "Can view" / "Can edit": the link's role or a member's, named for a
// screen reader by `label` (the visible text around it says what it is).
const RoleSelect: FC<RoleSelectProperties> = ({ value, label, onChange }) => {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (isDocumentRole(next) && next !== value) {
          onChange(next);
        }
      }}
    >
      <SelectTrigger aria-label={label} className={ROLE_TRIGGER_CLASS}>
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

// The part of an action's answer that can go wrong, for the one place that
// runs them all.
type Operation<T> = {
  request: () => Promise<ActionResult<T>>;
  onSuccess: (data: T) => void;
  // Puts back what the dialog showed before the change, when it showed the
  // change before the answer came (a role picked from a list).
  onError?: () => void;
};

type PanelProperties = {
  documentId: string;
  sharing: DocumentSharing;
  setSharing: (update: (sharing: DocumentSharing) => DocumentSharing) => void;
};

// The loaded dialog: the link and the members, and every change to them.
//
// Changes are sent one after another, in the order they were made, so two
// quick changes of the same role cannot arrive out of order. A role picked
// from a list shows at once and goes back if the backend refuses it;
// anything else — the link turned on or off, reset, a member removed —
// shows once the backend has done it. A refusal is shown as text in the
// dialog (an alert), and the next change that goes through clears it.
// Controls are never disabled while a change is in flight: a disabled
// control drops keyboard focus.
const SharingPanel: FC<PanelProperties> = ({
  documentId,
  sharing,
  setSharing,
}) => {
  const [error, setError] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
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

  const run = <T,>({ request, onSuccess, onError }: Operation<T>): void => {
    setPendingCount((count) => count + 1);
    queue.current = queue.current
      .then(async () => {
        const result = await request();

        if (result.status === "error") {
          setError(result.message);
          onError?.();

          return;
        }

        setError(null);
        onSuccess(result.data);
      })
      .catch(() => {
        setError(GENERIC_ERROR_MESSAGE);
        onError?.();
      })
      .finally(() => {
        setPendingCount((count) => count - 1);
      });
  };

  const announce = (text: string): void => {
    clearTimeout(noticeTimer.current);
    setNotice(text);
    noticeTimer.current = setTimeout(() => {
      setNotice("");
    }, COPIED_NOTICE_MS);
  };

  const setLink = (next: null | ShareLinkResponseDto): void => {
    setSharing((current) => ({ ...current, link: next }));
  };

  const setMember = (next: DocumentSharingMember): void => {
    setSharing((current) => ({
      ...current,
      members: current.members.map((member) =>
        member.userId === next.userId ? next : member,
      ),
    }));
  };

  const onLinkToggle = (isOn: boolean): void => {
    if (isOn) {
      // A new link lets people read; the owner raises it to Can edit.
      run({
        request: () => {
          return shareLinkUpdateAction(documentId, {
            role: DocumentRole.VIEWER,
          });
        },
        onSuccess: setLink,
      });

      return;
    }

    run({
      request: () => {
        return shareLinkDeleteAction(documentId);
      },
      onSuccess: () => {
        setLink(null);
      },
    });
  };

  const onLinkRoleChange = (role: DocumentRoleValue): void => {
    if (link === null) {
      return;
    }

    setLink({ ...link, role });
    run({
      request: () => shareLinkUpdateAction(documentId, { role }),
      onSuccess: setLink,
      onError: () => {
        setLink(link);
      },
    });
  };

  const onLinkReset = (): void => {
    run({
      request: () => shareLinkRegenerateAction(documentId),
      onSuccess: (next) => {
        setLink(next);
        announce("Link reset. The old link no longer works.");
      },
    });
  };

  const onCopy = async (): Promise<void> => {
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
    setMember({ ...member, role });
    run({
      request: () =>
        documentMemberUpdateAction(documentId, member.userId, { role }),
      onSuccess: setMember,
      onError: () => {
        setMember(member);
      },
    });
  };

  const onMemberRemove = (member: DocumentSharingMember): void => {
    run({
      request: () => documentMemberDeleteAction(documentId, member.userId),
      onSuccess: () => {
        // The Remove button that has focus goes with the member; focus
        // moves to the list's heading instead of falling out of the dialog.
        membersHeading.current?.focus();
        setSharing((current) => ({
          ...current,
          members: current.members.filter(
            ({ userId }) => userId !== member.userId,
          ),
        }));
      },
    });
  };

  return (
    <div
      className="flex flex-col gap-5 text-[13px]"
      aria-busy={pendingCount > 0}
    >
      <p role="alert" className="text-[12.5px] text-destructive empty:hidden">
        {error ?? ""}
      </p>

      <section className="flex flex-col gap-3" aria-label="Link">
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
                ? "Off. Only you and the people below can open it."
                : "Can join after signing in."}
            </p>
          </div>
          <Switch
            id={ids.linkSwitch}
            checked={link !== null}
            aria-describedby={ids.linkDescription}
            onCheckedChange={onLinkToggle}
          />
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
                onChange={onLinkRoleChange}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.linkField} className="text-[12.5px]">
                Share link
              </Label>
              <div className="flex items-center gap-2">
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
                  className={SMALL_BUTTON_CLASS}
                  onClick={() => {
                    void onCopy();
                  }}
                >
                  Copy link
                </Button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p
                aria-live="polite"
                className="min-h-[1lh] text-[12.5px] text-foreground-600"
              >
                {notice}
              </p>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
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
                    <AlertDialogAction onClick={onLinkReset}>
                      Reset link
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>
        )}
      </section>

      <section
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
              <li
                key={member.userId}
                className="flex items-center justify-between gap-2"
              >
                <span className="min-w-0 truncate" title={member.email}>
                  {member.email}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <RoleSelect
                    value={member.role}
                    label={`Role of ${member.email}`}
                    onChange={(role) => {
                      onMemberRoleChange(member, role);
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove ${member.email}`}
                    className={SMALL_BUTTON_CLASS}
                    onClick={() => {
                      onMemberRemove(member);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

type DialogBodyProperties = {
  sharing: Sharing;
  onRetry: () => void;
  children: (sharing: DocumentSharing) => ReactNode;
};

const DialogBody: FC<DialogBodyProperties> = ({
  sharing,
  onRetry,
  children,
}) => {
  if (sharing.status === "loading") {
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-[13px] text-muted-foreground"
      >
        <Spinner className="size-3.5" />
        Loading sharing settings…
      </p>
    );
  }

  if (sharing.status === "error") {
    return (
      <div className="flex flex-col items-start gap-3">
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
    );
  }

  return children(sharing.sharing);
};

type ShareDialogRootProperties = {
  documentId: string;
};

const ShareDialogRoot: FC<ShareDialogRootProperties> = ({ documentId }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [sharing, setSharing] = useState<Sharing>({ status: "loading" });
  // Each opening loads the sharing state again (members may have joined
  // since); an answer to an earlier opening is dropped.
  const loadCount = useRef(0);

  const load = (): void => {
    loadCount.current += 1;

    const current = loadCount.current;

    setSharing({ status: "loading" });
    documentSharingGetAction(documentId)
      .then((result) => {
        if (current !== loadCount.current) {
          return;
        }

        setSharing(
          result.status === "success"
            ? { status: "ready", sharing: result.data }
            : { status: "error", message: result.message },
        );
      })
      .catch(() => {
        if (current === loadCount.current) {
          setSharing({ status: "error", message: GENERIC_ERROR_MESSAGE });
        }
      });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);

        if (next) {
          load();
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
      <DialogContent className="gap-5 sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-[15px]">Share document</DialogTitle>
          <DialogDescription className="text-[12.5px]">
            Share a link to this document and choose what people can do.
          </DialogDescription>
        </DialogHeader>
        <DialogBody sharing={sharing} onRetry={load}>
          {(loaded) => (
            <SharingPanel
              documentId={documentId}
              sharing={loaded}
              setSharing={(update) => {
                setSharing((current) =>
                  current.status === "ready"
                    ? { status: "ready", sharing: update(current.sharing) }
                    : current,
                );
              }}
            />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
};

// Share in the editor's top bar and the dialog it opens (ADR-0008), for the
// document's owner only: a member sees neither. A new document gets it once
// its first edit has created it — before that there is nothing to share.
//
// The dialog loads the link and the members each time it opens, and every
// change goes to the backend through the sharing server actions. The link
// shown is absolute, this page's origin and /share/<token>, since it is
// meant to be sent to someone. Radix Dialog keeps focus inside while it is
// open and returns it to Share when it closes; Reset asks first in an
// AlertDialog, whose focus returns to Reset.
const ShareDialog: FC = () => {
  const { access, document } = useDocumentSave();

  if (access !== DocumentAccess.OWNER || document === null) {
    return null;
  }

  return <ShareDialogRoot documentId={document.id} />;
};

export { ShareDialog };
