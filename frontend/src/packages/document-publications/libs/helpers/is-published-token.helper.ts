import { DocumentPublicationRule } from "@shared/index";

const TOKEN_PATTERN = new RegExp(
  `^[A-Za-z0-9_-]{${DocumentPublicationRule.TOKEN_LENGTH}}$`,
  "u",
);

// Whether a string has the shape of a page's token (43 base64url characters,
// ADR-0029, decision 4). Checked before any request to the backend: a token
// of another shape never reaches it, so a scanner cannot make it work.
const isPublishedToken = (value: string): boolean => {
  return TOKEN_PATTERN.test(value);
};

export { isPublishedToken };
