// The key that moves focus from a code block's text to its language picker
// (ticket rich-text/04, «Решения»): ProseMirror's name for the keymap, and
// how the picker's tooltip spells it. Alt+F10 is the key rich-text editors
// (TinyMCE, CKEditor) use to reach their toolbar; Mod-Alt-L would open the
// Downloads page in Chrome and Safari on macOS.
const CODE_BLOCK_LANGUAGE_SHORTCUT = {
  key: "Alt-F10",
  label: "Alt+F10",
} as const;

export { CODE_BLOCK_LANGUAGE_SHORTCUT };
