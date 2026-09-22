import { ServerApplication } from "./server-application.package";
import { ApiPath } from "~/libs/enums/enums";
import { authController } from "~/packages/auth/auth";

const DEFAULT_PORT = 3001;

const serverApp = new ServerApplication({
  controllers: {
    [ApiPath.AUTH]: authController,
  },
  port: Number(Bun.env["PORT"] ?? DEFAULT_PORT),
});

export { serverApp };
