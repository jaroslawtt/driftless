import { TEXT_ALIGNMENTS, type TextAlignment } from "@shared/index";
import { type Node } from "@tiptap/pm/model";
import { type Extensions, type JSONContent } from "@tiptap/react";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import { type FC, Fragment, type ReactNode } from "react";
import { CODE_BLOCK_LANGUAGE_LABELS } from "../../constants/constants";
import {
  getBlockPlaceholder,
  getCodeBlockLanguage,
} from "../../helpers/helpers";

type Properties = {
  content: JSONContent;
  extensions: Extensions;
  editedLabel: string;
  // Whether empty lines carry the editor's hints: a viewer's editor shows
  // none (Placeholder's showOnlyWhenEditable), so neither does this.
  hasPlaceholders: boolean;
};

type DiffAttributes = {
  "data-change"?: number;
  "data-diff"?: string;
  "data-diff-formatting"?: "";
};

// The attributes the version preview's comparison puts on a block
// (extensions/document-diff.extension.ts) for the blocks drawn here by
// hand; the other nodes get them from their own renderHTML. A node of the
// editor's schema has none, so nothing changes there.
const getDiffAttributes = (node: {
  attrs: Record<string, unknown>;
}): DiffAttributes => {
  const { diff, diffChange, diffFormatting } = node.attrs;

  return {
    ...(typeof diff === "string" ? { "data-diff": diff } : {}),
    ...(typeof diffChange === "number" ? { "data-change": diffChange } : {}),
    ...(diffFormatting === true ? { "data-diff-formatting": "" as const } : {}),
  };
};

type DiffPieceProperties = {
  kind: "delete" | "insert";
  mark: { attrs: Record<string, unknown> };
  children?: ReactNode;
};

const DIFF_PIECES = {
  insert: { label: "Inserted: ", sign: "+", Tag: "ins" },
  delete: { label: "Deleted: ", sign: "−", Tag: "del" },
} as const;

// A piece of the version preview's comparison (the `diffInsert` and
// `diffDelete` marks): <ins> or <del>, and on the first piece of a run a
// visible sign (hidden from assistive technology) and the word a screen
// reader says in its place ("Inserted: ", "Deleted: ").
const DiffPiece: FC<DiffPieceProperties> = ({ kind, mark, children }) => {
  const { label, sign, Tag } = DIFF_PIECES[kind];
  const change: unknown = mark.attrs["change"];

  return (
    <Tag
      data-diff={kind}
      {...(typeof change === "number" ? { "data-change": change } : {})}
    >
      {mark.attrs["first"] === true && (
        <>
          <span className="diff-sign" aria-hidden="true">
            {sign}
          </span>
          <span className="sr-only">{label}</span>
        </>
      )}
      {children}
    </Tag>
  );
};

type TaskItemProperties = {
  node: { attrs: Record<string, unknown>; textContent: string };
  children?: ReactNode;
};

// The checkbox as the editor's task item draws it (li[data-checked] > label
// > input, then the text in a div), so the same CSS lays it out. It shows the
// state and cannot be changed yet: the editor that would store the change
// does not exist until the page mounts.
const StaticTaskItem: FC<TaskItemProperties> = ({ node, children }) => {
  const isChecked = node.attrs["checked"] === true;

  return (
    <li data-checked={isChecked} {...getDiffAttributes(node)}>
      <label>
        <input
          type="checkbox"
          checked={isChecked}
          aria-label={node.textContent}
          aria-disabled="true"
          tabIndex={-1}
          onChange={() => undefined}
        />
      </label>
      <div>{children}</div>
    </li>
  );
};

type CodeBlockProperties = {
  node: { attrs: Record<string, unknown>; textContent: string };
  children?: ReactNode;
};

// A code block as the editor's node view draws it (CodeBlockView): the
// block, the view's wrapper, the language strip with the language's name
// (the editor puts its picker there, same height), then pre > code > span
// with the text, so the same CSS lays it out. No highlighting: lowlight's
// colours are editor decorations, and they only colour the text, so
// nothing moves when they appear (ADR-0009, decision 9). An empty block,
// or one whose text ends with a line break, gets the line break
// ProseMirror adds there, or the static block would be a line shorter.
const StaticCodeBlock: FC<CodeBlockProperties> = ({ node, children }) => {
  const language = getCodeBlockLanguage(node.attrs["language"]);
  const hasTrailingBreak =
    node.textContent === "" || node.textContent.endsWith("\n");

  return (
    <div className="document-code-block" {...getDiffAttributes(node)}>
      <div>
        <div
          className="document-code-block-toolbar"
          contentEditable={false}
          data-code-block-toolbar=""
        >
          <span className="document-code-block-language">
            {CODE_BLOCK_LANGUAGE_LABELS[language]}
          </span>
        </div>
        {/* Inline like CodeBlockView's, which must beat Tiptap's CSS. A
            reader's code, as in a viewer's editor: a named, focusable
            region, so a long line scrolls with the arrow keys. */}
        <pre
          style={{ whiteSpace: "pre" }}
          spellCheck={false}
          translate="no"
          tabIndex={0}
          role="region"
          aria-label={`Code, ${CODE_BLOCK_LANGUAGE_LABELS[language]}`}
        >
          <code className={`language-${language}`}>
            <span>
              {children}
              {hasTrailingBreak && <br className="ProseMirror-trailingBreak" />}
            </span>
          </code>
        </pre>
      </div>
    </div>
  );
};

