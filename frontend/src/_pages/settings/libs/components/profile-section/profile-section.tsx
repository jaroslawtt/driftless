"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AccountMessage,
  type AccountUserResponseDto,
  userFullNameValidationSchema,
} from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AvatarField } from "../avatar-field/avatar-field";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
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

// The Profile section of /settings (ADR-0024, decisions 5 and 14): the full
// name by the sign-up rules. Comments, notifications, the lists and the
// Share dialogs read it live, so others see it at once; an open document
// shows the old name in presence until it connects again. The photo above
// the name is `AvatarField` (ADR-0024, decision 9). One request at a
// time; what shows comes only from the server's answer (the field then holds
// the name as stored, trimmed), a refusal keeps the typed text.
const ProfileSection: FC<Properties> = ({
  userId,
  avatarVersion,
  onAvatarChanged,
  fullName,
  onChanged,
}) => {
  const headingId = useId();
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  const {
    formState: { errors },
    handleSubmit,
    register,
    reset,
  } = useForm<FormValues>({
    defaultValues: { fullName },
    mode: "onTouched",
    resolver: zodResolver(formSchema),
  });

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

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-[15px] font-semibold">
          Profile
        </h2>
        <p className="text-[13px] text-foreground-600">
          People you work with see this name on documents, comments and
          notifications.
        </p>
      </div>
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
        className="max-w-[360px]"
      >
        <FieldGroup className="gap-4">
          <Field data-invalid={Boolean(errors.fullName)}>
            <FieldLabel htmlFor="profile-full-name">Full name</FieldLabel>
            <Input
              {...register("fullName")}
              id="profile-full-name"
              autoComplete="name"
              readOnly={isPending}
              aria-invalid={Boolean(errors.fullName)}
            />
            {errors.fullName ? (
              <FieldError errors={[errors.fullName]} />
            ) : (
              <FieldDescription>2 to 100 characters.</FieldDescription>
            )}
          </Field>
          <p role="alert" className="text-sm text-destructive empty:hidden">
            {refusal}
          </p>
          <p role="status" className="text-sm empty:hidden">
            {notice}
          </p>
          <Button
            type="submit"
            aria-disabled={isPending}
            aria-busy={isPending}
            className="w-fit"
          >
            {isPending ? (
              <>
                <Spinner />
                Saving…
              </>
            ) : (
              "Save name"
            )}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
};

export { ProfileSection };
