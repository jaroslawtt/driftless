import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string): Buffer => {
  return createHash("sha256").update(value).digest();
};

// The state the browser came back with against the one the flow cookie holds,
// without leaking where they differ: both are hashed to one length first.
const isSameState = (received: string, expected: string): boolean => {
  return timingSafeEqual(digest(received), digest(expected));
};

export { isSameState };
