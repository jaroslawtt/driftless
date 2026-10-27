// The kind of the last failure warned about, until a write succeeds: a full
// disk would otherwise warn on every keystroke. Every failure of the local
// copies is a console.warn and an answer the caller can read, never a throw
// (ADR-0014, decision 8).
let lastWarning: null | string = null;

const warnLocalCopiesUnavailable = (error: unknown): void => {
  const kind = error instanceof Error ? `${error.name}: ${error.message}` : "";

  if (lastWarning === kind) {
    return;
  }

  lastWarning = kind;
  console.warn("Local copies are unavailable:", error);
};

// A transaction committed: the next failure is warned about again.
const clearLocalCopiesWarning = (): void => {
  lastWarning = null;
};

export { clearLocalCopiesWarning, warnLocalCopiesUnavailable };
