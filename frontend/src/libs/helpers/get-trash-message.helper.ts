// The toast after documents were moved to Trash (ADR-0029, decision 9, the
// texts verbatim): Trash also takes the web publication away, and the owner
// is told so, with the count for a set. Nothing unpublished keeps the older
// texts.
const getTrashMessage = (count: number, unpublishedCount: number): string => {
  if (count === 1) {
    return unpublishedCount > 0
      ? "Moved to Trash and unpublished"
      : "Moved to Trash";
  }

  return unpublishedCount > 0
    ? `${count} documents moved to Trash, ${unpublishedCount} unpublished`
    : `${count} documents moved to Trash`;
};

export { getTrashMessage };
