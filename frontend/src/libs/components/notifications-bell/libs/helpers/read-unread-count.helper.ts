import { notificationUnreadCountValidationSchema } from "@shared/index";
import { UNREAD_COUNT_ROUTE } from "../constants/constants";
import { type UnreadCountRead } from "../types/types";

const RETRY_AFTER_PATTERN = /^\d{1,6}$/u;

// One read of the unread count through the route handler (ADR-0021,
// decision 1). Never throws: a lost request is `error`, and the poll skips
// it silently.
const readUnreadCount = async (): Promise<UnreadCountRead> => {
  let response: Response;

  try {
    response = await fetch(UNREAD_COUNT_ROUTE, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    return { status: "error" };
  }

  if (response.status === 401) {
    return { status: "unauthorized" };
  }

  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");

    return {
      status: "rate-limited",
      retryAfterSeconds:
        retryAfter !== null && RETRY_AFTER_PATTERN.test(retryAfter)
          ? Number(retryAfter)
          : null,
    };
  }

  if (!response.ok) {
    return { status: "error" };
  }

  const data = notificationUnreadCountValidationSchema.safeParse(
    await response.json().catch(() => null),
  );

  return data.success
    ? { status: "success", unreadCount: data.data.unreadCount }
    : { status: "error" };
};

export { readUnreadCount };
