import { diffDocumentContent } from "@shared/index";

(window as unknown as Record<string, unknown>)["diffDocumentContent"] =
  diffDocumentContent;
