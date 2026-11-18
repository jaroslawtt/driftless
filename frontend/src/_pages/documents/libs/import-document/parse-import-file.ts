import { DocumentValidationRule } from "@shared/index";
import { buildImportedDocument } from "./libs/helpers/build-imported-document.helper";
import { getImportReport } from "./libs/helpers/get-import-report.helper";
import { htmlToJson } from "./libs/helpers/html-to-json.helper";
import { markdownToHtml } from "./libs/helpers/markdown-to-html.helper";
import { prepareImportDom } from "./libs/helpers/prepare-import-dom.helper";
import { type ImportLimits, type ImportResult } from "./libs/types/types";

const TOO_LARGE_MESSAGE = "This file is too large for one document";
const INVALID_MESSAGE = "This file can't be imported as a document";

const DEFAULT_LIMITS: ImportLimits = {
  contentMaxBytes: DocumentValidationRule.CONTENT_MAX_BYTES,
  stateMaxLength: DocumentValidationRule.STATE_MAX_LENGTH,
};

const HTML_FILE_PATTERN = /\.html?$/i;

// The text of one .md, .markdown, .html or .htm file as a document ready for
// POST /documents (ADR-0025, decision 2; no dialog and no request, ticket
// export-import/06 has those): Markdown → HTML (raw HTML in it is dropped),
// DOMParser (nothing runs, nothing loads), the DOM pass, the editor's parse
// rules, then the assembly of buildImportedDocument. `assets` and
// `baseDirectory` are for a file read from an archive (ticket 07): its files
// by normalized path. Loaded only with import() by the import dialog.
const parseImportFile = ({
  assets = new Map(),
  baseDirectory = "",
  fileName,
  limits = DEFAULT_LIMITS,
  text,
}: {
  assets?: ReadonlyMap<string, Uint8Array>;
  baseDirectory?: string;
  fileName: string;
  limits?: ImportLimits;
  text: string;
}): ImportResult => {
  const isHtml = HTML_FILE_PATTERN.test(fileName);
  const markdown = isHtml ? null : markdownToHtml(text);
  const { body } = new DOMParser().parseFromString(
    markdown === null ? text : markdown.html,
    "text/html",
  );
  const { attachments, counts } = prepareImportDom(body, {
    assets,
    baseDirectory,
  });
  const built = buildImportedDocument({
    attachments,
    fileName,
    json: htmlToJson(body),
    limits,
  });
  const report = getImportReport({
    ...counts,
    filesNotImported:
      counts.filesNotImported +
      attachments.filter((item) => item.kind === "file" && item.bytes === null)
        .length,
    htmlFragmentsDropped: markdown?.htmlFragments ?? 0,
    imagesNotImported:
      counts.imagesNotImported +
      attachments.filter((item) => item.kind === "image" && item.bytes === null)
        .length,
  });

  if (built.reason !== undefined) {
    return {
      message:
        built.reason === "too-large" ? TOO_LARGE_MESSAGE : INVALID_MESSAGE,
      reason: built.reason,
      report,
      status: "refused",
    };
  }

  return {
    attachments: built.attachments,
    document: built.document,
    report,
    state: built.state,
    status: "ok",
    title: built.title,
  };
};

export { parseImportFile };
