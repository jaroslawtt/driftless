import { type Extensions, type JSONContent } from "@tiptap/react";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import { type FC, type ReactNode } from "react";

type Properties = {
  content: JSONContent;
  extensions: Extensions;
  editedLabel: string;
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
    <li data-checked={isChecked}>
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

const render = (content: JSONContent, extensions: Extensions): ReactNode => {
  return renderToReactElement({
    content,
    extensions,
    options: {
      nodeMapping: {
        taskItem: ({ node, children }) => (
          <StaticTaskItem node={node}>{children}</StaticTaskItem>
        ),
      },
    },
  });
};

// The document as plain HTML, for the server render and the first frame,
// before the editor exists (it is created after mount). Same blocks, same
// .document-content styles, the edited label after the first block as the
// editor's widget puts it — so the page opens with its text and nothing
// moves when the editor takes over. Nothing here is editable.
const StaticDocumentContent: FC<Properties> = ({
  content,
  extensions,
  editedLabel,
}) => {
  const [firstBlock, ...restBlocks] = content.content ?? [];

  return (
    <div className="document-content">
      {firstBlock !== undefined &&
        render({ type: "doc", content: [firstBlock] }, extensions)}
      <p aria-hidden="true" className="document-edited-label">
        {editedLabel}
      </p>
      {render({ type: "doc", content: restBlocks }, extensions)}
    </div>
  );
};

export { StaticDocumentContent };
