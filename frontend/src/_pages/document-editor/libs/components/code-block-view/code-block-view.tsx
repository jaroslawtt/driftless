"use client";
import { CODE_BLOCK_LANGUAGES } from "@shared/index";
import {
  type Editor,
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
  useEditorState,
} from "@tiptap/react";
import { type FC } from "react";
import {
  CODE_BLOCK_LANGUAGE_LABELS,
  CODE_BLOCK_LANGUAGE_SHORTCUT,
} from "../../constants/constants";
import { getCodeBlockLanguage } from "../../helpers/helpers";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/libs/components/ui/ui";

// The block's range, or null while the view is being removed.
const getBlockRange = (
  editor: Editor,
  getPos: () => number | undefined,
): { start: number; end: number } | null => {
  const position = getPos();
  const block =
    position === undefined ? null : editor.state.doc.nodeAt(position);

  return position === undefined || block === null
    ? null
    : { start: position + 1, end: position + block.nodeSize - 1 };
};

// A code block in the editor: a strip above the code with its language,
// then the code. In an editable document the strip holds the language
// picker; a reader (ADR-0008) gets the language's name as text instead,
// since everything that changes a block renders only while the editor is
// editable (ADR-0009, decision 9). The strip has a fixed height in
// globals.css, and StaticDocumentContent draws the same strip with the
// name, so nothing moves when the picker replaces the name after mount.
// The strip is not document content: contenteditable="false", and
// DocumentCodeBlock lets ProseMirror ignore the events inside it.
//
// Keyboard (ticket rich-text/04, «Решения»): only the picker of the block
// holding the caret is in the tab order, so N code blocks add one tab stop,
// not N; Alt+F10 in the code focuses it (DocumentCodeBlock), and a choice
// or Escape brings focus back to the code. The editable <pre> is taken out
// of the tab order (Chrome makes a scrolled box a tab stop); a reader's
// <pre> is a named, focusable region, so a long line can be scrolled with
// the arrow keys.
const CodeBlockView: FC<ReactNodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
}) => {
  const language = getCodeBlockLanguage(node.attrs["language"]);
  const label = CODE_BLOCK_LANGUAGE_LABELS[language];
  const isEditable = editor.isEditable;
  const hasCaret = useEditorState({
    editor,
    selector: ({ editor: current }): boolean => {
      const range = getBlockRange(current, getPos);
      const { from, to } = current.state.selection;

      return range !== null && from >= range.start && to <= range.end;
    },
  });

  // After a choice, or Escape, focus goes back to the code rather than to
  // the picker (Radix's default, which lost it to the page here: the
  // picker is inside the text field): the caret where it was if it was in
  // this block, else at the end of the block's text.
  const returnToCode = (): void => {
    const range = getBlockRange(editor, getPos);

    if (range === null) {
      return;
    }

    const { from } = editor.state.selection;

    editor.commands.focus(
      from >= range.start && from <= range.end ? from : range.end,
    );
  };

  return (
    <NodeViewWrapper>
      <div
        className="document-code-block-toolbar"
        contentEditable={false}
        data-code-block-toolbar=""
      >
        {isEditable ? (
          <Select
            value={language}
            onValueChange={(next) => {
              updateAttributes({ language: getCodeBlockLanguage(next) });
            }}
          >
            <SelectTrigger
              size="sm"
              // The visible name is part of the accessible one.
              aria-label={`Code language: ${label}`}
              title={`Change the language (${CODE_BLOCK_LANGUAGE_SHORTCUT.label} from the code)`}
              tabIndex={hasCaret ? 0 : -1}
              // The name sits where StaticDocumentContent's does (same
              // height, same left padding); the chevron follows it.
              className="document-code-block-language h-7 gap-1 border-transparent bg-transparent pr-1.5 pl-2.5 font-sans text-xs text-foreground-600 hover:bg-background/70 dark:bg-transparent"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              position="popper"
              align="start"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                returnToCode();
              }}
            >
              {CODE_BLOCK_LANGUAGES.map((option) => (
                <SelectItem
                  key={option}
                  value={option}
                  className="text-[12.5px]"
                >
                  {CODE_BLOCK_LANGUAGE_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="document-code-block-language">{label}</span>
        )}
      </div>
      {/* Lines never wrap; a long one scrolls sideways. Inline, because
          Tiptap's own stylesheet (.ProseMirror pre { white-space: pre-wrap })
          is outside any cascade layer and so beats globals.css. Code is
          neither spell-checked nor machine-translated. */}
      <pre
        style={{ whiteSpace: "pre" }}
        spellCheck={false}
        translate="no"
        {...(isEditable
          ? { tabIndex: -1 }
          : { tabIndex: 0, role: "region", "aria-label": `Code, ${label}` })}
      >
        <NodeViewContent<"code">
          as="code"
          className={`language-${language}`}
          // NodeViewContent would set pre-wrap on the code itself.
          style={{ whiteSpace: "inherit" }}
        />
      </pre>
    </NodeViewWrapper>
  );
};

export { CodeBlockView };
