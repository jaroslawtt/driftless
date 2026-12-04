const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

// Writes a view setting of the Documents screen into a cookie, in the
// browser (ADR-0012, decision 7): the page reads it on the server and draws
// the list with it. A setting with no secret, so client code writes it and
// it is not httpOnly. A year long, for the whole site; Secure everywhere but
// development, where the app runs on plain http://localhost, as the session
// cookie. The value is encoded (a comma becomes `%2C`, as a cookie value may
// not hold one); Next's `cookies()` decodes it.
const setDocumentsCookie = (name: string, value: string): void => {
  const attributes = [
    "Path=/",
    `Max-Age=${String(MAX_AGE_SECONDS)}`,
    "SameSite=Lax",
    ...(process.env.NODE_ENV === "development" ? [] : ["Secure"]),
  ];

  document.cookie = [
    `${name}=${encodeURIComponent(value)}`,
    ...attributes,
  ].join("; ");
};

export { setDocumentsCookie };
