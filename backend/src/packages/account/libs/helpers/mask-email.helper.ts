// The new address as the "email changed" mail shows it (ADR-0024, decision
// 3): the first character of the local part, `***` and the domain, so
// `ada@example.com` reads `a***@example.com`. The first character is a code
// point, so an address that starts with an emoji is not cut in half.
const maskEmail = (email: string): string => {
  const at = email.lastIndexOf("@");
  const local = at === -1 ? email : email.slice(0, at);
  const domain = at === -1 ? "" : email.slice(at);
  const [first = ""] = local;

  return `${first}***${domain}`;
};

export { maskEmail };
