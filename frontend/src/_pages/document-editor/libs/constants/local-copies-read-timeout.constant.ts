// How long a page waits for its local copies to be read (ADR-0014,
// «Уточнение 2026-10-27»): a stored document's page connects without them
// after it (an IndexedDB that never answers would leave it on
// "Connecting…"), a draft is built blank, a write before POST /documents
// stops holding the create, and the 404 page shows no copy.
const LOCAL_COPIES_READ_TIMEOUT = 1500;

export { LOCAL_COPIES_READ_TIMEOUT };
