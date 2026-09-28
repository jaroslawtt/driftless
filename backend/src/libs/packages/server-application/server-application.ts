import { ServerApplication } from "./server-application.package";
import { ApiPath } from "~/libs/enums/enums";
import { config } from "~/libs/packages/config/config";
import { authController } from "~/packages/auth/auth";
import {
  documentSharingController,
  shareLinkController,
} from "~/packages/document-sharing/document-sharing";
import { documentController } from "~/packages/documents/documents";

const serverApp = new ServerApplication({
  controllers: {
    [ApiPath.AUTH]: authController,
    // The owner's sharing routes live under /documents/:id/… (ADR-0008).
    [ApiPath.DOCUMENTS]: [documentController, documentSharingController],
    [ApiPath.SHARE_LINKS]: shareLinkController,
  },
  port: config.app.port,
});

export { serverApp };
