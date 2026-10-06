const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

// The Yjs client id the server builds a document's first Y.Doc with, from
// the document and the version of the content it is built from (ADR-0010,
// «Уточнение 2026-10-06»). The first Y.Doc is written only with the first
// accepted change, so a room may build it, close unwritten and build it
// again; a client still holding the first build then sends it back on
// reconnect. Built with the same id from the same content, both builds are
// the same structs, and Yjs merges them into one text instead of two.
// Content changed by PATCH comes with a new version, hence new ids.
const getSeedClientId = ({
  documentId,
  version,
}: {
  documentId: string;
  version: number;
}): number => {
  const text = `${documentId}:${String(version)}`;
  let hash = FNV_OFFSET_BASIS;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }

  return hash >>> 0;
};

export { getSeedClientId };
