// "2026-11-22 10:30 UTC" from an ISO instant. UTC like every label of the
// app: the server draws the text without knowing the reader's time zone.
const formatUtcDateTime = (iso: string): string => {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
};

export { formatUtcDateTime };
