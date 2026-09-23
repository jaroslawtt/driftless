import { type FC } from "react";
import { SignOutButton } from "./libs/components/components";
import { getCurrentUser } from "~/packages/users/api/api";
import { userSignOutAction } from "~/packages/users/users";

// The first page behind sign-in. It awaits the user before rendering anything
// instead of streaming a shell with a Suspense boundary: the call is what
// decides whether the visitor may see the page at all, and a redirect raised
// before the first byte is a real HTTP redirect, while one raised inside a
// streamed boundary is left to client-side code.
const HomePage: FC = async () => {
  const user = await getCurrentUser();

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Welcome, {user.fullName}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Signed in as {user.email}
        </p>
      </div>
      <form action={userSignOutAction}>
        <SignOutButton />
      </form>
    </main>
  );
};

export { HomePage };
