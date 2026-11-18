import { type DocumentExportFormatValue } from "@shared/index";
import {
  getDocumentExportUrl,
  startExportDownload,
  type StartExportDownloadResult,
} from "~/libs/helpers/helpers";

type StartDocumentExportResult = StartExportDownloadResult;

// Starts a document's file export (ADR-0025, decision 8): the checks with
// `preflight=1`, then the download (`startExportDownload`).
const startDocumentExport = async (
  id: string,
  format: DocumentExportFormatValue,
): Promise<StartDocumentExportResult> => {
  return await startExportDownload({
    downloadUrl: getDocumentExportUrl(id, format),
    fallbackMessage: "The document couldn't be exported. Try again.",
    preflightUrl: getDocumentExportUrl(id, format, true),
  });
};

export { startDocumentExport, type StartDocumentExportResult };
