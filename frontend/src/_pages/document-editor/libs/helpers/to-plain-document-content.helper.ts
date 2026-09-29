import { type JSONContent } from "@tiptap/react";

// The editor's JSON as plain data, fit to be an argument of a server action.
// ProseMirror builds the attrs of nodes and marks with Object.create(null),
// and editor.getJSON() hands those objects out as they are. React encodes a
// server action's arguments as data only when an object's prototype is
// Object.prototype; any other object goes as a temporary reference, which
// arrives on the server as a function, so the content schema refuses the
// save (422, "This document can't be saved") for any document with a
// heading, a list, a checked task or a link. A structured clone rebuilds
// every object with Object.prototype and keeps every value.
const toPlainDocumentContent = (content: JSONContent): JSONContent => {
  return structuredClone(content);
};

export { toPlainDocumentContent };
