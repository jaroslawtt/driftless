import { AttachmentLimit, cleanFileName } from "@shared/index";

// The name an upload is stored under (ADR-0022, decision 7): the header
// value is percent-encoded UTF-8. The name is only ever shown, never used as
// a path. `null` means "invalid-name". The cleaning itself is shared with the
// names of export files (`cleanFileName`).
const sanitizeAttachmentName = (
  header: null | string | undefined,
): null | string => {
  if (header === null || header === undefined) return null;

  let decoded: string;

  try {
    decoded = decodeURIComponent(header);
  } catch {
    return null;
  }

  return cleanFileName({
    value: decoded,
    maxBytes: AttachmentLimit.NAME_MAX_BYTES,
  });
};

export { sanitizeAttachmentName };
