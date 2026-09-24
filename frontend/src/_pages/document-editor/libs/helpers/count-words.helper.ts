// Words in a document's plain text: runs of anything but whitespace, so
// "11:00" and "twice," count once each.
const countWords = (text: string): number => {
  return text.split(/\s+/).filter((word) => word !== "").length;
};

export { countWords };
