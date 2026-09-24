// Three avatar fills from the design: near-black, mid grey and light grey.
// The design picks one per avatar, not per person (Ivan is light grey on a
// pinned card and mid grey in the recent list), so each avatar carries its own.
const AvatarTone = {
  DARK: "dark",
  MEDIUM: "medium",
  LIGHT: "light",
} as const;

export { AvatarTone };
