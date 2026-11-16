// The local stand-in for a file on its way (ADR-0022, decision 9): a DOM
// element a ProseMirror widget decoration shows to the uploader only. It is
// no part of the Y.Doc. Progress is written into the element directly, so a
// tick of the upload costs no editor transaction.
type UploadPlaceholder = {
  element: HTMLElement;
  setProgress: (percent: number) => void;
  setWaiting: () => void;
};

type Options = {
  name: string;
  // The Cancel button; absent for a placeholder that cannot be cancelled.
  onCancel?: () => void;
  // "Uploading" or "Copying".
  verb?: string;
};

const createUploadPlaceholder = ({
  name,
  onCancel,
  verb = "Uploading",
}: Options): UploadPlaceholder => {
  const element = document.createElement("div");
  const label = document.createElement("span");
  const progress = document.createElement("progress");
  const state = document.createElement("span");

  element.className = "attachment-upload";
  element.contentEditable = "false";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", `${verb} ${name}`);
  label.className = "attachment-upload-name";
  label.textContent = name;
  progress.className = "attachment-upload-progress";
  progress.max = 100;
  progress.setAttribute("aria-label", `${verb} ${name}`);
  state.className = "attachment-upload-state";
  element.append(label, progress, state);

  const setWaiting = (): void => {
    progress.removeAttribute("value");
    state.textContent = "Waiting…";
  };

  setWaiting();

  if (onCancel !== undefined) {
    const cancel = document.createElement("button");

    cancel.type = "button";
    cancel.className = "attachment-upload-cancel";
    cancel.textContent = "Cancel";
    cancel.setAttribute("aria-label", `Cancel upload of ${name}`);
    cancel.addEventListener("click", onCancel);
    element.append(cancel);
  }

  return {
    element,
    setWaiting,
    setProgress: (percent) => {
      const value = Math.max(0, Math.min(100, Math.round(percent)));

      progress.value = value;
      state.textContent = `${value}%`;
    },
  };
};

export { createUploadPlaceholder, type UploadPlaceholder };
