// How long sign-in and sign-up wait for the browser to record the last
// signed-in user of its local copies (ADR-0014, decision 7) before they
// navigate: an IndexedDB that never answers does not keep the user on the
// form.
const LAST_USER_WRITE_TIMEOUT = 1500;

export { LAST_USER_WRITE_TIMEOUT };
