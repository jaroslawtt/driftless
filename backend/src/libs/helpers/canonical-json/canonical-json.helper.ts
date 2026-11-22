import { createHash } from "node:crypto";

// A value JSON cannot write (undefined, a function, a symbol).
class CanonicalJsonError extends Error {
  public constructor() {
    super("Value has no JSON form");
    this.name = "CanonicalJsonError";
  }
}

// JSON object keys use UTF-16 code-unit ordering; arrays retain their order.
// Only schema-validated JSON values enter this function. The one form behind
// every content hash: history versions (ADR-0017) and publications (ADR-0029).
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }

  if (value !== null && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => JSON.stringify(key) + ":" + canonicalJson(item))
        .join(",") +
      "}"
    );
  }

  const serialized = JSON.stringify(value);

  if (serialized === undefined) {
    throw new CanonicalJsonError();
  }

  return serialized;
};

// SHA-256 (hex) of the canonical JSON.
const hashCanonicalJson = (canonical: string): string =>
  createHash("sha256").update(canonical, "utf8").digest("hex");

export { CanonicalJsonError, canonicalJson, hashCanonicalJson };
