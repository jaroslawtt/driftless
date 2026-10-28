// A new draft key, a version 4 UUID. crypto.randomUUID exists only in a
// secure context (https, localhost); on plain http elsewhere (the app
// opened by a LAN address in development) it is missing, and the key is
// built from crypto.getRandomValues, which every context has. A throw here
// would leave the create unfinished and the status at "Saving…" for good.
const createDraftKey = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    const bytes = crypto.getRandomValues(new Uint8Array(16));

    // The version (4) and variant (10xx) bits of RFC 9562.
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

    const hex = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");

    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
  }
};

export { createDraftKey };
