// The look shared by every control on the formatting toolbar; a pressed
// toggle takes the muted fill the design gives Bold. An unavailable control
// is grey, as the design draws the toolbar of a blank document: WCAG sets no
// contrast minimum for an inactive control, and aria-disabled says why.
const TOOLBAR_TOOL_CLASS =
  "h-[30px] rounded-md text-foreground-600 aria-pressed:bg-muted aria-pressed:text-foreground aria-disabled:text-foreground-400";

export { TOOLBAR_TOOL_CLASS };
