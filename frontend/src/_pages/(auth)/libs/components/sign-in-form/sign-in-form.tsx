"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type UserSignInRequestDto,
  userSignInValidationSchema,
} from "@shared/index";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FC } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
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
import { isActionError } from "~/libs/helpers/helpers";
import { userSignInAction } from "~/packages/users/users";

const DEFAULT_VALUES: UserSignInRequestDto = {
  email: "",
  password: "",
};

const SignInForm: FC = () => {
  const router = useRouter();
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
    // The action has set the session cookie; the root is the signed-in home.
    router.replace(AppRoute.ROOT);
  };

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
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className="h-9.5 w-full"
        >
          {isSubmitting ? (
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
