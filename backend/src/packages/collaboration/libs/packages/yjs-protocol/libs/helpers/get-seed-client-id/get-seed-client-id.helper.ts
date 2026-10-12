const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

// The version of how a Y.Doc is built from content: documentContentToYXmlFragment
// (shared) and the room's withTrailingParagraph. Raise it with any change to
// what they produce for the same content. The same id must never name
// different structures: a client holding a Y.Doc built before a deploy
// would otherwise merge it, by id, into one built differently after it.
const SEED_CONVERTER_VERSION = 1;

// The Yjs client id the server builds a document's first Y.Doc with, from
// the converter version, the document and the version of the content it is
// built from (ADR-0010, «Уточнение 2026-10-06»). The first Y.Doc is written
// only with the first accepted change, so a room may build it, close
// unwritten and build it again; a client still holding the first build then
// sends it back on reconnect. Built with the same id from the same content
// by the same converter, both builds are the same structs, and Yjs merges
// them into one text instead of two. Content changed by another write
// comes with a new version, hence new ids.
const getSeedClientId = ({
  converterVersion = SEED_CONVERTER_VERSION,
  documentId,
  version,
}: {
  converterVersion?: number;
  documentId: string;
  version: number;
}): number => {
  const text = `${String(converterVersion)}:${documentId}:${String(version)}`;
  let hash = FNV_OFFSET_BASIS;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }

  return hash >>> 0;
};

export { getSeedClientId, SEED_CONVERTER_VERSION };
