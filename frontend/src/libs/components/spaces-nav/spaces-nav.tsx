"use client";
import { type SpaceDto, type SpaceFolderDto } from "@shared/index";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FC,
  type FormEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { ExportDocumentsDialog } from "../export-documents-dialog/export-documents-dialog";
import { Icon } from "../icon/icon";
import { SpaceShareDialog } from "../space-share-dialog/space-share-dialog";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
} from "../ui/ui";
import { cn, getSpacePath } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  spaceCreateAction,
  spaceDeleteAction,
  spaceFolderCreateAction,
  spaceFolderDeleteAction,
  spaceFolderRenameAction,
  spaceRenameAction,
  type SpacesActionResult,
  type SpacesFailure,
} from "~/packages/spaces/spaces";

type CurrentPlace = { spaceId: string; folderId: string | null };

type Properties = {
  // The user's own spaces and those they were invited to, with their
  // folders, oldest first (GET /spaces); `access` tells them apart.
  spaces: readonly SpaceDto[];
  // The space or folder the screen shows (`?space=&folder=`), or `null`.
  current: CurrentPlace | null;
  // The owner may create, rename, share and delete (the Documents screen);
  // a member's space has no menu. The
  // editor's sidebar only links: a refresh there would draw the [id] page in
  // place of a draft that was just created.
  canManage: boolean;
};

type DialogState =
  | { kind: "create-space" }
  | { kind: "rename-space"; space: SpaceDto }
  | { kind: "create-folder"; space: SpaceDto }
  | { kind: "rename-folder"; space: SpaceDto; folder: SpaceFolderDto }
  | { kind: "share-space"; space: SpaceDto }
  | { kind: "export-space"; space: SpaceDto }
  | { kind: "delete-space"; space: SpaceDto }
  | { kind: "delete-folder"; space: SpaceDto; folder: SpaceFolderDto };

// What each refusal says in the dialog; the rest show the backend's message.
const FAILURE_MESSAGES = {
  "space-not-empty":
    "This space still holds documents, in Trash or the archive too. Move them out first, then delete the space.",
  "not-found": "It no longer exists. The list has been refreshed.",
  unreachable:
    "Couldn't reach the server, so it's unknown whether this went through. Try again.",
} as const satisfies Partial<Record<SpacesFailure, string>>;

const getFailureMessage = (reason: SpacesFailure, message: string): string => {
  return reason in FAILURE_MESSAGES
    ? FAILURE_MESSAGES[reason as keyof typeof FAILURE_MESSAGES]
    : message;
};

const ITEM_CLASS =
  "group/item flex h-[30px] items-center rounded-lg text-[13px] transition-colors";
const LINK_CLASS =
  "flex h-full min-w-0 flex-1 items-center gap-[9px] rounded-lg px-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const SMALL_BUTTON_CLASS =
  "size-6 shrink-0 rounded-md text-muted-foreground aria-disabled:cursor-not-allowed";
const MENU_BUTTON_CLASS = cn(
  SMALL_BUTTON_CLASS,
  "opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100",
);

type MenuProperties = {
  label: string;
  isDisabled: boolean;
  items: readonly {
    label: string;
    isDestructive?: boolean;
    onSelect: (trigger: HTMLElement | null) => void;
  }[];
};

// A "…" button of a space or a folder with its menu. The button keeps its
// own ref, so the dialog a choice opens can give focus back to it.
const PlaceMenu: FC<MenuProperties> = ({ label, isDisabled, items }) => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open && !isDisabled);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          aria-disabled={isDisabled ? "true" : undefined}
          className={MENU_BUTTON_CLASS}
        >
          <Icon name="more" className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-44"
        onCloseAutoFocus={(event) => {
          // A choice that opened a dialog hands focus to that dialog.
          if (
            document.querySelector("[role='dialog'], [role='alertdialog']") !==
            null
          ) {
            event.preventDefault();
          }
        }}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            variant={item.isDestructive === true ? "destructive" : "default"}
            onSelect={() => {
              item.onSelect(triggerRef.current);
            }}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

type NameDialogProperties = {
  title: string;
  description: string;
  submitLabel: string;
  initialName: string;
  isPending: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
};

const NameForm: FC<
  Pick<
    NameDialogProperties,
    | "description"
    | "error"
    | "initialName"
    | "isPending"
    | "onClose"
    | "onSubmit"
    | "submitLabel"
    | "title"
  >
