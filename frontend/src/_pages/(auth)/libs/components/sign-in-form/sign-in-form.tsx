"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type UserSignInRequestDto,
  userSignInValidationSchema,
} from "@shared/index";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FC, useEffect, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { LAST_USER_WRITE_TIMEOUT } from "../../constants/constants";
import { PasswordInput } from "~/libs/components/components";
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
import {
  getSafeNextPath,
  isActionError,
  settleWithin,
} from "~/libs/helpers/helpers";
import { writeLastUser } from "~/libs/packages/local-copies/local-copies";
import {
  checkOfflineSession,
  recordSessionMarker,
} from "~/libs/packages/offline-snapshots/offline-snapshots";
import { userSignInAction } from "~/packages/users/users";

const DEFAULT_VALUES: UserSignInRequestDto = {
  email: "",
  password: "",
};

type Properties = {
  // Where to go once signed in; null goes to the root.
  next: null | string;
};

const SignInForm: FC<Properties> = ({ next }) => {
  // Arriving here with a session marker but no `session-expires` cookie
  // means the session ended (the user was sent through /session-expired, or
  // the cookie was cleared): the user's offline snapshots go with it, the
  // local copies stay (ADR-0023, decision 5). Nothing else is done here.
  useEffect(() => {
    void checkOfflineSession();
  }, []);

  const router = useRouter();
  // The action resolves before the navigation that follows finishes. Without
  // the transition the button would be enabled again for that moment, and a
  // second click would open a second session.
  const [isNavigating, startNavigation] = useTransition();
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<UserSignInRequestDto>({
    defaultValues: DEFAULT_VALUES,
    mode: "onTouched",
    resolver: zodResolver(userSignInValidationSchema),
  });

  const handleSignIn = async (payload: UserSignInRequestDto): Promise<void> => {
    const result = await userSignInAction(payload);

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
  const submit = handleSubmit(handleSignIn);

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
        <Field data-invalid={Boolean(errors.password)}>
          <div className="flex items-baseline justify-between gap-2">
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Link
              href={AppRoute.FORGOT_PASSWORD}
              className="underline-wipe text-xs text-muted-foreground hover:text-foreground"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            {...register("password")}
            id="password"
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            className="h-9.5"
          />
          <FieldError errors={[errors.password]} />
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
              Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </Button>
      </FieldGroup>
    </form>
  );
};

export { SignInForm };
