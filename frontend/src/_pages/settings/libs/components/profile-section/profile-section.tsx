"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AccountMessage,
  type AccountUserResponseDto,
  userFullNameValidationSchema,
} from "@shared/index";
import { type FC, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { SettingsCardId } from "../../constants/constants";
import { AvatarField } from "../avatar-field/avatar-field";
import { SettingsCard } from "../settings-card/settings-card";
import { SettingsCardFooter } from "../settings-card-footer/settings-card-footer";
import { SettingsRow } from "../settings-row/settings-row";
import {
  Button,
  Field,
  FieldError,
  Input,
  Spinner,
} from "~/libs/components/ui/ui";
import { getNameParts } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountFailure,
  accountProfileUpdateAction,
} from "~/packages/users/users";

const formSchema = z.object({ fullName: userFullNameValidationSchema });

type FormValues = z.infer<typeof formSchema>;

const SAVED_MESSAGE = "Name saved.";

const FULL_NAME_INPUT_ID = "profile-full-name";

const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return "Couldn't reach the server, so your name may not have changed. Check your connection and try again.";
    }
    case "already-linked":
    case "identity-taken":
    case "link-expired":
    case "not-linked":
    case "password-already-set":
    case "password-required":
    case "current-session":
    case "email-taken":
    case "error":
    case "invalid":
    case "not-found":
    case "same-email":
    case "wrong-password": {
      return GENERIC_ERROR_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

type Properties = {
  userId: string;
  // The version of the user's avatar as the server holds it, null without one.
  avatarVersion: null | number;
  // Called with the server's answer after the avatar changed (ticket 07).
  onAvatarChanged: (avatarVersion: null | number) => void;
  // The name as the server holds it now.
  fullName: string;
  // Called with the server's answer after the name changed.
  onChanged: (user: AccountUserResponseDto["user"]) => void;
};

// The Profile card of /settings (ADR-0024, decisions 5 and 14): the photo row
// (`AvatarField`, decision 9) and the full name by the sign-up rules.
// Comments, notifications, the lists and the Share dialogs read the name
// live, so others see it at once; an open document shows the old name in
// presence until it connects again. While the field differs from the saved
// name the card ends with a bar "Unsaved changes · Discard · Save"; Discard
// puts the saved name back. One request at a time; what shows comes only
// from the server's answer (the field then holds the name as stored,
// trimmed), a refusal keeps the typed text and the bar.
const ProfileSection: FC<Properties> = ({
  userId,
  avatarVersion,
  onAvatarChanged,
  fullName,
  onChanged,
}) => {
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  const {
    formState: { errors, isDirty },
    handleSubmit,
    register,
    reset,
  } = useForm<FormValues>({
    defaultValues: { fullName },
    mode: "onTouched",
    resolver: zodResolver(formSchema),
  });

  // By the element, not `setFocus`: `reset` empties react-hook-form's field
  // list until the next render.
  const focusField = (): void => {
    document.getElementById(FULL_NAME_INPUT_ID)?.focus();
  };

  const save = async (values: FormValues): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");

    try {
      const result = await accountProfileUpdateAction(values);

      if (result.status === "success") {
        reset({ fullName: result.data.user.fullName });
        // The bar goes with the button that had focus: focus goes back to
        // the field rather than to the page's body.
        focusField();
        setNotice(SAVED_MESSAGE);
        onChanged(result.data.user);

        return;
      }

      setRefusal(getRefusalMessage(result.reason));
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
    }
  };

  const discard = (): void => {
    if (isPendingRef.current) {
      return;
    }

    reset();
    focusField();
    setRefusal(null);
    setNotice("");
  };

  return (
    <SettingsCard
      id={SettingsCardId.PROFILE}
      title="Profile"
      description="People you work with see your photo and name on documents, comments and notifications."
    >
      <AvatarField
        userId={userId}
        initials={getNameParts(fullName).initials}
        avatarVersion={avatarVersion}
        onChanged={onAvatarChanged}
      />
      <form
        noValidate
        aria-busy={isPending}
        onSubmit={(event) => {
          // Built on submit, not in render: `save` reads a ref.
          void handleSubmit(save)(event);
        }}
      >
        <SettingsRow
          label={<label htmlFor={FULL_NAME_INPUT_ID}>Full name</label>}
          hint="2 to 100 characters."
          control={
            <Field
              data-invalid={Boolean(errors.fullName)}
              className="w-full @md:w-[260px]"
            >
              <Input
                {...register("fullName")}
                id={FULL_NAME_INPUT_ID}
                autoComplete="name"
                readOnly={isPending}
                aria-invalid={Boolean(errors.fullName)}
              />
              {errors.fullName && <FieldError errors={[errors.fullName]} />}
            </Field>
          }
        >
          <p role="alert" className="text-sm text-destructive empty:hidden">
            {refusal}
          </p>
          <p role="status" className="text-sm empty:hidden">
            {notice}
          </p>
        </SettingsRow>
        {isDirty && (
          <SettingsCardFooter>
            <span>Unsaved changes</span>
            <span className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-disabled={isPending}
                onClick={discard}
              >
                Discard
              </Button>
              <Button
                type="submit"
                size="sm"
                aria-disabled={isPending}
                aria-busy={isPending}
              >
                {isPending ? (
                  <>
                    <Spinner />
                    Saving…
                  </>
                ) : (
                  "Save"
                )}
              </Button>
            </span>
          </SettingsCardFooter>
        )}
      </form>
    </SettingsCard>
  );
};

export { ProfileSection };
