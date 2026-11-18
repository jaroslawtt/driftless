import { type FC } from "react";
import { AccountSettings, SettingsNav } from "./libs/components/components";
import { type SessionsList } from "./libs/types/types";
import { AppSidebar } from "~/libs/components/components";
import { getCurrentUser } from "~/packages/users/api/api";
import {
  accountSessionsListAction,
  userSessionAction,
  userSignOutAction,
} from "~/packages/users/users";

// /settings (ADR-0024; ticket account/04): the signed-in user's own account,
// behind sign-in (APP_ROUTE_ACCESS), reached from "Settings" in the user
// menu. The sessions are read here, so the list is in the HTML; a failed read
// is drawn as such and the section offers to read again. A 401 of either
// read goes to /session-expired with this page as `next`.
const SettingsPage: FC = async () => {
  const [user, sessions] = await Promise.all([
    getCurrentUser(),
    accountSessionsListAction(),
  ]);
  const initialSessions: SessionsList =
    sessions.status === "success"
      ? {
          status: "loaded",
          items: sessions.data.items,
          readAt: new Date().toISOString(),
        }
      : { status: "error" };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <AppSidebar
        userId={user.id}
        fullName={user.fullName}
        email={user.email}
        avatarVersion={user.avatarVersion ?? null}
        signOutAction={userSignOutAction}
        sessionUserAction={userSessionAction}
      >
        <SettingsNav />
      </AppSidebar>
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        <div className="flex w-full max-w-[640px] flex-col gap-8">
          <h1 className="text-[22px] font-semibold tracking-[-0.01em]">
            Settings
          </h1>
          <AccountSettings
            avatarVersion={user.avatarVersion ?? null}
            email={user.email}
            fullName={user.fullName}
            initialSessions={initialSessions}
            userId={user.id}
          />
        </div>
      </main>
    </div>
  );
};

export { SettingsPage };
