// The pictures an avatar may be, found by their first bytes (ADR-0024,
// decision 9). No GIF: it may be animated.
const ACCOUNT_AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

type AccountAvatarType = (typeof ACCOUNT_AVATAR_TYPES)[number];

export { ACCOUNT_AVATAR_TYPES, type AccountAvatarType };
