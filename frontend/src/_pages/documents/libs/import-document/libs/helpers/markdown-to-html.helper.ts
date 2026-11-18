import { toHtml } from "hast-util-to-html";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toHast } from "mdast-util-to-hast";
import { gfm } from "micromark-extension-gfm";

type MarkdownHtml = {
  html: string;
  // Raw HTML nodes of the text (a tag, a comment, a block), not imported.
  htmlFragments: number;
};

type Parent = { children?: Parent[]; type: string };

const countHtmlNodes = (root: Parent): number => {
  let count = 0;
  const stack: Parent[] = [root];

  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node.type === "html") {
      count += 1;
    }

    stack.push(...(node.children ?? []));
  }

  return count;
};

// Markdown → HTML text (ADR-0025, decision 2): GFM tables, task lists,
// strikethrough and autolinks. Raw HTML inside the text is never read:
// `allowDangerousHtml` stays off, so mdast-util-to-hast drops the `html`
// nodes and they are only counted for the report.
const markdownToHtml = (markdown: string): MarkdownHtml => {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });

  return {
    html: toHtml(toHast(tree, { allowDangerousHtml: false })),
    htmlFragments: countHtmlNodes(tree),
  };
};

export { markdownToHtml };
