import { type AccountPublicationsResponseDto } from "@shared/index";

// What /settings knows of the owner's published pages, read on the server
// (ADR-0029): `off` when web publishing is off (the backend answers 404: the
// section is not drawn), `error` for a read that failed, else the list.
type PublicationsSettings =
  | { status: "error" }
  | { status: "off" }
  | { status: "on"; items: AccountPublicationsResponseDto["items"] };

export { type PublicationsSettings };
