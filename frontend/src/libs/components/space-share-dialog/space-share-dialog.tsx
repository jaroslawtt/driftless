"use client";
import {
  DocumentRole,
  type DocumentRoleValue,
  type SpaceMemberResponseDto,
  type SpaceShareLinkResponseDto,
  type SpaceSharingResponseDto,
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
} from "../ui/ui";
import { getSpaceInvitePath } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  spaceMemberDeleteAction,
  spaceMemberUpdateAction,
  spaceShareLinkDeleteAction,
  spaceShareLinkRegenerateAction,
  spaceShareLinkUpdateAction,
  spaceSharingGetAction,
  type SpacesActionResult,
} from "~/packages/spaces/spaces";

// How long a notice ("Copied", "Removed …") stays in the notice line.
const NOTICE_MS = 2000;
const SAVING_NOTICE = "Saving…";

// aria-disabled rather than disabled: a disabled control drops keyboard
// focus, and focus would fall out of the dialog.
const INERT_CLASS = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
const SMALL_BUTTON_CLASS = `h-[30px] px-2.5 text-[12.5px] text-foreground-700 ${INERT_CLASS}`;
const ROLE_TRIGGER_CLASS = `h-[30px] w-[108px] text-[12.5px] ${INERT_CLASS}`;

const ROLE_OPTIONS = [
  { value: DocumentRole.VIEWER, label: "Can view" },
  { value: DocumentRole.EDITOR, label: "Can edit" },
] as const;

type Sharing =
  | { status: "error"; message: string }
  | { status: "loading" }
  | { status: "ready"; sharing: SpaceSharingResponseDto };

// A line for a live region; the id changes with every message, so the same
// text twice is a new node and is read out again.
type Message = { id: number; text: string };

type Operation<T> = {
  request: () => Promise<SpacesActionResult<T>>;
  onSuccess: (data: T) => void;
  notice?: string;
};

type Run = <T>(operation: Operation<T>) => void;

type UpdateSharing = (
  update: (sharing: SpaceSharingResponseDto) => SpaceSharingResponseDto,
) => void;

const isRole = (value: string): value is DocumentRoleValue => {
  return ROLE_OPTIONS.some((option) => option.value === value);
};

