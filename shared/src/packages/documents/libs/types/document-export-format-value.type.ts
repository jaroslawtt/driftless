import { type DocumentExportFormat } from "../enums/enums";

type DocumentExportFormatValue =
  (typeof DocumentExportFormat)[keyof typeof DocumentExportFormat];

export { type DocumentExportFormatValue };
