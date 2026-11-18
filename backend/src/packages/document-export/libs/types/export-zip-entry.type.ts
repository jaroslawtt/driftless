// One file of the zip: text written compressed, or a stream copied as it is
// (attachments are pictures and archives already).
type ExportZipEntry =
  | { path: string; stream: ReadableStream<Uint8Array>; type: "stream" }
  | { path: string; text: string; type: "text" };

export { type ExportZipEntry };

// Entries one at a time, read only as the client takes the archive: `next`
// answers null at the end, `cancel` closes what is open but not written.
type ExportZipSource = {
  cancel?: () => Promise<void>;
  next: () => Promise<ExportZipEntry | null>;
};

export { type ExportZipSource };
