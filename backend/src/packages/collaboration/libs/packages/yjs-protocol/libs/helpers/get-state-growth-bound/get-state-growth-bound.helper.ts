// Bytes of Y.encodeStateAsUpdate one byte of an applied update can add at
// most (ticket collaboration-debt/04). Worked out from Yjs's v1 encoding:
// a deletion range costs the update at least 2 bytes (clock and length) and
// splits at most two structs, at its ends; a struct costs it at least 4
// (info, origin, content) and splits at most two, at its origin and right
// origin. A split adds one struct of at most 26 bytes (info, origin and
// right origin of 5 + 5 bytes each, a length) and one deletion range of at
// most 10; a struct or range of a client the state lacked adds that
// client's header, at most 15. So a range adds at most 2 × 36 + 10 + 15 =
// 97 bytes per 2 of the update, a struct 2 × 36 + 15 + its own bytes per 4:
// under 49 per byte. Deleting content never grows a struct (a deleted
// string keeps only its length). 64 leaves a margin over that; the room
// measures exactly whenever the sum of these bounds could pass the limit.
const STATE_GROWTH_PER_UPDATE_BYTE = 64;

// Headers of the update itself (client and range counts), counted once.
const STATE_GROWTH_PER_UPDATE = 128;

// The most an update of `updateBytes` bytes can grow a document's encoded
// state.
const getStateGrowthBound = (updateBytes: number): number => {
  return STATE_GROWTH_PER_UPDATE + STATE_GROWTH_PER_UPDATE_BYTE * updateBytes;
};

export { getStateGrowthBound };
