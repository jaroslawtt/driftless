import { AttachmentLimit } from "@shared/index";
import { serverApp } from "~/libs/packages/server-application/server-application";
import {
  collaborationRooms,
  collaborationWebsocket,
} from "~/packages/collaboration/collaboration";
import {
  attachmentSweeper,
  startAttachmentSweeper,
} from "~/packages/document-attachments/document-attachments";
import {
  documentTrashPurger,
  startTrashPurger,
} from "~/packages/documents/documents";
import {
  notificationPurger,
  startNotificationPurger,
} from "~/packages/notifications/notifications";

// Rooms hold changes the database has not got yet (up to 10 s of typing):
// on SIGTERM, and on SIGINT (Ctrl+C of the dev server), the registry stops
// taking connections (the upgrade route answers 503), then every room is
// written and its connections closed with 1012 before the process exits
// (ADR-0010, decision 5). A write that hangs does not keep the process
// alive past SHUTDOWN_TIMEOUT.
const SHUTDOWN_TIMEOUT = 10_000;

const shutDown = (): void => {
  documentTrashPurger.stop();
  notificationPurger.stop();
  attachmentSweeper.stop();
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

// The purge of documents 30 days in Trash (ADR-0011, decision 7): at once,
// then hourly. `bun --hot` keeps globalThis but evaluates the modules
// again, and the purger of the previous evaluation keeps its timer: the
// new one stops it and takes its schedule, so a reload adds no run.
const TRASH_PURGER_KEY = Symbol.for("driftless.documentTrashPurger");

startTrashPurger({
  previous: Reflect.get(globalThis, TRASH_PURGER_KEY),
  purger: documentTrashPurger,
});
Reflect.set(globalThis, TRASH_PURGER_KEY, documentTrashPurger);

// The retention purge of notifications (ADR-0021, decision 9), on the same
// footing: at once, then hourly, and a `bun --hot` reload takes the schedule
// of the previous evaluation's purger.
const NOTIFICATION_PURGER_KEY = Symbol.for("driftless.notificationPurger");

startNotificationPurger({
  previous: Reflect.get(globalThis, NOTIFICATION_PURGER_KEY),
  purger: notificationPurger,
});
Reflect.set(globalThis, NOTIFICATION_PURGER_KEY, notificationPurger);

// The sweeper of unreferenced attachments and orphan files (ADR-0022,
// decision 6), on the same footing as the purgers above.
const ATTACHMENT_SWEEPER_KEY = Symbol.for("driftless.attachmentSweeper");

startAttachmentSweeper({
  previous: Reflect.get(globalThis, ATTACHMENT_SWEEPER_KEY),
  sweeper: attachmentSweeper,
});
Reflect.set(globalThis, ATTACHMENT_SWEEPER_KEY, attachmentSweeper);

// Bun.serve reads `websocket` next to `fetch`: the collaboration route
// upgrades through the server Bun passes to `fetch` (ADR-0010, decision 2).
export default {
  fetch: serverApp.app.fetch,
  port: serverApp.port,
  // Bun's default is 128 MiB. The largest body any route takes is a file
  // (ADR-0022, decision 8); the megabyte of slack lets a file just over the
  // limit reach the route, which answers 413 `file-too-large` with its code.
  maxRequestBodySize: AttachmentLimit.FILE_MAX_BYTES + 1024 * 1024,
  websocket: collaborationWebsocket,
};
