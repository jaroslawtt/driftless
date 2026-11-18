import {
  type DocumentExportFormatValue,
  type DocumentExportScopeValue,
} from "@shared/index";

type Properties = {
  format: DocumentExportFormatValue;
  // The ids of `scope: selection`.
  ids?: readonly string[];
  // With it the same route only runs the checks and answers 204.
  isPreflight?: boolean;
  scope: DocumentExportScopeValue;
  // The space of `scope: space`.
  spaceId?: string;
};

// The address the Next bridge serves a set export on (ADR-0025, decision 8):
// the mirror of the backend's GET /documents/export, with its keys in a fixed
// order. `ids` and `space` go only with the scope that takes them.
const getDocumentsExportUrl = ({
  format,
  ids,
  isPreflight = false,
  scope,
  spaceId,
}: Properties): string => {
  const query = new URLSearchParams({ scope, format });

  if (scope === "selection" && ids !== undefined) {
    query.set("ids", ids.join(","));
  }

  if (scope === "space" && spaceId !== undefined) {
    query.set("space", spaceId);
  }

  if (isPreflight) {
    query.set("preflight", "1");
  }

  return `/api/documents/export?${query.toString()}`;
};

export { getDocumentsExportUrl };
