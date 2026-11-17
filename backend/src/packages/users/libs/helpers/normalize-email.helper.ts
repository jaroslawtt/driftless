// The one rule an email is normalized by (ADR-0005: stored lowercased,
// unique by index). The repository applies it to every read and write of
// users.email; the rate limiters key an email by it (ADR-0024, decision 7).
const normalizeEmail = (email: string): string => {
  return email.trim().toLowerCase();
};

export { normalizeEmail };
