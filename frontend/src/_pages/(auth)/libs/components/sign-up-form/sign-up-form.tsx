"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type UserSignUpRequestDto,
  userSignUpValidationSchema,
} from "@shared/index";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FC, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { LAST_USER_WRITE_TIMEOUT } from "../../constants/constants";
import { PasswordStrength } from "../password-strength/password-strength";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import {
  getSafeNextPath,
  isActionError,
  settleWithin,
} from "~/libs/helpers/helpers";
import { writeLastUser } from "~/libs/packages/local-copies/local-copies";
import { recordSessionMarker } from "~/libs/packages/offline-snapshots/offline-snapshots";
import { userSignUpAction } from "~/packages/users/users";

const DEFAULT_VALUES: UserSignUpRequestDto = {
  fullName: "",
  email: "",
  password: "",
  hasAcceptedTerms: false,
};

type Properties = {
  // Where to go once signed up; null goes to the root.
  next: null | string;
};

const SignUpForm: FC<Properties> = ({ next }) => {
  const router = useRouter();
  // The action resolves before the navigation that follows finishes. Without
  // the transition the button would be enabled again for that moment, and a
  // second click would hit 409 for the account just created.
  const [isNavigating, startNavigation] = useTransition();
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    watch,
  } = useForm<UserSignUpRequestDto>({
    defaultValues: DEFAULT_VALUES,
    mode: "onTouched",
    resolver: zodResolver(userSignUpValidationSchema),
  });

  const password = watch("password");

  const handleSignUp = async (payload: UserSignUpRequestDto): Promise<void> => {
    const result = await userSignUpAction(payload);

    if (isActionError(result)) {
      toast.error(result.message);

      return;
    }

    toast.success(result.data.message, { description: result.data.email });
    // The last signed-in user of this browser's local copies (ADR-0014,
    // decision 7), whose copies the error page's Sign out names. Written
    // over any earlier user, before the navigation, so the next page never
    // reads the earlier one; at most LAST_USER_WRITE_TIMEOUT, so a store
    // that never answers does not hold it. A failed write is the store's
    // console.warn, nothing more.
    await settleWithin(
      writeLastUser({
        userId: result.data.userId,
        email: result.data.email,
      }),
      LAST_USER_WRITE_TIMEOUT,
    );
    // The action has also set the `session-expires` cookie: its copy goes
    // into the offline database, so the page can tell without a network
    // that the session is over (ADR-0023, decision 5). Bounded like the
    // write above; a failure only means the copy is made at the next open.
    await settleWithin(
      recordSessionMarker(result.data.userId),
      LAST_USER_WRITE_TIMEOUT,
    );
    // The action has set the session cookie. Back to the page that sent the
    // user to sign in, or to the root, the signed-in home. The path is
    // checked again here, where it is used: a prop is only as safe as its
    // caller, and a bad one would be an open redirect.
    startNavigation(() => {
      router.replace(getSafeNextPath(next) ?? AppRoute.ROOT);
    });
  };

  const isBusy = isSubmitting || isNavigating;
  const submit = handleSubmit(handleSignUp);

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <FieldGroup className="gap-4">
        <Field data-invalid={Boolean(errors.fullName)}>
          <FieldLabel htmlFor="full-name">Full name</FieldLabel>
          <Input
            {...register("fullName")}
            id="full-name"
            type="text"
            autoComplete="name"
            placeholder="Yaroslav B."
            aria-invalid={Boolean(errors.fullName)}
            className="h-9.5"
          />
          <FieldError errors={[errors.fullName]} />
        </Field>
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
        <Field data-invalid={Boolean(errors.password)}>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordInput
            {...register("password")}
            id="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.password)}
            className="h-9.5"
          />
          <PasswordStrength value={password} />
          {errors.password ? (
            <FieldError errors={[errors.password]} />
          ) : (
            <FieldDescription>
              At least 8 characters, one number.
            </FieldDescription>
          )}
        </Field>
        <Field
          orientation="horizontal"
          data-invalid={Boolean(errors.hasAcceptedTerms)}
        >
          <Controller
            control={control}
            name="hasAcceptedTerms"
            render={({ field }) => (
              <Checkbox
                id="accept-terms"
                name={field.name}
                checked={field.value}
                onBlur={field.onBlur}
                onCheckedChange={field.onChange}
                aria-invalid={Boolean(errors.hasAcceptedTerms)}
                className="mt-0.5"
              />
            )}
          />
          <FieldContent>
            <FieldLabel htmlFor="accept-terms" className="font-normal">
              {/* one flex item: FieldLabel is a flex row and would space the
                  sentence apart word by word otherwise */}
              <span className="leading-snug">
                I agree to the{" "}
                <Link
                  href={AppRoute.TERMS}
                  className="underline-fade hover:text-foreground"
                >
                  Terms
                </Link>{" "}
                and{" "}
                <Link
                  href={AppRoute.PRIVACY_POLICY}
                  className="underline-fade hover:text-foreground"
                >
                  Privacy Policy
                </Link>
                .
              </span>
            </FieldLabel>
            <FieldError errors={[errors.hasAcceptedTerms]} />
          </FieldContent>
        </Field>
        <Button
          type="submit"
          size="lg"
          disabled={isBusy}
          aria-busy={isBusy}
          className="h-9.5 w-full"
        >
          {isBusy ? (
            <>
              <Spinner />
              Creating account…
            </>
          ) : (
            "Create account"
          )}
        </Button>
      </FieldGroup>
    </form>
  );
};

export { SignUpForm };
