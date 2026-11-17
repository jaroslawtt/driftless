"use client";
import { type FC, useCallback, useRef, useState } from "react";
import { type SessionsList } from "../../types/types";
import { PasswordSection } from "../password-section/password-section";
import { SessionsSection } from "../sessions-section/sessions-section";
import { accountSessionsListAction } from "~/packages/users/users";

type Properties = {
  // The sessions as the server read them for this page.
  initialSessions: SessionsList;
};

// The sections of /settings (ADR-0024): Password and Sessions; tickets 05-07
// add the name and email, the deletion and the avatar. A password change ends
// the other sessions, so it reads the list again. Only the newest read's
// answer is drawn: an older one that comes back later is dropped.
const AccountSettings: FC<Properties> = ({ initialSessions }) => {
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
      <PasswordSection
        onPasswordChanged={() => {
          void reloadSessions();
        }}
      />
      <SessionsSection list={sessions} onReload={reloadSessions} />
    </div>
  );
};

export { AccountSettings };
