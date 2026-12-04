// The Publish to web globe and Share mark themselves with these attributes
// (PublishToWebButton, ShareDialog), so focus can move from one to the other
// when the globe goes away (web publishing turned out to be off).
const GLOBE_SELECTOR = "[data-publish-to-web-trigger]";
const SHARE_SELECTOR = "[data-share-trigger]";

// Share beside the globe, if the top bar has one.
const getShareBesideGlobe = (globe: HTMLElement | null): HTMLElement | null => {
  return (
    globe?.parentElement?.querySelector<HTMLElement>(SHARE_SELECTOR) ?? null
  );
};

// Called just before the globe is taken away: focus on the globe goes to
// Share instead of falling to the page's body. Focus anywhere else stays.
const handGlobeFocusToShare = (): void => {
  const active = document.activeElement;

  if (active instanceof HTMLElement && active.matches(GLOBE_SELECTOR)) {
    getShareBesideGlobe(active)?.focus();
  }
};

export { getShareBesideGlobe, handGlobeFocusToShare };
