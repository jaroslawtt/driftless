import {
  DocumentMarkType,
  DocumentNodeType,
} from "../../../../documents/documents";

type SchemaTypes = {
  markTypes: readonly string[];
  nodeTypes: readonly string[];
};

const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;
const HEX_RADIX = 16;
const HASH_LENGTH = 8;

// FNV-1a, 32 bits, over the UTF-16 code units: the same in the browser and
// in Bun without a crypto API, and enough to tell two schemas apart. It is
// not a security check.
const hashText = (text: string): string => {
  let hash = FNV_OFFSET_BASIS;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }

  return (hash >>> 0).toString(HEX_RADIX).padStart(HASH_LENGTH, "0");
};

const DOCUMENT_SCHEMA_TYPES: SchemaTypes = {
  markTypes: Object.values(DocumentMarkType),
  nodeTypes: Object.values(DocumentNodeType),
};

// A short hash of the sorted node and mark types the editor and the shared
// schema allow (ADR-0010, decision 9). The client sends it for a ticket and
// the server compares it with its own on upgrade: an editor built with
// another schema would delete from the Y.Doc every block it cannot build,
// for every client in the room. `types` exists for tests, which hash a
// changed copy of the lists rather than the enums themselves.
const getDocumentSchemaVersion = (
  types: SchemaTypes = DOCUMENT_SCHEMA_TYPES,
): string => {
  return hashText(
    JSON.stringify({
      marks: [...types.markTypes].sort(),
      nodes: [...types.nodeTypes].sort(),
    }),
  );
};

export { getDocumentSchemaVersion };
