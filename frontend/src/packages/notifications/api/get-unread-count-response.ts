import {
  ApiPath,
  NotificationsApiPath,
  notificationUnreadCountValidationSchema,
} from "@shared/index";
import { requestApiWithSessionOrUnauthorized } from "~/libs/packages/session/session";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * The route handler of the unread-count poll (ADR-0021, decision 1 and "Risk
 * for ticket 05"): the browser calls it with `fetch`, never the backend. A
 * server action would be queued behind the user's own actions, and a 401
 * redirect would be followed silently by `fetch`, so the session comes from
 * requestApiWithSessionOrUnauthorized and a missing or rejected one is this
 * handler's own 401 `{ status: "unauthorized" }`, no redirect: the poll's
 * client stops and goes to /session-expired itself. A 429 is passed on with
 * its `Retry-After`; any other failure is a 502 and the client skips the
 * read. The body is only `{ unreadCount }`, checked against the shared schema.
 */
const getUnreadCountResponse = async (): Promise<Response> => {
  const result = await requestApiWithSessionOrUnauthorized(
    `${ApiPath.NOTIFICATIONS}${NotificationsApiPath.UNREAD_COUNT}`,
    { method: "GET" },
  );

  if (result.status === "unauthorized") {
    return Response.json(
      { status: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }

  if (result.status === "error") {
    if (result.statusCode === 429) {
      return Response.json(
        { status: "rate-limited" },
        {
          status: 429,
          headers: {
            ...NO_STORE,
            ...(result.retryAfterSeconds === undefined
              ? {}
              : { "Retry-After": String(result.retryAfterSeconds) }),
          },
        },
      );
    }

    return Response.json(
      { status: "error" },
      { status: 502, headers: NO_STORE },
    );
  }

  const data = notificationUnreadCountValidationSchema.safeParse(result.data);

  return data.success
    ? Response.json(data.data, { headers: NO_STORE })
    : Response.json({ status: "error" }, { status: 502, headers: NO_STORE });
};

export { getUnreadCountResponse };
