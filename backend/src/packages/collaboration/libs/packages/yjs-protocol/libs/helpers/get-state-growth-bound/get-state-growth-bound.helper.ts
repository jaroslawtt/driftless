// The most one change can grow Y.encodeStateAsUpdate of a document (ticket
// collaboration-debt/04; corrected after the review of PR #49). Charged on
// two counts: the bytes of the update (and of the room's repair), and the
// delete ranges the change's transactions really made
// (`transaction.deleteSet` after Yjs merged it, the recursive deletion of a
// type's descendants included). The update's bytes alone are no bound: a
// 6-byte update deleting a paragraph deletes every descendant, and each
// one that does not border another deleted struct of its client becomes a
// delete range of its own.
//
// Line numbers are of yjs 13.6.33 `src/` and lib0 0.2.119.
//
// Widths. Every integer in the v1 encoding is a lib0 varuint
// (`encoding.js:260-266`), at most 8 bytes for any number below 2^53, which
// is all a client id, clock or length can be once decoded.
//
// State encoding. Structs per client: count, client, first clock (header,
// `utils/encoding.js:57-71`), then each struct. An Item is info, origin,
// right origin (each a client and a clock), parent only when it has
// neither, and its content (`structs/Item.js:655-690`); a GC struct is info
// and length (`structs/GC.js:47-50`). The delete set is the client count,
// then per client: client, range count, and per range clock and length
// (`utils/DeleteSet.js:222-239`, DSEncoderV1 `utils/UpdateEncoder.js:24-33`),
// built from maximal runs of deleted structs (`DeleteSet.js:188-213`).
//
// What one change can add:
// 1. A struct of the update: its own bytes, as in the update (Yjs writes it
//    the same way), at most two splits of the structs its origin and right
//    origin point into, and a client header of at most 24 bytes. A split
//    adds one Item: info, origin and right origin (8 + 8 bytes each), a
//    content length (8), and up to 2 bytes where a string is cut inside a
//    surrogate pair: at most 43, counted as 48. An Item that can split
//    anything costs the update at least 4 bytes (info, a client and a
//    clock, a content byte); a client header at least 3. So at most
//    (2 × 48) / 4 + 1 = 25 per byte, headers 8 per byte. An Item whose
//    parent is missing or already collected is integrated as a GC struct
//    instead (`structs/Item.js:529-531`): that adds a delete run to the
//    state outside `transaction.deleteSet`, at most 34 bytes for an Item of
//    at least 4, so under 9 per byte more — within the same per-byte charge.
// 2. A GC struct of the update (at least 2 bytes): itself, as in the
//    update, and one delete range in the state (below, at most 34): 17 per
//    byte.
// 3. A delete range of the update (at least 2 bytes: clock and length)
//    splits at most two structs, at its ends (`DeleteSet.js` readAndApply-
//    DeleteSet): 2 × 48 / 2 = 48 per byte. The structs it deletes are
//    whole and count under 4.
// 4. Each delete range the transactions made (`transaction.deleteSet`):
//    one contiguous run of newly deleted clocks, so at most one new
//    maximal run in the state's delete set: clock and length (16), and when
//    the client is new to the delete set its client and range count (16),
//    plus at most one byte of growth in a range count and in the client
//    count: at most 34, counted as 48. Deletion splits nothing beyond 3:
//    a type's descendants are deleted whole (`structs/ContentType.js:105-
//    125`), as are the structs the update's ranges cover.
// 5. Deleting never grows a struct. With gc on, a deleted Item keeps
//    ContentDeleted, its length (`Item.js:634-644`), and a deleted type's
//    descendants become GC structs (`ContentType.js:133-147`), info and
//    length. Every content writes at least the varuint of its length (a
//    string its UTF-8 size, never below its UTF-16 length; a type, format,
//    embed, binary or subdocument, of length 1, at least 1 byte; any and
//    JSON a count and a value per unit), and an Item at least its info
//    byte, so neither replacement is longer than what it replaces. Structs
//    already deleted inside a deleted type turn into GC structs the same
//    way, and their clocks were in the delete set already.
// 6. The two top-level counts (struct clients, delete set clients): at
//    most 16 bytes together, inside the constant.
//
// So 49 per byte of update covers 1–3 and 48 per delete range covers 4; 64
// per byte leaves a margin. A plain keystroke or backspace is a few dozen
// bytes and at most a couple of ranges: about 2 KB. The room measures the
// state exactly whenever the sum of these bounds could pass its limit, so
// no state past maxStateBytes is accepted.
const STATE_GROWTH_PER_UPDATE_BYTE = 64;

const STATE_GROWTH_PER_DELETED_RANGE = 48;

const STATE_GROWTH_PER_CHANGE = 128;

const getStateGrowthBound = ({
  deletedRanges,
  updateBytes,
}: {
  deletedRanges: number;
  updateBytes: number;
}): number => {
  return (
    STATE_GROWTH_PER_CHANGE +
    STATE_GROWTH_PER_UPDATE_BYTE * updateBytes +
    STATE_GROWTH_PER_DELETED_RANGE * deletedRanges
  );
};

export { getStateGrowthBound };
