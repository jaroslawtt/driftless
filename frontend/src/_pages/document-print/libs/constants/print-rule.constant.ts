// The print page opens the print dialog once every picture has loaded or
// failed, and no later than this (ADR-0025, decision 3): a picture that
// never answers must not keep the page from printing.
const PRINT_IMAGES_TIMEOUT_MS = 15_000;

export { PRINT_IMAGES_TIMEOUT_MS };
