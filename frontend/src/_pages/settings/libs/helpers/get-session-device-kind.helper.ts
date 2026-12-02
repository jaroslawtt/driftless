// The systems of a handheld device: an iPad counts with the phones, since a
// tablet's sign-in reads like a phone's in the list and the two icons are
// only a hint.
const HANDHELD_PATTERN = /\b(?:iPhone|iPod|iPad|Android|Mobile)\b/u;

// Which picture the Sessions card draws beside a session: "phone" for a
// handheld system, "laptop" for anything else, an unreadable or missing user
// agent included. Like the device name (`getSessionDevice`) it reads the
// browser's own word, a hint and no proof.
const getSessionDeviceKind = (userAgent: null | string): "laptop" | "phone" => {
  return userAgent !== null && HANDHELD_PATTERN.test(userAgent)
    ? "phone"
    : "laptop";
};

export { getSessionDeviceKind };
