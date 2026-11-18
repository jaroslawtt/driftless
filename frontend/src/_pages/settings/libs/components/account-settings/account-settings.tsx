"use client";
import { useRouter } from "next/navigation";
import { type FC, useCallback, useRef, useState } from "react";
import { type SessionsList } from "../../types/types";
import { DeleteAccountSection } from "../delete-account-section/delete-account-section";
import { EmailSection } from "../email-section/email-section";
import { ExportSection } from "../export-section/export-section";
import { PasswordSection } from "../password-section/password-section";
import { ProfileSection } from "../profile-section/profile-section";
import { SessionsSection } from "../sessions-section/sessions-section";
import { accountSessionsListAction } from "~/packages/users/users";

type Properties = {
  // The version of the user's avatar as the server read it, null without one.
  avatarVersion: null | number;
  // The account as the server read it for this page.
  email: string;
  fullName: string;
  // The sessions as the server read them for this page.
  initialSessions: SessionsList;
  // The account's id: what this browser erases after a deletion.
  userId: string;
};

// The sections of /settings (ADR-0024): Profile, Email, Password, Sessions
// Export all documents and Delete account; the Profile section holds the avatar (ticket 07). A
// change of the avatar, the name or the email shows the server's answer here and refreshes the page,
// so the sidebar's user menu draws the new picture, name and email (and, mounted
// again with them, writes the email into `meta.lastUser`). A password change
// ends the other sessions, so it reads the list again. Only the newest
// read's answer is drawn: an older one that comes back later is dropped.
const AccountSettings: FC<Properties> = ({
  avatarVersion: initialAvatarVersion,
  email,
  fullName,
  initialSessions,
  userId,
}) => {
  const router = useRouter();
  const [account, setAccount] = useState({ email, fullName });
  const [avatarVersion, setAvatarVersion] = useState(initialAvatarVersion);
  const [sessions, setSessions] = useState(initialSessions);
  const readRef = useRef(0);

  const reloadSessions = useCallback(async (): Promise<void> => {
    readRef.current += 1;

    const read = readRef.current;
    const result = await accountSessionsListAction().catch(() => null);

    if (read !== readRef.current) {
      return;
    }

    setSessions(
      result?.status === "success"
        ? {
            status: "loaded",
            items: result.data.items,
            readAt: new Date().toISOString(),
          }
        : { status: "error" },
    );
  }, []);

  return (
    <div className="flex flex-col gap-10">
      <ProfileSection
        userId={userId}
        avatarVersion={avatarVersion}
        onAvatarChanged={(version) => {
          setAvatarVersion(version);
          router.refresh();
        }}
        fullName={account.fullName}
        onChanged={(user) => {
          setAccount({ email: user.email, fullName: user.fullName });
          router.refresh();
        }}
      />
      <EmailSection
        email={account.email}
        onChanged={(user) => {
          setAccount({ email: user.email, fullName: user.fullName });
          router.refresh();
        }}
      />
      <PasswordSection
        onPasswordChanged={() => {
          void reloadSessions();
        }}
      />
      <SessionsSection list={sessions} onReload={reloadSessions} />
      <ExportSection />
      <DeleteAccountSection email={account.email} userId={userId} />
    </div>
  );
};

export { AccountSettings };
