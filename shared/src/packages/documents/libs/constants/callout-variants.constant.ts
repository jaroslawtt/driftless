// The styles a callout may have (ADR-0009, decision 3): the only values of
// its `variant` attribute the documents API stores. The first is the default.
const CALLOUT_VARIANTS = ["info", "warning"] as const;

export { CALLOUT_VARIANTS };
