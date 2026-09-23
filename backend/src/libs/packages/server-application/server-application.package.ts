import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";

type Controller = {
  routes: Hono;
};

type Constructor = {
  controllers: Record<(typeof ApiPath)[keyof typeof ApiPath], Controller>;
  port: number;
};

class ServerApplication {
  public readonly app = new Hono();

  public readonly port: number;

  public constructor({ controllers, port }: Constructor) {
    this.port = port;

    for (const [path, controller] of Object.entries(controllers)) {
      this.app.route(path, controller.routes);
    }

    // Controllers set no handler of their own, so errors from every mounted
    // route land here. An HttpError is meant for the client; anything else
    // keeps Hono's default answer: Hono's own HTTPException as it built it,
    // the rest logged and turned into a bare 500 with no details.
    this.app.onError((error, context) => {
      if (error instanceof HttpError) {
        return context.json({ message: error.message }, error.status);
      }

      if (error instanceof HTTPException) {
        return error.getResponse();
      }

      console.error(error);

      return context.text(
        "Internal Server Error",
        HttpCode.INTERNAL_SERVER_ERROR,
      );
    });
  }
}

export { ServerApplication };
