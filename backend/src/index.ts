import { serverApp } from "~/libs/packages/server-application/server-application";

export default {
  fetch: serverApp.app.fetch,
  port: serverApp.port,
};
