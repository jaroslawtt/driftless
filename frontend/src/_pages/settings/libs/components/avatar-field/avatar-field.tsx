"use client";
import { type FC, useEffect, useId, useRef, useState } from "react";
import { cropAvatar, readAvatarPicture } from "../../helpers/helpers";
import { type AvatarCrop, type AvatarPicture } from "../../types/types";
import { AvatarCropDialog } from "../avatar-crop-dialog/avatar-crop-dialog";
import { SettingsRow } from "../settings-row/settings-row";
import { Button, Spinner } from "~/libs/components/ui/ui";
import { UserAvatar } from "~/libs/components/user-avatar/user-avatar";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountActionResult,
  accountAvatarRemoveAction,
  accountAvatarUploadAction,
} from "~/packages/users/users";

const UNREADABLE_MESSAGE =
  "This picture can't be used. Choose a PNG, JPEG or WebP photo.";
const UNREACHABLE_MESSAGE =
  "Couldn't reach the server, so your photo may not have changed. Check your connection and try again.";

type Pending = "remove" | "upload";

type Properties = {
  userId: string;
  initials: string;
  // The version of the user's avatar as the server holds it, null without one.
  avatarVersion: null | number;
  // Called with the server's answer after the avatar changed.
  onChanged: (avatarVersion: null | number) => void;
};

const releasePicture = (picture: AvatarPicture): void => {
  picture.bitmap.close();
  URL.revokeObjectURL(picture.url);
};

const getRefusalMessage = (
  result: Extract<AccountActionResult<unknown>, { status: "error" }>,
): string => {
  return result.reason === "unreachable" ? UNREACHABLE_MESSAGE : result.message;
};

// The photo row of the Profile card of /settings (ADR-0024, decision 9). A
// chosen picture is read first (`readAvatarPicture`); one the browser cannot
// read is refused here and the crop dialog does not open. In "Crop photo" the
// user picks the square; "Save photo" draws it at 256×256 and encodes it
// again (`cropAvatar`), so the server gets a small picture with no metadata,
// and Cancel sends nothing. One request at a time (the buttons are
// `aria-disabled` meanwhile); what shows comes only from the server's answer,
// and a refusal leaves the avatar as it was.
const AvatarField: FC<Properties> = ({
  userId,
  initials,
  avatarVersion,
  onChanged,
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<null | Pending>(null);
  // Counts the files read for the dialog: a read whose number is no longer
  // the last (another file was chosen, or the field is gone) lets its picture
  // go instead of showing it.
  const readRef = useRef(0);
  const [pending, setPending] = useState<null | Pending>(null);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  // The picture in the crop dialog, null while it is closed.
  const [picture, setPicture] = useState<AvatarPicture | null>(null);

  // A picture leaves the dialog by Cancel, by Save once it is cropped, or
  // with the page: its bitmap is closed and its URL revoked each time.
  useEffect(() => {
    if (picture === null) {
      return;
    }

    return () => {
      releasePicture(picture);
    };
  }, [picture]);

  useEffect(() => {
    const reads = readRef;

    return () => {
      reads.current += 1;
    };
  }, []);

  const run = async (
    kind: Pending,
    work: () => Promise<
      | { status: "refused"; message: string }
      | { status: "success"; avatarVersion: null | number; notice: string }
    >,
  ): Promise<void> => {
    if (pendingRef.current !== null) {
      return;
    }

    pendingRef.current = kind;
    setPending(kind);
    setRefusal(null);
    setNotice("");

    try {
      const outcome = await work();

      if (outcome.status === "success") {
        setNotice(outcome.notice);
        onChanged(outcome.avatarVersion);
      } else {
        setRefusal(outcome.message);
      }
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      pendingRef.current = null;
      setPending(null);
    }
  };

  const choose = async (file: File): Promise<void> => {
    if (pendingRef.current !== null) {
      return;
    }

    setRefusal(null);
    setNotice("");

    readRef.current += 1;

    const readNumber = readRef.current;
    const read = await readAvatarPicture(file);

    if (readNumber !== readRef.current) {
      if (read !== null) {
        releasePicture(read);
      }

      return;
    }

    if (read === null) {
      setRefusal(UNREADABLE_MESSAGE);
    } else {
      setPicture(read);
    }
  };

  const save = (source: AvatarPicture, crop: AvatarCrop): void => {
    void run("upload", async () => {
      let cropped: Blob | null;

      try {
        cropped = await cropAvatar({ bitmap: source.bitmap, crop });
      } finally {
        setPicture(null);
      }

      if (cropped === null) {
        return { status: "refused", message: UNREADABLE_MESSAGE };
      }

      const formData = new FormData();

      formData.append("avatar", cropped, "avatar");

      const result = await accountAvatarUploadAction(formData);

      return result.status === "success"
        ? {
            status: "success",
            avatarVersion: result.data.avatarVersion,
            notice: "Photo updated.",
          }
        : { status: "refused", message: getRefusalMessage(result) };
    });
  };

  const remove = (): void => {
    void run("remove", async () => {
      const result = await accountAvatarRemoveAction();

      return result.status === "success"
        ? { status: "success", avatarVersion: null, notice: "Photo removed." }
        : { status: "refused", message: getRefusalMessage(result) };
    });
  };

  const isPending = pending !== null;

  return (
    <SettingsRow
      label="Photo"
      hint="A PNG, JPEG or WebP picture; you choose which part shows."
      leading={
        <UserAvatar
          userId={userId}
          avatarVersion={avatarVersion}
          initials={initials}
          className="size-12"
          fallbackClassName="text-base"
        />
      }
      control={
        <>
          <label htmlFor={inputId} className="sr-only">
            Choose a photo
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            tabIndex={-1}
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];

              // The same file may be chosen again after a refusal.
              event.currentTarget.value = "";

              if (file !== undefined) {
                void choose(file);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={isPending}
            aria-busy={pending === "upload"}
            onClick={() => {
              if (pendingRef.current === null) {
                inputRef.current?.click();
              }
            }}
          >
            {pending === "upload" ? (
              <>
                <Spinner />
                Uploading…
              </>
            ) : (
              "Upload photo"
            )}
          </Button>
          {avatarVersion !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-disabled={isPending}
              aria-busy={pending === "remove"}
              onClick={remove}
            >
              {pending === "remove" ? (
                <>
                  <Spinner />
                  Removing…
                </>
              ) : (
                "Remove photo"
              )}
            </Button>
          )}
        </>
      }
    >
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {refusal}
      </p>
      <p role="status" className="text-sm empty:hidden">
        {notice}
      </p>
      {picture !== null && (
        <AvatarCropDialog
          picture={picture}
          isSaving={pending === "upload"}
          onCancel={() => {
            setPicture(null);
          }}
          onSave={(crop) => {
            save(picture, crop);
          }}
        />
      )}
    </SettingsRow>
  );
};

export { AvatarField };
