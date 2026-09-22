import { Hono } from "hono";
import { ApiPath } from "~/libs/enums/enums";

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
  }
}

export { ServerApplication };
