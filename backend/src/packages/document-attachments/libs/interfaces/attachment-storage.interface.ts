// A body written to a temporary place and not yet visible under its key
// (ADR-0022, decision 8: temporary file, then the transaction, then the
// rename).
interface IStagedAttachment {
  readonly key: string;
  readonly sha256: string;
  readonly size: number;
  // Makes the object readable under its key.
  commit: () => Promise<void>;
  // Drops the temporary file; harmless after `commit` and when repeated.
  discard: () => Promise<void>;
}

interface IStoredAttachmentInfo {
  key: string;
  modifiedAt: Date;
  size: number;
}

// Where the bytes of attachments live. It knows keys and streams, not
// documents, names or types (ADR-0022, decision 1).
interface IAttachmentStorage {
  // Reads the stream into a temporary file, counting bytes and hashing on
  // the fly. A stream longer than `maxBytes` is cut off and the temporary
  // file removed ("too-large"); a disk failure is "unavailable"; an error of
  // the stream itself is rethrown as it is, with the temporary file removed.
  write: (
    key: string,
    stream: ReadableStream<Uint8Array>,
    options: { maxBytes: number },
  ) => Promise<IStagedAttachment>;
  read: (key: string) => Promise<ReadableStream<Uint8Array>>;
  delete: (key: string) => Promise<void>;
  exists: (key: string) => Promise<boolean>;
  // Every committed object, for the sweeper (ADR-0022, decision 6).
  list: () => AsyncIterable<IStoredAttachmentInfo>;
  // Files of uploads that were never committed or discarded (a crash), for
  // the sweeper's third pass; `key` is the temporary file's own name.
  listTemporary: () => AsyncIterable<IStoredAttachmentInfo>;
  deleteTemporary: (key: string) => Promise<void>;
}

export {
  type IAttachmentStorage,
  type IStagedAttachment,
  type IStoredAttachmentInfo,
};
