import { cleanFileName } from "../clean-file-name/clean-file-name.helper";

// The name of an export file or folder is at most this many bytes of UTF-8,
// leaving room for " (2)" and an extension under the usual 255-byte limit.
const EXPORT_NAME_MAX_BYTES = 120;

// What Windows refuses in a name besides the separators.
const WINDOWS_FORBIDDEN = /[<>:"|?*]/g;

// Windows refuses these names with any extension ("CON.txt" too).
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const FALLBACK_NAME = "Untitled";

// A document title or folder name as a name on disk: cleaned as an
// attachment's name is, without the characters Windows refuses and never a
// reserved Windows name (`CON` becomes `_CON`). Never empty.
const getExportFileName = (title: string): string => {
  const cleaned =
    cleanFileName({
      value: title,
      maxBytes: EXPORT_NAME_MAX_BYTES,
      replace: WINDOWS_FORBIDDEN,
    }) ?? FALLBACK_NAME;
  const stem = cleaned.split(".")[0] ?? cleaned;

  return WINDOWS_RESERVED.test(stem.trim()) ? `_${cleaned}` : cleaned;
};

type Properties = {
  // Lower-cased names already used in the folder; the function adds its own.
  taken: Set<string>;
  title: string;
  extension?: string;
};

// A unique name in one folder: the cleaned title, then "Plan (2)", "Plan
// (3)" for a repeat (compared without case, as Windows and macOS do).
// `extension` is written with its dot (".md") and counts in the comparison.
const allocateExportName = ({
  taken,
  title,
  extension = "",
}: Properties): string => {
  const base = getExportFileName(title);

  for (let number = 1; ; number += 1) {
    const candidate = `${number === 1 ? base : `${base} (${number})`}${extension}`;
    const key = candidate.toLowerCase();

    if (!taken.has(key)) {
      taken.add(key);

      return candidate;
    }
  }
};

export {
  allocateExportName,
  EXPORT_NAME_MAX_BYTES,
  getExportFileName,
  WINDOWS_FORBIDDEN,
};
