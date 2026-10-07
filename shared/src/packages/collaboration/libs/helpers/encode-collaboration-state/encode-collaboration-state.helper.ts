// btoa and atob take one character per byte; a large state goes through
// String.fromCharCode in slices, under the engines' argument limit.
const SLICE_LENGTH = 0x80_00;

// A Y.Doc state (Y.encodeStateAsUpdate) as the base64 POST /documents
// carries (ADR-0010, decision 6). The same in the browser, Node and Bun.
const encodeCollaborationState = (state: Uint8Array): string => {
  let binary = "";

  for (let start = 0; start < state.length; start += SLICE_LENGTH) {
    binary += String.fromCharCode(
      ...state.subarray(start, start + SLICE_LENGTH),
    );
  }

  return btoa(binary);
};

// The bytes of a base64 state; throws on a string that is not base64
// (atob's InvalidCharacterError), which documentCreateValidationSchema
// refuses before it gets here.
const decodeCollaborationState = (encoded: string): Uint8Array => {
  const binary = atob(encoded);
  const state = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    state[index] = binary.charCodeAt(index);
  }

  return state;
};

export { decodeCollaborationState, encodeCollaborationState };
