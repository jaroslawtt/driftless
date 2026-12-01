// How long a page whose document was restored to an earlier version waits
// before it loads the restored document by itself (generation-changed, no
// unsent changes of its own): long enough to read the notice that says
// why, short enough not to leave the editor stuck read-only.
const RESTORED_DOCUMENT_RELOAD_DELAY = 1500;

export { RESTORED_DOCUMENT_RELOAD_DELAY };
