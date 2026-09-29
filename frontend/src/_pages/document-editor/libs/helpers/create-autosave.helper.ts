import { type AutosaveOutcome, type AutosaveStatus } from "../types/types";

// A save that ended saving for good: another save came first (409), or the
// user may no longer save the document (403, 404; ADR-0008). The next save
// would overwrite someone else's text or be refused again.
const isFinal = (status: AutosaveStatus): boolean => {
  return status === "conflict" || status === "forbidden";
};

// A save that failed; what was sent goes out again with the next save.
const isFailure = (status: AutosaveStatus): boolean => {
  return status === "error" || status === "invalid" || status === "too-large";
};

type Options = {
  // How long the edits must pause before they are saved, in milliseconds.
  delay: number;
  // Sends the document as it is now. Whatever it reads at call time is what
  // gets saved, so edits made while the timer ran go out together.
  save: () => Promise<AutosaveOutcome>;
  onStatusChange: (status: AutosaveStatus) => void;
};

type Autosave = {
  // An edit happened: save once the edits pause for `delay`.
  schedule: () => void;
  // Save now whatever is not saved yet: Retry, and leaving the page.
  flush: () => void;
};

// The save queue behind the editor's autosave (ADR-0007): edits are saved
// after a pause, never more than one request is in flight, edits made while
// one is in flight go out in the next, and a version conflict or a lost
// right to edit stops saving for good — the next save would overwrite
// someone else's text or be refused again. A failed
// save is not retried by itself: the next edit or Retry sends it again.
// Plain timers and flags, no React, so the rules can be tested alone.
const createAutosave = ({ delay, save, onStatusChange }: Options): Autosave => {
  let timer: null | ReturnType<typeof setTimeout> = null;
  let status: AutosaveStatus = "idle";
  let hasUnsavedEdits = false;
  let isSaving = false;
  // Leaving the page asked for a save while one was in flight: the edits
  // queued behind it go out as soon as it is back, without the pause.
  let isFlushRequested = false;

  const setStatus = (next: AutosaveStatus): void => {
    if (next !== status) {
      status = next;
      onStatusChange(next);
    }
  };

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const finish = (outcome: AutosaveOutcome): void => {
    const isFlushDue = isFlushRequested;

    isSaving = false;
    isFlushRequested = false;

    if (isFinal(outcome)) {
      clearTimer();
      hasUnsavedEdits = false;
      setStatus(outcome);

      return;
    }

    if (isFailure(outcome)) {
      // What was sent is not saved; it goes out again with the next save.
      hasUnsavedEdits = true;
      setStatus(outcome);

      return;
    }

    if (!hasUnsavedEdits) {
      setStatus("saved");
    } else if (timer === null || isFlushDue) {
      // Edits came in during the request, and their pause is already over
      // or the page is being left.
      flush();
    } else {
      setStatus("pending");
    }
  };

  function flush(): void {
    if (isSaving) {
      isFlushRequested = true;

      return;
    }

    if (isFinal(status) || !hasUnsavedEdits) {
      return;
    }

    clearTimer();
    hasUnsavedEdits = false;
    isSaving = true;
    setStatus("saving");

    save().then(finish, () => {
      finish("error");
    });
  }

  const schedule = (): void => {
    if (isFinal(status)) {
      return;
    }

    hasUnsavedEdits = true;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delay);

    // "Couldn't save" stays until the next attempt actually starts.
    if (!isSaving && !isFailure(status)) {
      setStatus("pending");
    }
  };

  return { schedule, flush };
};

export { createAutosave };
