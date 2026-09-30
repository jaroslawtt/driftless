// Every mark type documentContent accepts, kept in step with the editor the
// same way as DocumentNodeType.
const DocumentMarkType = {
  BOLD: "bold",
  ITALIC: "italic",
  STRIKE: "strike",
  UNDERLINE: "underline",
  LINK: "link",
  HIGHLIGHT: "highlight",
  CODE: "code",
} as const;

export { DocumentMarkType };
