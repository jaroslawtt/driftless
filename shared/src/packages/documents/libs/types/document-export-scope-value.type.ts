import { type DocumentExportScope } from "../enums/enums";

type DocumentExportScopeValue =
  (typeof DocumentExportScope)[keyof typeof DocumentExportScope];

export { type DocumentExportScopeValue };
