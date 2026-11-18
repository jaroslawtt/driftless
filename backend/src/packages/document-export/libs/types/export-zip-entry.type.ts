// One file of the zip: text written compressed, or a stream copied as it is
// (attachments are pictures and archives already).
type ExportZipEntry =
  | { path: string; stream: ReadableStream<Uint8Array>; type: "stream" }
  | { path: string; text: string; type: "text" };

export { type ExportZipEntry };