type TextBlockNode = Parameters<typeof getBlockPlaceholder>[0];

// The hint the editor's Placeholder extension puts on an empty top-level line
// (class and data attribute), so an empty title reads "Untitled" before the
// editor mounts too. Nested lines get none, as in the editor.
const getPlaceholderAttributes = (
  node: TextBlockNode,
  parent: TextBlockNode | undefined,
): { className?: string; "data-placeholder"?: string } => {
  const placeholder =
    parent?.type.name === "doc" ? getBlockPlaceholder(node) : "";

  return placeholder === ""
    ? {}
    : { className: "is-empty", "data-placeholder": placeholder };
};

// The style TextAlign's renderHTML puts on an aligned paragraph or heading
// (text-align), which the mappings here would otherwise drop: the text
// would stand on the left until the editor mounts.
const getTextAlignAttributes = (
  node: TextBlockNode,
): { style?: { textAlign: TextAlignment } } => {
  const textAlign: unknown = node.attrs["textAlign"];
  const alignment = TEXT_ALIGNMENTS.find((value) => value === textAlign);

  return alignment === undefined ? {} : { style: { textAlign: alignment } };
};

// The line break ProseMirror adds at the end of a line that would
// otherwise have no height: an empty paragraph or heading, or one that ends
// with a line break of its own (Shift+Enter), whose last line is empty. In
// the editor such a line is one line tall; without this the static one is
// 0 px (or a line shorter), and the page grows when the editor mounts.
// ProseMirror's rule: the line's last child is not text.
const getTrailingBreak = (node: Pick<Node, "lastChild">): ReactNode => {
  return node.lastChild?.isText === true ? null : (
    <br className="ProseMirror-trailingBreak" />
  );
};

const HEADING_TAGS = { 1: "h1", 2: "h2", 3: "h3" } as const;

const getHeadingTag = (node: TextBlockNode): "h1" | "h2" | "h3" => {
  const level: unknown = node.attrs["level"];

  return level === 2 || level === 3 ? HEADING_TAGS[level] : HEADING_TAGS[1];
};

// Nodes without a mapping below — the divider, the callout and the table
// among them — are drawn by their extension's own renderHTML, the same HTML
// the editor writes (ADR-0009, decision 9). The table's includes the
// div.tableWrapper and the <colgroup> widths its node view draws
// (DocumentTable's renderWrapper), so its width does not jump at mount.
const render = (
  content: JSONContent,
  extensions: Extensions,
  hasPlaceholders: boolean,
): ReactNode => {
  const getAttributes: typeof getPlaceholderAttributes = (node, parent) => {
    return hasPlaceholders ? getPlaceholderAttributes(node, parent) : {};
  };

  return renderToReactElement({
    content,
    extensions,
    options: {
      markMapping: {
        diffInsert: ({ mark, children }) => (
          <DiffPiece kind="insert" mark={mark}>
            {children}
          </DiffPiece>
        ),
        diffDelete: ({ mark, children }) => (
          <DiffPiece kind="delete" mark={mark}>
            {children}
          </DiffPiece>
        ),
      },
      nodeMapping: {
        taskItem: ({ node, children }) => (
          <StaticTaskItem node={node}>{children}</StaticTaskItem>
        ),
        codeBlock: ({ node, children }) => (
          <StaticCodeBlock node={node}>{children}</StaticCodeBlock>
        ),
        heading: ({ node, parent, children }) => {
          const Tag = getHeadingTag(node);

          return (
            <Tag
              {...getAttributes(node, parent)}
              {...getTextAlignAttributes(node)}
              {...getDiffAttributes(node)}
            >
              {children}
              {getTrailingBreak(node)}
            </Tag>
          );
        },
        paragraph: ({ node, parent, children }) => (
          <p
            {...getAttributes(node, parent)}
            {...getTextAlignAttributes(node)}
            {...getDiffAttributes(node)}
          >
            {children}
            {getTrailingBreak(node)}
          </p>
        ),
      },
    },
  });
};

// The document as plain HTML, for the server render and the first frame,
// before the editor exists (it is created after mount). Same blocks, same
// .document-content styles, the edited label (if any) after the first block
// as the editor's widget puts it — so the page opens with its text and
// nothing moves when the editor takes over. Nothing here is editable.
//
// Each render numbers its elements' keys from 0, so two renders side by side
// can hand React the same key twice (a one-block title and a one-block rest
// both come back as key 1); the fragments keep the two apart.
const StaticDocumentContent: FC<Properties> = ({
  content,
  extensions,
  editedLabel,
  hasPlaceholders,
}) => {
  const [firstBlock, ...restBlocks] = content.content ?? [];

  return (
    <div className="document-content">
      <Fragment key="first-block">
        {firstBlock !== undefined &&
          render(
            { type: "doc", content: [firstBlock] },
            extensions,
            hasPlaceholders,
          )}
      </Fragment>
      {editedLabel !== "" && (
        <p aria-hidden="true" className="document-edited-label">
          {editedLabel}
        </p>
      )}
      <Fragment key="rest-blocks">
        {render(
          { type: "doc", content: restBlocks },
          extensions,
          hasPlaceholders,
        )}
      </Fragment>
    </div>
  );
};

export { StaticDocumentContent };
