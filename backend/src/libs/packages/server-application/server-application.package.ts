import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { toSafeLogEntry } from "~/libs/helpers/helpers";

type Controller = {
  routes: Hono;
};

type Constructor = {
  // One controller per path, or several that share it: their route tables
  // are mounted one after another under the same prefix.
  controllers: Record<
    (typeof ApiPath)[keyof typeof ApiPath],
    Controller | readonly Controller[]
  >;
  port: number;
};

class ServerApplication {
  public readonly app = new Hono();

  public readonly port: number;

  public constructor({ controllers, port }: Constructor) {
    this.port = port;

    for (const [path, mounted] of Object.entries(controllers)) {
      for (const controller of [mounted].flat()) {
        this.app.route(path, controller.routes);
      }
    }

    // Controllers set no handler of their own, so errors from every mounted
    // route land here. An HttpError is meant for the client; anything else
    // gets Hono's default status: an HTTPException passes through with its own
    // status and body, the rest becomes a bare 500 with no details. The log
    // line carries only toSafeLogEntry(error): a query error's message and
    // params hold the row being written (email, password hash).
    this.app.onError((error, context) => {
      if (error instanceof HttpError) {
        return context.json(
          { message: error.message },
          error.status,
          error.headers,
        );
      }

      if (error instanceof HTTPException) {
        return error.getResponse();
      }

      console.error("Unhandled error", toSafeLogEntry(error));

      return context.text(
        "Internal Server Error",
        HttpCode.INTERNAL_SERVER_ERROR,
      );
    });
  }
}

export { ServerApplication };
