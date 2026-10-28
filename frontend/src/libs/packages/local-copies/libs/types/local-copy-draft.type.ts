import { type LocalCopyHead } from "./local-copy-head.type";

// What a draft's record holds besides its updates (ADR-0014, decision 5).
type LocalCopyDraft = NonNullable<LocalCopyHead["draft"]>;

export { type LocalCopyDraft };
