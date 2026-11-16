import {
  NotificationLimit,
  NotificationsApiPath,
  notificationListQueryValidationSchema,
  notificationPreferencesUpdateValidationSchema,
} from "@shared/index";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { NotificationError } from "./libs/exceptions/exceptions";
import { type NotificationService } from "./notification.service";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  notificationService: Pick<
    NotificationService,
    | "getPreferences"
    | "list"
    | "markAllRead"
    | "markRead"
    | "unreadCount"
    | "updatePreferences"
  >;
  sessionPlugin: SessionPlugin;
};

// 404 and 429 are the only refusals the service makes; 429 names the
// seconds to the next token (ADR-0021, decision 8).
const mapError = (error: unknown): never => {
  if (!(error instanceof NotificationError)) throw error;

  if (error.code === "rate-limited") {
    throw new HttpError({
      message: error.message,
      status: HttpCode.TOO_MANY_REQUESTS,
      headers: { "Retry-After": String(error.retryAfter) },
      cause: error,
    });
  }

  throw new HttpError({
    message: error.message,
    status: HttpCode.NOT_FOUND,
    cause: error,
  });
};

class NotificationController {
  public routes = new Hono();

  public constructor({
    notificationService: service,
    sessionPlugin,
  }: Constructor) {
    const limit = bodyLimit({
      maxSize: NotificationLimit.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: "Invalid notification payload",
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    this.routes.get(
      NotificationsApiPath.ROOT,
      sessionPlugin,
      async (context) => {
        const queries = context.req.queries();
        const query = notificationListQueryValidationSchema.safeParse(
          context.req.query(),
        );

        if (
          !query.success ||
          Object.values(queries).some((values) => values.length > 1)
        ) {
          return context.json(
            { message: "Invalid list query" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        return context.json(
          await service
            .list({ query: query.data, userId: context.get("user").id })
            .catch(mapError),
        );
      },
    );

    this.routes.get(
      NotificationsApiPath.UNREAD_COUNT,
      sessionPlugin,
      async (context) =>
        context.json(
          await service.unreadCount(context.get("user").id).catch(mapError),
        ),
    );

    this.routes.post(
      NotificationsApiPath.READ_ALL,
      sessionPlugin,
      async (context) => {
        await service.markAllRead(context.get("user").id).catch(mapError);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    this.routes.post(
      NotificationsApiPath.$ID_READ,
      sessionPlugin,
      async (context) => {
        await service
          .markRead({
            id: context.req.param("id"),
            userId: context.get("user").id,
          })
          .catch(mapError);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    this.routes.get(
      NotificationsApiPath.PREFERENCES,
      sessionPlugin,
      async (context) =>
        context.json(await service.getPreferences(context.get("user").id)),
    );

    this.routes.put(
      NotificationsApiPath.PREFERENCES,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = notificationPreferencesUpdateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return context.json(
            { message: "Invalid notification payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        return context.json(
          await service
            .updatePreferences({
              payload: payload.data,
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );
  }
}

export { NotificationController };
