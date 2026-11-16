// Limits of ADR-0020, decision 5. DOCUMENTS_MAX is provisional until
// `bench:spaces` (ticket 03): it is this one constant, so changing it changes
// the limit everywhere.
const SpaceRule = {
  SPACES_MAX: 100,
  FOLDERS_MAX: 100,
  DOCUMENTS_MAX: 2000,
  MEMBERS_MAX: 50,
  // Code points, after trimming.
  NAME_MAX_CODE_POINTS: 100,
  // Room for BULK_IDS_MAX ids and two more; larger is refused before reading.
  REQUEST_BODY_MAX_BYTES: 4 * 1024,
  // A `{ role }` body (the space's link, a member).
  ROLE_BODY_MAX_BYTES: 1024,
} as const;

export { SpaceRule };
