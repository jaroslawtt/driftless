import { type Doc, type XmlElement } from "yjs";

type ImportAttachmentKind = "file" | "image";

// One picture or file the imported text names. `bytes` is null when the
// source has none (a relative path with no archive behind it, ticket 07): the
// placeholder then stays as it is. `placeholder` is the paragraph in the
// result's Y.XmlFragment, so ticket 08 finds it by identity, not by text.
type ImportAttachment = {
  alt: string;
  bytes: null | Uint8Array;
  contentType: null | string;
  kind: ImportAttachmentKind;
  name: string;
  path: null | string;
  placeholder: XmlElement;
};

// Counts of what the import changed. A count of 0 says nothing: `lines`
// holds only the events that happened (ADR-0025, decision 12).
type ImportReport = {
  filesNotImported: number;
  headingsLeveled: number;
  htmlFragmentsDropped: number;
  imagesNotImported: number;
  lines: string[];
  unknownBlocks: number;
  unsupportedLinks: number;
  webImagesAsLinks: number;
};

type ImportRefusalReason = "invalid" | "too-large";

type ImportLimits = {
  contentMaxBytes: number;
  stateMaxLength: number;
};

type ParsedImport = {
  attachments: ImportAttachment[];
  // Owns the Y.Doc the placeholders live in: the caller destroys it.
  document: Doc;
  report: ImportReport;
  // `POST /documents`' state (standard base64).
  state: string;
  status: "ok";
  title: string;
};

type RefusedImport = {
  message: string;
  reason: ImportRefusalReason;
  report: ImportReport;
  status: "refused";
};

type ImportResult = ParsedImport | RefusedImport;

export type {
  ImportAttachment,
  ImportAttachmentKind,
  ImportLimits,
  ImportRefusalReason,
  ImportReport,
  ImportResult,
  ParsedImport,
  RefusedImport,
};
