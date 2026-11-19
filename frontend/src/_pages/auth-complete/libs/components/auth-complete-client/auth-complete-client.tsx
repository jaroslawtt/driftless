"use client";
import { useRouter } from "next/navigation";
import { type FC, useEffect, useRef } from "react";
import { LAST_USER_WRITE_TIMEOUT } from "~/_pages/(auth)/libs/constants/constants";
import { Spinner } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getSafeNextPath, settleWithin } from "~/libs/helpers/helpers";
import { writeLastUser } from "~/libs/packages/local-copies/local-copies";
import { recordSessionMarker } from "~/libs/packages/offline-snapshots/offline-snapshots";

type Properties = {
  userId: string;
  email: string;
  next: null | string;
};

// What the sign-in form does after its action, for a sign-in that never went
// through the form (ADR-0026, decision 11): `lastUser` written over any
// earlier user (the error page's Sign out names it), then the copy of the
// session marker the callback's cookie `session-expires` stands for
// (ADR-0023, decision 5), each bounded so a store that never answers does not
// hold the navigation, then on to the return path.
const AuthCompleteClient: FC<Properties> = ({ userId, email, next }) => {
  const router = useRouter();
  const hasStarted = useRef(false);

  useEffect(() => {
    // Strict Mode runs an effect twice in development; once is enough.
    if (hasStarted.current) {
      return;
    }

    hasStarted.current = true;

    void (async (): Promise<void> => {
      await settleWithin(
        writeLastUser({ userId, email }),
        LAST_USER_WRITE_TIMEOUT,
      );
      await settleWithin(recordSessionMarker(userId), LAST_USER_WRITE_TIMEOUT);
      // Checked again where it is used: a prop is only as safe as its caller.
      router.replace(getSafeNextPath(next) ?? AppRoute.ROOT);
    })();
  }, [userId, email, next, router]);

  // The spinner is itself a `role="status"` named "Loading".
  return (
    <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <Spinner />
      <p>Signing you in…</p>
    </div>
  );
};

export { AuthCompleteClient };
