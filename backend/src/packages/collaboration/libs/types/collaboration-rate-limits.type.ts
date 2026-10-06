type Bucket = {
  // The most one connection may send at once.
  capacity: number;
  // Sustained, per second.
  rate: number;
};

// What one connection may send (ADR-0010, «Уточнение 2026-10-06»): every
// change costs the room a check of the whole document, so a connection
// past either bucket is closed with RATE_LIMITED.
type CollaborationRateLimits = {
  bytes: Bucket;
  messages: Bucket;
};

export { type CollaborationRateLimits };
