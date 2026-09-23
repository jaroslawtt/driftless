import { ServerApplication } from "./server-application.package";
import { ApiPath } from "~/libs/enums/enums";
import { config } from "~/libs/packages/config/config";
import { authController } from "~/packages/auth/auth";

const serverApp = new ServerApplication({
  controllers: {
    [ApiPath.AUTH]: authController,
  },
  port: config.app.port,
});

export { serverApp };
