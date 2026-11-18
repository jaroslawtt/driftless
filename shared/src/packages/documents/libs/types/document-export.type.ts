// What the export knows of one attachment of the document: its name and
// whether its file is on the disk (a row whose file is gone, or an id with no
// row, is not available).
type DocumentExportAttachment = { isAvailable: boolean; name: string };

type DocumentExportOptions = {
  // The document's attachments by id. An id the content names and the map
  // lacks is unavailable.
  attachments: ReadonlyMap<string, DocumentExportAttachment>;
};

// A file the exported text links to, to be written into `assets/`.
type DocumentExportAsset = {
  attachmentId: string;
  // `assets/<id>-<name>`, the path the text uses (before URL escaping).
  path: string;
};

type DocumentExportResult = {
  assets: DocumentExportAsset[];
  // One line per unavailable attachment, for `export-report.txt`.
  report: string[];
  text: string;
};

export {
  type DocumentExportAsset,
  type DocumentExportAttachment,
  type DocumentExportOptions,
  type DocumentExportResult,
};
