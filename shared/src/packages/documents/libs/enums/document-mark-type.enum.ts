// Every mark type documentContent accepts, kept in step with the editor the
// same way as DocumentNodeType.
const DocumentMarkType = {
  BOLD: "bold",
  ITALIC: "italic",
  STRIKE: "strike",
  UNDERLINE: "underline",
  LINK: "link",
} as const;

export { DocumentMarkType };
