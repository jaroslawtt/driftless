// The Share dialog's lines that may wrap, which the loaded dialog shows and
// its loading skeleton lays out unseen (ShareDialogSkeleton): each skeleton
// line wraps where the loaded one does, so the dialog keeps its height when
// the sharing state comes in.
const SHARE_DIALOG_TEXT = {
  linkOff: "Off. Only you and the people below can open it.",
  linkOn: "Can join after signing in.",
  publicationOff:
    "Off. Anyone with the link can read a published copy, without signing in.",
  publicationOn: "Anyone with the link can read the published copy.",
  publicationOutdated: "The document has changed since it was published",
  // After "Via <space>" under a member's row.
  spaceOnly: ". Access comes from the space; remove them there.",
  spaceAndDirect:
    ". Remove takes away only the role given here; they keep the space's.",
} as const;

export { SHARE_DIALOG_TEXT };
