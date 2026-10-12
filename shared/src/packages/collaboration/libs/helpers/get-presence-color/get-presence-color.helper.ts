import {
  PRESENCE_COLORS,
  type PresenceColor,
} from "../../constants/presence-colors.constant";

// FNV-1a, 32 bits: the same user gets the same colour in every room, on
// the server and in the browser, without storing it (ADR-0010, decision
// 14). Two people may share a colour; their names tell them apart.
const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

const getPresenceColor = (userId: string): PresenceColor => {
  let hash = FNV_OFFSET;

  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }

  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length] ?? "blue";
};

export { getPresenceColor };
