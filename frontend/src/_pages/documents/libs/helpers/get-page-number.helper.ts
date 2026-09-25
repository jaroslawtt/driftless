// Reads the `page` search parameter of the table view. Digits only, from 1:
// a missing, malformed or repeated value (`?page=a&page=b` arrives as an
// array) is the first page, so a hand-edited URL still opens the screen. A
// page past the last one is left to the page, which knows the total.
const getPageNumber = (value: string | string[] | undefined): number => {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return 1;
  }

  const page = Number(value);

  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
};

export { getPageNumber };
