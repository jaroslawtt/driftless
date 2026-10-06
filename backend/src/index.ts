import { serverApp } from "~/libs/packages/server-application/server-application";
import {
  collaborationRooms,
  collaborationWebsocket,
} from "~/packages/collaboration/collaboration";

// Rooms hold changes the database has not got yet (up to 10 s of typing):
// on SIGTERM, and on SIGINT (Ctrl+C of the dev server), the registry stops
// taking connections (the upgrade route answers 503), then every room is
// written and its connections closed with 1012 before the process exits
// (ADR-0010, decision 5). A write that hangs does not keep the process
// alive past SHUTDOWN_TIMEOUT.
const SHUTDOWN_TIMEOUT = 10_000;

const shutDown = (): void => {
  setTimeout(() => {
    process.exit(1);
  }, SHUTDOWN_TIMEOUT).unref();

  void collaborationRooms.shutDown().finally(() => {
    process.exit(0);
  });
};

// `bun --hot` evaluates this module again on every change: the listeners of
// the previous evaluation go, or each reload would add a pair.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.removeAllListeners(signal);
  process.once(signal, shutDown);
}

// Bun.serve reads `websocket` next to `fetch`: the collaboration route
// upgrades through the server Bun passes to `fetch` (ADR-0010, decision 2).
export default {
  fetch: serverApp.app.fetch,
  port: serverApp.port,
  websocket: collaborationWebsocket,
};