> = ({
  title,
  description,
  submitLabel,
  initialName,
  isPending,
  error,
  onSubmit,
  onClose,
}) => {
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState(initialName);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();

    if (!isPending && name.trim() !== "") {
      onSubmit(name);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Name</Label>
        <Input
          id={inputId}
          value={name}
          autoFocus
          autoComplete="off"
          readOnly={isPending}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        {/* A live region that exists empty and then fills: a refusal is
            read out without the field losing focus. */}
        <p
          id={errorId}
          role="alert"
          className="min-h-[1.25rem] text-[13px] text-destructive"
        >
          {error}
        </p>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={isPending ? "true" : undefined}
          className="aria-disabled:cursor-not-allowed"
          onClick={() => {
            if (!isPending) {
              onClose();
            }
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          aria-disabled={isPending || name.trim() === "" ? "true" : undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {isPending ? "Saving…" : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
};

const NameDialog: FC<NameDialogProperties> = ({
  isPending,
  onClose,
  onCloseAutoFocus,
  ...form
}) => {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) {
          onClose();
        }
      }}
    >
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <NameForm isPending={isPending} onClose={onClose} {...form} />
      </DialogContent>
    </Dialog>
  );
};

type DeleteDialogProperties = {
  title: string;
  description: string;
  isPending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
};

const DeleteDialog: FC<DeleteDialogProperties> = ({
  title,
  description,
  isPending,
  error,
  onConfirm,
  onClose,
  onCloseAutoFocus,
}) => {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) {
          onClose();
        }
      }}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <p
          role="alert"
          className="min-h-[1.25rem] text-[13px] text-destructive"
        >
          {error}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel
            aria-disabled={isPending ? "true" : undefined}
            onClick={(event) => {
              if (isPending) {
                event.preventDefault();
              }
            }}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            aria-disabled={isPending ? "true" : undefined}
            onClick={(event) => {
              // Stays open until the backend answers: a refusal is shown
              // here and nothing changes.
              event.preventDefault();

              if (!isPending) {
                onConfirm();
              }
            }}
          >
            {isPending ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

const LABEL_ID = "spaces-nav-label";

// The sidebar's "Spaces" section (ADR-0020, decision 7; ticket spaces/04):
// the user's own spaces, each with a button that opens its folders
// (`aria-expanded`) and a link to its screen (`/?space=<id>`); a folder links
// to `/?space=<id>&folder=<id>`. The place on screen is `aria-current="page"`.
// On the Documents screen the owner also creates a space ("New space"),
// and, from each item's "…" menu, a folder, renames and deletes. One request
// at a time; the dialog stays open on a refusal and shows it, and nothing on
// the page changes until the backend answers (then `router.refresh()` draws
// the sidebar and the list again). A deleted place that was on screen sends
// the user to the nearest place that remains. Deleting a space is refused
// while it holds a document in any state; deleting a folder moves its
// documents to the space's root (the dialog says so).
const SpacesNav: FC<Properties> = ({ spaces, current, canManage }) => {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(
    () => new Set(current === null ? [] : [current.spaceId]),
  );
  const [seenSpaceId, setSeenSpaceId] = useState(current?.spaceId ?? null);
  const isRequestOut = useRef(false);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const newSpaceRef = useRef<HTMLButtonElement>(null);

  // During render, as React advises for state that follows a prop: going to
  // a space opens its folders.
  if ((current?.spaceId ?? null) !== seenSpaceId) {
    setSeenSpaceId(current?.spaceId ?? null);

    if (current !== null) {
      setOpenIds((ids) => new Set(ids).add(current.spaceId));
    }
  }

  const open = (next: DialogState, trigger: HTMLElement | null): void => {
    if (isRequestOut.current) {
      return;
    }

    returnFocusTo.current = trigger;
    setError(null);
    setDialog(next);
  };

  const close = (): void => {
    setDialog(null);
    setError(null);
  };

  // Runs one request: nothing while another is out, a refusal in the dialog
  // (and a refresh when the page is out of date), success closes it.
  const run = async (
    send: () => Promise<SpacesActionResult<unknown>>,
    onDone: () => void,
  ): Promise<void> => {
    if (isRequestOut.current) {
      return;
    }

    isRequestOut.current = true;
    setIsPending(true);
    setError(null);

    try {
      const result = await send();

      if (result.status === "error") {
        setError(getFailureMessage(result.reason, result.message));

        if (result.reason === "not-found") {
          router.refresh();
        }

        return;
      }

      onDone();
      router.refresh();
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      isRequestOut.current = false;
      setIsPending(false);
    }
  };

  const handleCloseAutoFocus = (event: Event): void => {
    event.preventDefault();

    const target = returnFocusTo.current?.isConnected
      ? returnFocusTo.current
      : newSpaceRef.current;

    target?.focus();
  };

  const toggle = (id: string): void => {
    setOpenIds((ids) => {
      const next = new Set(ids);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  };

  const renderDialog = (): ReactNode => {
    if (dialog === null) {
      return null;
    }

    const common = { isPending, error, onCloseAutoFocus: handleCloseAutoFocus };

    switch (dialog.kind) {
      case "create-space": {
        return (
          <NameDialog
            {...common}
            title="New space"
            description="A space groups documents. You can add folders to it."
            submitLabel="Create"
            initialName=""
            onClose={close}
            onSubmit={(name) => {
              void run(
                () => spaceCreateAction(name),
                () => {
                  toast.success("Space created");
                  close();
                },
              );
            }}
          />
        );
      }
      case "rename-space": {
        const { space } = dialog;

        return (
          <NameDialog
            {...common}
            title="Rename space"
            description={`Give “${space.name}” a new name.`}
            submitLabel="Rename"
            initialName={space.name}
            onClose={close}
            onSubmit={(name) => {
              void run(
                () => spaceRenameAction(space.id, name),
                () => {
                  toast.success("Space renamed");
                  close();
                },
              );
            }}
          />
        );
      }
      case "create-folder": {
        const { space } = dialog;

        return (
          <NameDialog
            {...common}
            title="New folder"
            description={`A folder in “${space.name}”.`}
            submitLabel="Create"
            initialName=""
            onClose={close}
            onSubmit={(name) => {
              void run(
                () => spaceFolderCreateAction(space.id, name),
                () => {
                  setOpenIds((ids) => new Set(ids).add(space.id));
                  toast.success("Folder created");
                  close();
                },
              );
            }}
          />
        );
      }
      case "rename-folder": {
        const { space, folder } = dialog;

        return (
          <NameDialog
            {...common}
            title="Rename folder"
            description={`Give “${folder.name}” a new name.`}
            submitLabel="Rename"
            initialName={folder.name}
            onClose={close}
            onSubmit={(name) => {
              void run(
                () => spaceFolderRenameAction(space.id, folder.id, name),
                () => {
                  toast.success("Folder renamed");
                  close();
                },
              );
            }}
          />
        );
      }
      case "share-space": {
        return (
          <SpaceShareDialog
            space={dialog.space}
            onClose={close}
            onCloseAutoFocus={handleCloseAutoFocus}
          />
        );
      }
      case "export-space": {
        const { space } = dialog;

        return (
          <ExportDocumentsDialog
            isOpen
            onOpenChange={(isOpen) => {
              if (!isOpen) {
                close();
              }
            }}
            description={`All the documents of ${space.name}, as one .zip. Folders become directories.`}
            request={{ scope: "space", spaceId: space.id }}
          />
        );
      }
      case "delete-space": {
        const { space } = dialog;

        return (
          <DeleteDialog
            {...common}
            title={`Delete “${space.name}”?`}
            description={
              space.folders.length === 0
                ? "The space will be deleted. A space that still holds documents can't be deleted: move them out first."
                : `The space and its ${space.folders.length === 1 ? "folder" : `${space.folders.length} folders`} will be deleted. A space that still holds documents can't be deleted: move them out first.`
            }
            onClose={close}
            onConfirm={() => {
              void run(
                () => spaceDeleteAction(space.id),
                () => {
                  toast.success("Space deleted");
                  close();

                  if (current?.spaceId === space.id) {
                    router.push("/");
                  }
                },
              );
            }}
          />
        );
      }
      case "delete-folder": {
        const { space, folder } = dialog;

        return (
          <DeleteDialog
            {...common}
            title={`Delete “${folder.name}”?`}
            description={`The folder will be deleted. Its documents move to the root of “${space.name}”.`}
            onClose={close}
            onConfirm={() => {
              void run(
                () => spaceFolderDeleteAction(space.id, folder.id),
                () => {
                  toast.success("Folder deleted");
                  close();

                  if (current?.folderId === folder.id) {
                    router.push(getSpacePath(space.id));
                  }
                },
              );
            }}
          />
        );
      }
      default: {
        const exhaustive: never = dialog;

        return exhaustive;
      }
    }
  };

  return (
    <nav aria-labelledby={LABEL_ID} className="mt-4">
      <div className="flex items-center justify-between px-1.5 pb-2">
        <p
          id={LABEL_ID}
          className="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase"
        >
          Spaces
        </p>
        {canManage && (
          <Button
            ref={newSpaceRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="New space"
            aria-disabled={isPending ? "true" : undefined}
            className={SMALL_BUTTON_CLASS}
            onClick={(event) => {
              open({ kind: "create-space" }, event.currentTarget);
            }}
          >
            <Icon name="plus" strokeWidth={2.2} className="size-3.5" />
          </Button>
        )}
      </div>
      {spaces.length === 0 ? (
        <p className="px-2.5 text-[12.5px] text-muted-foreground">
          No spaces yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-px">
          {spaces.map((space) => {
            const isOpen = openIds.has(space.id);
            const foldersId = `spaces-nav-folders-${space.id}`;
            const isSpaceCurrent =
              current?.spaceId === space.id && current.folderId === null;
            // A space the user was invited to (ADR-0020, decision 4): the
            // owner's menu and the folders' menus are the owner's.
            const canManageSpace = canManage && space.access === "owner";

            return (
              <li key={space.id}>
                <div
                  className={cn(
                    ITEM_CLASS,
                    isSpaceCurrent
                      ? "bg-sidebar-accent font-medium text-foreground"
                      : "text-foreground-700 hover:bg-sidebar-accent hover:text-foreground",
                  )}
                >
                  {space.folders.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Folders in ${space.name}`}
                      aria-expanded={isOpen}
                      aria-controls={foldersId}
                      className={cn(SMALL_BUTTON_CLASS, "ml-0.5")}
                      onClick={() => {
                        toggle(space.id);
                      }}
                    >
                      <Icon
                        name="chevronRight"
                        strokeWidth={2.2}
                        className={cn(
                          "size-3 transition-transform",
                          isOpen && "rotate-90",
                        )}
                      />
                    </Button>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 size-6 shrink-0"
                    />
                  )}
                  <Link
                    href={getSpacePath(space.id)}
                    title={
                      space.access === "owner"
                        ? undefined
                        : `${space.name} · shared by ${space.owner.fullName}`
                    }
                    aria-current={isSpaceCurrent ? "page" : undefined}
                    className={cn(LINK_CLASS, "pl-1.5")}
                  >
                    <Icon
                      name="layers"
                      strokeWidth={1.8}
                      className="size-[15px] shrink-0"
                    />
                    <span className="truncate">{space.name}</span>
                  </Link>
                  {canManageSpace && (
                    <PlaceMenu
                      label={`More options for ${space.name}`}
                      isDisabled={isPending}
                      items={[
                        {
                          label: "New folder",
                          onSelect: (trigger) => {
                            open({ kind: "create-folder", space }, trigger);
                          },
                        },
                        {
                          label: "Share",
                          onSelect: (trigger) => {
                            open({ kind: "share-space", space }, trigger);
                          },
                        },
                        {
                          label: "Export…",
                          onSelect: (trigger) => {
                            open({ kind: "export-space", space }, trigger);
                          },
                        },
                        {
                          label: "Rename",
                          onSelect: (trigger) => {
                            open({ kind: "rename-space", space }, trigger);
                          },
                        },
                        {
                          label: "Delete",
                          isDestructive: true,
                          onSelect: (trigger) => {
                            open({ kind: "delete-space", space }, trigger);
                          },
                        },
                      ]}
                    />
                  )}
                </div>
                {isOpen && space.folders.length > 0 && (
                  <ul id={foldersId} className="flex flex-col gap-px pl-5">
                    {space.folders.map((folder) => {
                      const isFolderCurrent =
                        current?.spaceId === space.id &&
                        current.folderId === folder.id;

                      return (
                        <li key={folder.id}>
                          <div
                            className={cn(
                              ITEM_CLASS,
                              isFolderCurrent
                                ? "bg-sidebar-accent font-medium text-foreground"
                                : "text-foreground-700 hover:bg-sidebar-accent hover:text-foreground",
                            )}
                          >
                            <Link
                              href={getSpacePath(space.id, folder.id)}
                              aria-current={
                                isFolderCurrent ? "page" : undefined
                              }
                              className={LINK_CLASS}
                            >
                              <Icon
                                name="folder"
                                strokeWidth={1.8}
                                className="size-[15px] shrink-0"
                              />
                              <span className="truncate">{folder.name}</span>
                            </Link>
                            {canManageSpace && (
                              <PlaceMenu
                                label={`More options for ${folder.name}`}
                                isDisabled={isPending}
                                items={[
                                  {
                                    label: "Rename",
                                    onSelect: (trigger) => {
                                      open(
                                        {
                                          kind: "rename-folder",
                                          space,
                                          folder,
                                        },
                                        trigger,
                                      );
                                    },
                                  },
                                  {
                                    label: "Delete",
                                    isDestructive: true,
                                    onSelect: (trigger) => {
                                      open(
                                        {
                                          kind: "delete-folder",
                                          space,
                                          folder,
                                        },
                                        trigger,
                                      );
                                    },
                                  },
                                ]}
                              />
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {renderDialog()}
    </nav>
  );
};

export { SpacesNav };
