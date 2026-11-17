import { type AccountSessionDto } from "@shared/index";

// The Sessions section's list as last read: the server's items with the
// moment they were read, which the "… ago" labels count from (the server's
// moment on the first render, so the browser draws the same text), or a read
// that failed.
type SessionsList =
  | { status: "error" }
  | { status: "loaded"; items: AccountSessionDto[]; readAt: string };

export { type SessionsList };
