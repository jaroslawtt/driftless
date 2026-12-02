"use client";
import { type FC, useId, useRef, useState } from "react";
import { cropAvatar } from "../../helpers/helpers";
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

const getRefusalMessage = (
  result: Extract<AccountActionResult<unknown>, { status: "error" }>,
): string => {
  return result.reason === "unreachable" ? UNREACHABLE_MESSAGE : result.message;
};

// The photo row of the Profile card of /settings (ADR-0024, decision 9). The
// browser crops the chosen picture to its centre square and encodes it again
// at 256×256 (`cropAvatar`), so the server gets a small picture with no
// metadata; a picture the browser cannot read is refused here and nothing is
// sent. One request at a time (the buttons are `aria-disabled` meanwhile);
// what shows comes only from the server's answer, and a refusal leaves the
// avatar as it was.
const AvatarField: FC<Properties> = ({
  userId,
  initials,
  avatarVersion,
  onChanged,
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<null | Pending>(null);
  const [pending, setPending] = useState<null | Pending>(null);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");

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

  const upload = (file: File): void => {
    void run("upload", async () => {
      const picture = await cropAvatar(file);

      if (picture === null) {
        return { status: "refused", message: UNREADABLE_MESSAGE };
      }

      const formData = new FormData();

      formData.append("avatar", picture, "avatar");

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
      hint="A PNG, JPEG or WebP picture, cropped to a square around its centre."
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
                upload(file);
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
    </SettingsRow>
  );
};

export { AvatarField };
