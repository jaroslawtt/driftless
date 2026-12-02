"use client";
import { useRouter } from "next/navigation";
import { type FC, useCallback, useMemo, useRef, useState } from "react";
import { SettingsCardId } from "../../constants/constants";
import {
  type GoogleSettings,
  type PublicationsSettings,
  type SessionsList,
} from "../../types/types";
import { AppearanceSection } from "../appearance-section/appearance-section";
import { ConnectedAccountsSection } from "../connected-accounts-section/connected-accounts-section";
import { DeleteAccountSection } from "../delete-account-section/delete-account-section";
import { EmailSection } from "../email-section/email-section";
import { ExportSection } from "../export-section/export-section";
import { OfflineSection } from "../offline-section/offline-section";
import { PasswordSection } from "../password-section/password-section";
import { PasswordSetupSection } from "../password-setup-section/password-setup-section";
import { ProfileSection } from "../profile-section/profile-section";
import { PublishedPagesSection } from "../published-pages-section/published-pages-section";
import { SessionsSection } from "../sessions-section/sessions-section";
import { SettingsCard } from "../settings-card/settings-card";
import { SettingsToc } from "../settings-toc/settings-toc";
import { accountSessionsListAction } from "~/packages/users/users";

type Properties = {
  // The version of the user's avatar as the server read it, null without one.
  avatarVersion: null | number;
  // The account as the server read it for this page.
  email: string;
  fullName: string;
  // Google as the server read it for this page (ADR-0026).
  google: GoogleSettings;
  // The page's `?google=` value (the return of the link flow) and the address
  // of its pending link, null when there is none.
  googleReturn: { pendingEmail: null | string; status: null | string };
  // The sessions as the server read them for this page.
  initialSessions: SessionsList;
  // The published pages as the server read them (ADR-0029); `off` draws no
  // section.
  publications: PublicationsSettings;
  // The account's id: what this browser erases after a deletion, and whose
  // "Make available offline" flag the Offline card reads and writes.
  userId: string;
};

// The cards of /settings (ADR-0024), each a region with its rows, and the
// table of contents beside them (wide screens only): Profile (photo and name,
// ticket 07), Sign-in (Email, Password or "Set a password" for an account
// with none, and Google: ADR-0026, only with Google on), Sessions, Published
// pages (ADR-0029, only with web publishing on), Appearance, Offline ("Make
// available offline", ADR-0023), Data (Export all documents) and Delete account (a red-framed card with no header). A
// change of the avatar, the name or the email shows the server's answer here and refreshes the page,
// so the sidebar's user menu draws the new picture, name and email (and, mounted
// again with them, writes the email into `meta.lastUser`). A password change
// ends the other sessions, so it reads the list again. Only the newest
// read's answer is drawn: an older one that comes back later is dropped.
const AccountSettings: FC<Properties> = ({
  avatarVersion: initialAvatarVersion,
  email,
  fullName,
  google,
  googleReturn,
  initialSessions,
  publications,
  userId,
}) => {
  const router = useRouter();
  const [account, setAccount] = useState({ email, fullName });
  const [avatarVersion, setAvatarVersion] = useState(initialAvatarVersion);
  const [sessions, setSessions] = useState(initialSessions);
  const [hasPassword, setHasPassword] = useState(
    google.status === "off" || google.hasPassword,
  );
  const readRef = useRef(0);
  const isPublishingOn = publications.status !== "off";
  const tocEntries = useMemo(
    () => [
      { id: SettingsCardId.PROFILE, label: "Profile" },
      { id: SettingsCardId.SIGN_IN, label: "Sign-in" },
      { id: SettingsCardId.SESSIONS, label: "Sessions" },
      ...(isPublishingOn
        ? [{ id: SettingsCardId.PUBLISHED_PAGES, label: "Published pages" }]
        : []),
      { id: SettingsCardId.APPEARANCE, label: "Appearance" },
      { id: SettingsCardId.OFFLINE, label: "Offline" },
      { id: SettingsCardId.DATA, label: "Data" },
      { id: SettingsCardId.DANGER_ZONE, label: "Delete account" },
    ],
    [isPublishingOn],
  );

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
    <div className="flex items-start gap-12">
      <div className="flex w-full max-w-[680px] min-w-0 flex-col gap-6">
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
        <SettingsCard
          id={SettingsCardId.SIGN_IN}
          title="Sign-in"
          description="How you sign in to your account."
        >
          <EmailSection
            email={account.email}
            hasPassword={hasPassword}
            onChanged={(user) => {
              setAccount({ email: user.email, fullName: user.fullName });
              router.refresh();
            }}
          />
          {hasPassword ? (
            <PasswordSection
              onPasswordChanged={() => {
                void reloadSessions();
              }}
            />
          ) : (
            <PasswordSetupSection
              onAlreadySet={() => {
                setHasPassword(true);
              }}
            />
          )}
          {google.status === "on" && (
            <ConnectedAccountsSection
              hasPassword={google.hasPassword}
              identity={google.identity}
              pendingEmail={googleReturn.pendingEmail}
              returnStatus={googleReturn.status}
              onChanged={(change) => {
                if (change === "disconnected") {
                  void reloadSessions();
                }

                router.refresh();
              }}
            />
          )}
        </SettingsCard>
        <SessionsSection list={sessions} onReload={reloadSessions} />
        {publications.status !== "off" && (
          <PublishedPagesSection initial={publications} />
        )}
        <AppearanceSection />
        <OfflineSection userId={userId} />
        <SettingsCard
          id={SettingsCardId.DATA}
          title="Data"
          description="Take a copy of your documents with you."
        >
          <ExportSection />
        </SettingsCard>
        <SettingsCard
          id={SettingsCardId.DANGER_ZONE}
          title="Account deletion"
          tone="danger"
        >
          <DeleteAccountSection
            email={account.email}
            hasPassword={hasPassword}
            userId={userId}
          />
        </SettingsCard>
      </div>
      <aside className="sticky top-7 hidden w-44 shrink-0 min-[1100px]:block">
        <SettingsToc entries={tocEntries} />
      </aside>
    </div>
  );
};

export { AccountSettings };
