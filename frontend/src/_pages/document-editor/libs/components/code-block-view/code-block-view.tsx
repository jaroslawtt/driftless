"use client";
import { CODE_BLOCK_LANGUAGES } from "@shared/index";
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { type FC } from "react";
import { CODE_BLOCK_LANGUAGE_LABELS } from "../../constants/constants";
import { getCodeBlockLanguage } from "../../helpers/helpers";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/libs/components/ui/ui";

// A code block in the editor: a strip above the code with its language,
// then the code. In an editable document the strip holds the language
// picker; a reader (ADR-0008) gets the language's name as text instead,
// since everything that changes a block renders only while the editor is
// editable (ADR-0009, decision 9). The strip has a fixed height in
// globals.css, and StaticDocumentContent draws the same strip with the
// name, so nothing moves when the picker replaces the name after mount.
// The strip is not document content: contenteditable="false", and
// DocumentCodeBlock lets ProseMirror ignore the events inside it.
const CodeBlockView: FC<ReactNodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
}) => {
  const language = getCodeBlockLanguage(node.attrs["language"]);
  const label = CODE_BLOCK_LANGUAGE_LABELS[language];

  // After a choice, or Escape, focus goes back to the code rather than to
  // the picker (Radix's default, which lost it to the page here: the
  // picker is inside the text field): the caret where it was if it was in
  // this block, else at the end of the block's text.
  const returnToCode = (): void => {
    const position = getPos();
    const block =
      position === undefined ? null : editor.state.doc.nodeAt(position);

    if (position === undefined || block === null) {
      return;
    }

    const start = position + 1;
    const end = position + block.nodeSize - 1;
    const { from } = editor.state.selection;

    editor.commands.focus(from >= start && from <= end ? from : end);
  };

  return (
    <NodeViewWrapper>
      <div
        className="document-code-block-toolbar"
        contentEditable={false}
        data-code-block-toolbar=""
      >
        {editor.isEditable ? (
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
          is outside any cascade layer and so beats globals.css. */}
      <pre style={{ whiteSpace: "pre" }}>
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
