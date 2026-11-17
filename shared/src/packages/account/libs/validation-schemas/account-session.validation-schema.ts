import { z } from "zod";
import { AccountRule } from "../enums/enums";

// One of the caller's sessions in GET /account/sessions (ADR-0024, decisions
// 6 and 8): its id and whether it is the session of the request, never the
// token's hash. `userAgent` is what the browser said when the session began,
// a hint and no proof; null for a session from before the column or one with
// none. `lastUsedAt` is the session's start until it is first used later.
const accountSession = z.strictObject({
  id: z.uuid(),
  // The limit counts code points; zod counts UTF-16 units, two at most each.
  userAgent: z
    .string()
    .max(AccountRule.USER_AGENT_MAX_LENGTH * 2)
    .nullable(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  isCurrent: z.boolean(),
});

// Unexpired sessions only: the current one first, then by last use, newest
// first.
const accountSessionsResponse = z.strictObject({
  items: z.array(accountSession),
});

// POST /account/sessions/revoke-others: how many other sessions ended.
const accountSessionsRevokeOthersResponse = z.strictObject({
  revoked: z.number().int().nonnegative(),
});

export {
  accountSession,
  accountSessionsResponse,
  accountSessionsRevokeOthersResponse,
};
