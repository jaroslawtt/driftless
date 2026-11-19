"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type PasswordResetRequestDto,
  passwordResetRequestValidationSchema,
} from "@shared/index";
import Link from "next/link";
import { type FC, useState } from "react";
import { useForm } from "react-hook-form";
import {
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { isActionError } from "~/libs/helpers/helpers";
import { userPasswordResetRequestAction } from "~/packages/users/users";

// The request of a reset link (ADR-0024, decision 5). Whatever the address,
// the answer is one sentence, so the page never tells whether an account
// exists; a refusal (too many requests from here, the backend down) stays
// in the form with the address kept.
type Properties = {
  // The field's starting text (the Google link's address); editable.
  defaultEmail?: string;
};

const ForgotPasswordForm: FC<Properties> = ({ defaultEmail = "" }) => {
  const [sentMessage, setSentMessage] = useState<null | string>(null);
  const [error, setError] = useState<null | string>(null);
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<PasswordResetRequestDto>({
    defaultValues: { email: defaultEmail },
    mode: "onTouched",
    resolver: zodResolver(passwordResetRequestValidationSchema),
  });

  const handleRequest = async (
    payload: PasswordResetRequestDto,
  ): Promise<void> => {
    setError(null);

    const result = await userPasswordResetRequestAction(payload);

    if (isActionError(result)) {
      setError(result.message);

      return;
    }

    setSentMessage(result.data.message);
  };

  const submit = handleSubmit(handleRequest);

  if (sentMessage !== null) {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm">
          {sentMessage}. It works for an hour.
        </p>
        <Link
          href={AppRoute.SIGN_IN}
          className="underline-wipe w-fit text-sm font-medium"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <FieldGroup className="gap-4">
        <Field data-invalid={Boolean(errors.email)}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            {...register("email")}
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
            className="h-9.5"
          />
          <FieldError errors={[errors.email]} />
        </Field>
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {error}
        </p>
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className="h-9.5 w-full"
        >
          {isSubmitting ? (
            <>
              <Spinner />
              Sending…
            </>
          ) : (
            "Send reset link"
          )}
        </Button>
      </FieldGroup>
    </form>
  );
};

export { ForgotPasswordForm };
