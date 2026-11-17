"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AuthMessage,
  PasswordResetRule,
  userNewPasswordValidationSchema,
} from "@shared/index";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FC,
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  SIGN_IN_STATUS_PARAMETER,
  SignInStatus,
} from "../../constants/constants";
import { PasswordStrength } from "../password-strength/password-strength";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { userPasswordResetConfirmAction } from "~/packages/users/users";

const formSchema = z.object({ password: userNewPasswordValidationSchema });

type FormValues = z.infer<typeof formSchema>;

const SIGN_IN_AFTER_RESET = `${AppRoute.SIGN_IN}?${SIGN_IN_STATUS_PARAMETER}=${SignInStatus.PASSWORD_CHANGED}`;

// The token of `#token=…`, or null for a fragment without a usable one.
const readLinkToken = (hash: string): null | string => {
  const token = new URLSearchParams(hash.replace(/^#/u, "")).get("token");

  return token !== null && PasswordResetRule.TOKEN_PATTERN.test(token)
    ? token
    : null;
};

// The link's token as one mounted form sees it: read from the fragment while
// there is one, and kept once the fragment is taken out of the address bar.
// undefined on the server and in the first browser render, which must match.
type LinkTokenStore = {
  getServerSnapshot: () => undefined;
  getSnapshot: () => null | string;
  subscribe: () => () => void;
};

const createLinkTokenStore = (): LinkTokenStore => {
  let token: null | string = null;

  return {
    getServerSnapshot: () => undefined,
    getSnapshot: () => {
      if (window.location.hash !== "") {
        token = readLinkToken(window.location.hash);
      }

      return token;
    },
    // The fragment is read once; nothing changes it but this form.
    subscribe: () => () => undefined,
  };
};

// The new password of a reset link (ADR-0024, decision 4). The token rides in
// the link's fragment, which no server and no Referer sees; it is read here
// after mount, taken out of the address bar at once, and sent only in the
// server action's body. Success leads to sign-in with a message: the reset
// signs nobody in, and every session of the account has ended.
const ResetPasswordForm: FC = () => {
  const router = useRouter();
  const [store] = useState(createLinkTokenStore);
  const token = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  // The backend refused the token: used, expired or unknown.
  const [isRefused, setIsRefused] = useState(false);
  const [error, setError] = useState<null | string>(null);
  const [isNavigating, startNavigation] = useTransition();
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<FormValues>({
    defaultValues: { password: "" },
    mode: "onTouched",
    resolver: zodResolver(formSchema),
  });
  const password = useWatch({ control, name: "password" });

  // Out of the address bar, and so out of the history, once it is kept.
  useEffect(() => {
    store.getSnapshot();

    if (window.location.hash !== "") {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, [store]);

  const handleReset = async ({ password }: FormValues): Promise<void> => {
    if (typeof token !== "string") {
      return;
    }

    setError(null);

    const result = await userPasswordResetConfirmAction({ password, token });

    if (result.status === "success") {
      startNavigation(() => {
        router.replace(SIGN_IN_AFTER_RESET);
      });

      return;
    }

    if (result.reason === "invalid-token") {
      setIsRefused(true);

      return;
    }

    setError(result.message);
  };

  if (token === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Checking the link…
      </p>
    );
  }

  if (token === null || isRefused) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-sm">
          {AuthMessage.PASSWORD_RESET_INVALID_TOKEN}
        </p>
        <Link
          href={AppRoute.FORGOT_PASSWORD}
          className="underline-wipe w-fit text-sm font-medium"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  const isBusy = isSubmitting || isNavigating;
  const submit = handleSubmit(handleReset);

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <FieldGroup className="gap-4">
        <Field data-invalid={Boolean(errors.password)}>
          <FieldLabel htmlFor="password">New password</FieldLabel>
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
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {error}
        </p>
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
              Saving…
            </>
          ) : (
            "Set new password"
          )}
        </Button>
      </FieldGroup>
    </form>
  );
};

export { ResetPasswordForm };
