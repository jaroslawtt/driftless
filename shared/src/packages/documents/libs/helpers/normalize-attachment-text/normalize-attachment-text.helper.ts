import { DocumentValidationRule } from "../../enums/enums";

const CONTROL_CHARACTERS = /\p{Cc}/gu;

// The text of an attachment node's hint, brought within what the content
// schema accepts: no control characters or malformed UTF-16 (the schema
// refuses both), NFC. The sanitizer and the editor's parseHTML both use it,
// so a pasted value and a stored one follow one rule.
const toStorableText = (value: string): string => {
  return value.replace(CONTROL_CHARACTERS, "").toWellFormed().normalize("NFC");
};

// At most ATTACHMENT_ALT_MAX_LENGTH code points.
const normalizeAttachmentAlt = (value: string | undefined): string => {
  return Array.from(toStorableText(value ?? ""))
    .slice(0, DocumentValidationRule.ATTACHMENT_ALT_MAX_LENGTH)
    .join("");
};

// At most ATTACHMENT_NAME_MAX_BYTES UTF-8 bytes, cut on a code point.
const normalizeAttachmentName = (value: string | undefined): string => {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;

  for (const point of toStorableText(value ?? "")) {
    bytes += encoder.encode(point).length;

    if (bytes > DocumentValidationRule.ATTACHMENT_NAME_MAX_BYTES) {
      break;
    }

    result += point;
  }

  return result;
};

// A whole number from 0 to ATTACHMENT_SIZE_MAX; anything else is 0.
const normalizeAttachmentSize = (value: number): number => {
  return Number.isSafeInteger(value) && value >= 0
    ? Math.min(value, DocumentValidationRule.ATTACHMENT_SIZE_MAX)
    : 0;
};

export {
  normalizeAttachmentAlt,
  normalizeAttachmentName,
  normalizeAttachmentSize,
};
