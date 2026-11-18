// RFC 8187: encodeURIComponent leaves `'()*` that the grammar does not.
const encodeFilename = (name: string): string =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

// The name only goes out as `filename*=UTF-8''…`, never as a bare quoted
// string (ADR-0022, decision 7).
const getContentDisposition = ({
  isInline,
  name,
}: {
  isInline: boolean;
  name: string;
}): string =>
  `${isInline ? "inline" : "attachment"}; filename*=UTF-8''${encodeFilename(name)}`;

export { getContentDisposition };