type RoleSelectProperties = {
  value: DocumentRoleValue;
  label: string;
  isInert: boolean;
  onChange: (role: DocumentRoleValue) => void;
};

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
        if (!isInert && isRole(next) && next !== value) {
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
        {ROLE_OPTIONS.map((option) => (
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
  spaceId: string;
  spaceName: string;
  sharing: SpaceSharingResponseDto;
  updateSharing: UpdateSharing;
  isSaving: boolean;
  run: Run;
  announce: (text: string) => void;
  focusOnMountRef: RefObject<boolean>;
};

// The loaded dialog: the link and the members, and every change to them.
// One change at a time: while one is in flight every control that changes
// the sharing is inert (aria-disabled, its handler does nothing) and the
// notice line says "Saving…". The dialog shows only what the backend
// answered, so nothing has to be put back after a refusal.
const SharingPanel: FC<PanelProperties> = ({
  spaceId,
  spaceName,
  sharing,
  updateSharing,
  isSaving,
  run,
  announce,
  focusOnMountRef,
}) => {
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isTurnOffOpen, setIsTurnOffOpen] = useState(false);
  const [toRemove, setToRemove] = useState<null | SpaceMemberResponseDto>(null);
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
    link === null
      ? ""
      : `${window.location.origin}${getSpaceInvitePath(link.token)}`;

  useEffect(() => {
    if (focusOnMountRef.current) {
      focusOnMountRef.current = false;
      linkSwitch.current?.focus();
    }
  }, [focusOnMountRef]);

  const setLink = (next: null | SpaceShareLinkResponseDto): void => {
    updateSharing((current) => ({ ...current, link: next }));
  };

  const onLinkToggle = (isOn: boolean): void => {
    if (isSaving) {
      return;
    }

    if (!isOn) {
      setIsTurnOffOpen(true);

      return;
    }

    // A new link lets people read; the owner raises it to Can edit.
    run({
      request: () => {
        return spaceShareLinkUpdateAction(spaceId, {
          role: DocumentRole.VIEWER,
        });
      },
      onSuccess: setLink,
    });
  };

  const onLinkRoleChange = (role: DocumentRoleValue): void => {
    run({
      request: () => {
        return spaceShareLinkUpdateAction(spaceId, { role });
      },
      onSuccess: setLink,
    });
  };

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
    member: SpaceMemberResponseDto,
    role: DocumentRoleValue,
  ): void => {
    run({
      request: () => {
        return spaceMemberUpdateAction(spaceId, member.userId, { role });
      },
      onSuccess: (next) => {
        updateSharing((current) => ({
          ...current,
          members: current.members.map((item) =>
            item.userId === next.userId ? next : item,
          ),
        }));
      },
    });
  };

  const onMemberRemove = (member: SpaceMemberResponseDto): void => {
    run({
      request: () => {
        return spaceMemberDeleteAction(spaceId, member.userId);
      },
      onSuccess: () => {
        const active = window.document.activeElement;

        // The row and its Remove button go; focus that was on it (or fell
        // to the page) moves to the list's heading.
        if (
          active === null ||
          active === window.document.body ||
          active.getAttribute("data-remove-for") === member.userId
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
                ? "Off. Only you and the people below can open the space."
                : "Can join after signing in."}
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
                  onClick={() => {
                    run({
                      request: () => {
                        return spaceShareLinkDeleteAction(spaceId);
                      },
                      onSuccess: () => {
                        setLink(null);
                      },
                      notice: "Link turned off",
                    });
                  }}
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
                Space link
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
              <Button
                type="button"
                variant="ghost"
                aria-disabled={isSaving}
                className={SMALL_BUTTON_CLASS}
                onClick={() => {
                  if (!isSaving) {
                    setIsResetOpen(true);
                  }
                }}
              >
                Reset link
              </Button>
              <AlertDialog open={isResetOpen} onOpenChange={setIsResetOpen}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reset the space link?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Anyone with the old link won&rsquo;t be able to join.
                      People who already joined keep access.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={() => {
                        run({
                          request: () => {
                            return spaceShareLinkRegenerateAction(spaceId);
                          },
                          onSuccess: setLink,
                          notice: "Link reset. The old link no longer works.",
                        });
                      }}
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
          People in this space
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
                className="flex min-w-0 items-center justify-between gap-2"
              >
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
                  <Button
                    type="button"
                    variant="ghost"
                    data-remove-for={member.userId}
                    aria-label={`Remove ${member.email}`}
                    aria-disabled={isSaving}
                    className={SMALL_BUTTON_CLASS}
                    onClick={() => {
                      if (!isSaving) {
                        setToRemove(member);
                      }
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <AlertDialog
          open={toRemove !== null}
          onOpenChange={(next) => {
            if (!next) {
              setToRemove(null);
            }
          }}
        >
          <AlertDialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              membersHeading.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {`Remove ${toRemove?.email ?? ""}?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {`They lose access to every document in “${spaceName}”, except those shared with them separately.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  if (toRemove !== null) {
                    onMemberRemove(toRemove);
                  }
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
};

type Properties = {
  space: { id: string; name: string };
  // Called when the dialog closes; it is mounted only while it is open, so
  // every opening loads the sharing again.
  onClose: () => void;
  // Gives focus back to whatever opened the dialog.
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * "Share space" (ADR-0020, decision 4; ticket spaces/05), for the space's
 * owner: the space link (on or off, its role, the absolute URL with "Copy
 * link", "Reset link") and the members with a role and "Remove", on the model
 * of the editor's Share dialog. The parent mounts it to open it, so it reads
 * `GET /spaces/:id/sharing` on every opening. One change at a time; it does
 * not close while one is in flight; the screen shows only the backend's
 * answer.
 */
const SpaceShareDialog: FC<Properties> = ({
  space,
  onClose,
  onCloseAutoFocus,
}) => {
  const [sharing, setSharing] = useState<Sharing>({ status: "loading" });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [notice, setNotice] = useState<Message | null>(null);
  const messageCount = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const isInFlight = useRef(false);
  const isMounted = useRef(true);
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
        ? { status: "ready", sharing: update(current.sharing) }
        : current,
    );
  };

  const load = (): void => {
    const start = async (): Promise<void> => {
      focusOnMountRef.current = true;
      setSharing({ status: "loading" });

      try {
        const result = await spaceSharingGetAction(space.id);

        if (isMounted.current) {
          setSharing(
            result.status === "success"
              ? { status: "ready", sharing: result.data }
              : { status: "error", message: result.message },
          );
        }
      } catch {
        if (isMounted.current) {
          setSharing({ status: "error", message: GENERIC_ERROR_MESSAGE });
        }
      }
    };

    void start();
  };

  useEffect(() => {
    isMounted.current = true;
    load();

    return () => {
      isMounted.current = false;
      clearTimeout(noticeTimer.current);
    };
    // Loads once per opening: the dialog is mounted to open it.
  }, []);

  const run: Run = ({ request, onSuccess, notice: doneNotice = "" }) => {
    if (isInFlight.current) {
      return;
    }

    isInFlight.current = true;
    setIsSaving(true);
    showNotice(SAVING_NOTICE, true);

    const settle = async (): Promise<void> => {
      // Yield first, so a request that throws at once cannot settle before
      // the dialog went inert.
      await Promise.resolve();

      try {
        const result = await request();

        if (!isMounted.current) {
          return;
        }

        if (result.status === "error") {
          setError(toMessage(result.message));
          showNotice("");

          return;
        }

        setError(null);
        onSuccess(result.data);
        showNotice(doneNotice);
      } catch {
        if (isMounted.current) {
          setError(toMessage(GENERIC_ERROR_MESSAGE));
          showNotice("");
        }
      } finally {
        isInFlight.current = false;

        if (isMounted.current) {
          setIsSaving(false);
        }
      }
    };

    void settle();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !isInFlight.current) {
          onClose();
        }
      }}
    >
      <DialogContent
        ref={content}
        className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-w-[440px]"
        onOpenAutoFocus={(event) => {
          // Nothing to focus until the sharing state is in: the dialog
          // itself takes focus, and the switch once the panel is up.
          event.preventDefault();
          content.current?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle className="text-[15px]">
            {`Share “${space.name}”`}
          </DialogTitle>
          <DialogDescription className="text-[12.5px]">
            Share a link to this space and choose what people can do in all its
            documents.
          </DialogDescription>
        </DialogHeader>
        <div
          role="alert"
          className="text-[12.5px] wrap-break-word text-destructive empty:hidden"
        >
          {error !== null && <span key={error.id}>{error.text}</span>}
        </div>
        {sharing.status === "ready" && (
          <SharingPanel
            spaceId={space.id}
            spaceName={space.name}
            sharing={sharing.sharing}
            updateSharing={updateSharing}
            isSaving={isSaving}
            run={run}
            announce={(text) => {
              // "Saving…" stays until the change in flight is back.
              if (!isInFlight.current) {
                showNotice(text);
              }
            }}
            focusOnMountRef={focusOnMountRef}
          />
        )}
        {sharing.status === "loading" && (
          <p
            role="status"
            className="flex items-center gap-2 text-[13px] text-muted-foreground"
          >
            <Spinner className="size-3.5" />
            Loading sharing settings…
          </p>
        )}
        {sharing.status === "error" && (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-[13px] text-destructive">
              {`Couldn't load sharing settings. ${sharing.message}`}
            </p>
            <Button
              type="button"
              variant="outline"
              className={SMALL_BUTTON_CLASS}
              onClick={load}
            >
              Try again
            </Button>
          </div>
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

export { SpaceShareDialog };
