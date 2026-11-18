import {
  type DocumentExportAsset,
  type DocumentExportOptions,
} from "../../types/types";
import { cleanFileName } from "../clean-file-name/clean-file-name.helper";
import {
  EXPORT_NAME_MAX_BYTES,
  WINDOWS_FORBIDDEN,
} from "../get-export-file-name/get-export-file-name.helper";

type ResolvedAttachment =
  | { isAvailable: false; name: string }
  | { href: string; isAvailable: true; name: string; path: string };

// Characters that end or break a URL in Markdown and HTML; the rest of a name
// (non-ASCII letters included) stays readable.
const UNSAFE_URL_CHARACTERS = /[%#?\s()<>"'`\\]/g;

const encodeCharacter = (character: string): string => {
  return encodeURIComponent(character).replace(
    /[!'()*]/g,
    (symbol) => `%${symbol.charCodeAt(0).toString(16).toUpperCase()}`,
  );
};

const getAssetHref = (path: string): string => {
  return path.replace(UNSAFE_URL_CHARACTERS, encodeCharacter);
};

// Collects, while a serializer walks the content, the files the text links to
// and the lines for the report. `resolve` answers what to draw for one
// attachment node: a path under `assets/`, or "unavailable". `fallbackName` is
// the node's own hint (a file's name, an image's alt) for an id the map lacks.
const createExportAttachmentCollector = ({
  attachments,
}: DocumentExportOptions): {
  assets: DocumentExportAsset[];
  report: string[];
  resolve: (attachmentId: string, fallbackName: string) => ResolvedAttachment;
} => {
  const assets: DocumentExportAsset[] = [];
  const report: string[] = [];
  const assetIds = new Set<string>();
  const reportedIds = new Set<string>();

  const resolve = (
    attachmentId: string,
    fallbackName: string,
  ): ResolvedAttachment => {
    const attachment = attachments.get(attachmentId);
    const name = attachment?.name ?? fallbackName;

    if (attachment?.isAvailable !== true) {
      if (!reportedIds.has(attachmentId)) {
        reportedIds.add(attachmentId);
        report.push(
          `File unavailable: ${name.replace(/\p{Cc}/gu, " ")} (${attachmentId})`,
        );
      }

      return { isAvailable: false, name };
    }

    const fileName =
      cleanFileName({
        value: name,
        maxBytes: EXPORT_NAME_MAX_BYTES,
        replace: WINDOWS_FORBIDDEN,
      }) ?? "file";
    const path = `assets/${attachmentId}-${fileName}`;

    if (!assetIds.has(attachmentId)) {
      assetIds.add(attachmentId);
      assets.push({ attachmentId, path });
    }

    return { isAvailable: true, name, path, href: getAssetHref(path) };
  };

  return { assets, report, resolve };
};

export { createExportAttachmentCollector, getAssetHref };
