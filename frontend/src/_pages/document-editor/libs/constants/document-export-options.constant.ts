import { DocumentExportFormat } from "@shared/index";

// The entries of the editor's "Export" group (ADR-0025, decisions 8 and 12),
// each with the one line that says what the format does not keep. A "file"
// is a download from the export route; "print" opens the print page, where
// the browser's own dialog saves the PDF.
const DOCUMENT_EXPORT_OPTIONS = [
  {
    id: "markdown",
    kind: "file",
    format: DocumentExportFormat.MARKDOWN,
    label: "Markdown (.md)",
    hint: "Underline, highlights, alignment and table layout aren't kept.",
    icon: "text",
  },
  {
    id: "html",
    kind: "file",
    format: DocumentExportFormat.HTML,
    label: "HTML (.html)",
    hint: "Keeps formatting. A document with pictures or files downloads as a .zip.",
    icon: "code",
  },
  {
    id: "pdf",
    kind: "print",
    label: "PDF (print)",
    hint: "Opens the print dialog; choose Save as PDF.",
    icon: "file",
  },
] as const;

export { DOCUMENT_EXPORT_OPTIONS };
