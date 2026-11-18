import { DocumentNodeType } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentExportOptions,
  type DocumentExportResult,
  type DocumentInlineNode,
  type DocumentMark,
  type DocumentTableCellNode,
} from "../../types/types";
import { createExportAttachmentCollector } from "../create-export-attachment-collector/create-export-attachment-collector.helper";
import { getDocumentTitle } from "../get-document-title/get-document-title.helper";
import { getLinkHref } from "../get-link-href/get-link-href.helper";
import { DOCUMENT_EXPORT_STYLE } from "./document-export-style.constant";

type Collector = ReturnType<typeof createExportAttachmentCollector>;

// No script, no outside address: only the file's own folder and `data:`
// images, and the inline style (ADR-0025, spec "Границы и безопасность").
const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

const CALLOUT_LABELS = { info: "Info", warning: "Warning" } as const;

// The width of a column without one, as the editor's colgroup writes it.
const COLUMN_MIN_WIDTH = 80;

const escapeHtml = (value: string): string => {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/"/g, "&quot;")
    .replaceAll("'", "&#39;");
};

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getAttributes = (
  attributes: Record<string, null | number | string | undefined>,
): string => {
  return Object.entries(attributes)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => ` ${name}="${escapeHtml(String(value))}"`)
    .join("");
};

const getAlignAttributes = (textAlign: string | undefined): string => {
  return textAlign === undefined
    ? ""
    : getAttributes({ style: `text-align: ${textAlign};` });
};

// Exhaustive over DocumentMark: a new mark without a branch is a compile
// error.
const wrapMark = (mark: DocumentMark, inner: string): string => {
  switch (mark.type) {
    case "bold": {
      return `<strong>${inner}</strong>`;
    }

    case "italic": {
      return `<em>${inner}</em>`;
    }

    case "strike": {
      return `<s>${inner}</s>`;
    }

    case "underline": {
      return `<u>${inner}</u>`;
    }

    case "code": {
      return `<code translate="no">${inner}</code>`;
    }

    case "highlight": {
      return `<mark${getAttributes({ "data-color": mark.attrs.color })}>${inner}</mark>`;
    }

    case "link": {
      const href = getLinkHref(mark.attrs.href);

      return href === null
        ? inner
        : `<a${getAttributes({ target: "_blank", rel: "noopener noreferrer nofollow", href })}>${inner}</a>`;
    }

    default: {
      const exhaustive: never = mark;

      return exhaustive;
    }
  }
};

const getInline = (nodes: DocumentInlineNode[] | undefined): string => {
  return (nodes ?? [])
    .map((node) => {
      switch (node.type) {
        case "hardBreak": {
          return "<br>";
        }

        case "text": {
          return (node.marks ?? []).reduce(
            (inner, mark) => wrapMark(mark, inner),
            escapeHtml(node.text),
          );
        }

        default: {
          const exhaustive: never = node;

          return exhaustive;
        }
      }
    })
    .join("");
};

const getCell = (cell: DocumentTableCellNode): string => {
  const tag = cell.type === "tableHeader" ? "th" : "td";
  const { colspan, rowspan, colwidth } = cell.attrs;
  const attributes = getAttributes({
    ...(tag === "th" ? { scope: "col" } : {}),
    colspan,
    rowspan,
    colwidth: colwidth === null ? null : colwidth.join(","),
  });

  return `<${tag}${attributes}>${cell.content.map(getParagraph).join("")}</${tag}>`;
};

const getParagraph = (
  node: Extract<DocumentBlockNode, { type: "paragraph" }>,
): string => {
  return `<p${getAlignAttributes(node.attrs?.textAlign)}>${getInline(node.content)}</p>`;
};

// One <col> per column of the first row, the widths the cells carry (the
// editor's colgroup, so the table has its widths back).
const getColgroup = (
  node: Extract<DocumentBlockNode, { type: "table" }>,
): string => {
  const widths: (number | undefined)[] = [];

  for (const row of node.content) {
    let column = 0;

    for (const cell of row.content ?? []) {
      for (let offset = 0; offset < cell.attrs.colspan; offset += 1) {
        const width = cell.attrs.colwidth?.[offset];

        if (widths[column + offset] === undefined && width !== undefined) {
          widths[column + offset] = width > 0 ? width : undefined;
        }
      }

      column += cell.attrs.colspan;
    }

    widths.length = Math.max(widths.length, column);
  }

  const cols = Array.from({ length: widths.length }, (_, index) => {
    const width = widths[index];

    return `<col${getAttributes({
      style:
        width === undefined
          ? `min-width: ${COLUMN_MIN_WIDTH}px;`
          : `width: ${width}px;`,
    })}>`;
  });

  return `<colgroup>${cols.join("")}</colgroup>`;
};

// Exhaustive over DocumentBlockNode: a new block without a branch is a
// compile error. The markup is what `renderHTML` of the editor's extensions
// writes, so the editor reads the file back (ADR-0025).
const getBlock = (node: DocumentBlockNode, collector: Collector): string => {
  const blocks = (nodes: DocumentBlockNode[]): string => {
    return nodes.map((child) => getBlock(child, collector)).join("");
  };

  switch (node.type) {
    case "paragraph": {
      return getParagraph(node);
    }

    case "heading": {
      const tag = `h${node.attrs.level}`;

      return `<${tag}${getAlignAttributes(node.attrs.textAlign)}>${getInline(node.content)}</${tag}>`;
    }

    case "blockquote": {
      return `<blockquote>${blocks(node.content)}</blockquote>`;
    }

    case "bulletList": {
      return `<ul>${node.content.map((item) => `<li>${blocks(item.content)}</li>`).join("")}</ul>`;
    }

    case "orderedList": {
      const attributes = getAttributes({
        start: node.attrs.start === 1 ? undefined : node.attrs.start,
        type: node.attrs.type,
      });

      return `<ol${attributes}>${node.content.map((item) => `<li>${blocks(item.content)}</li>`).join("")}</ol>`;
    }

    case "taskList": {
      const items = node.content.map((item) => {
        const { checked } = item.attrs;
        const attributes = getAttributes({
          "data-checked": String(checked),
          "data-type": DocumentNodeType.TASK_ITEM,
        });
        const checkbox = `<input type="checkbox"${checked ? " checked" : ""} disabled>`;

        return `<li${attributes}><label>${checkbox}<span></span></label><div>${blocks(item.content)}</div></li>`;
      });

      return `<ul data-type="${DocumentNodeType.TASK_LIST}">${items.join("")}</ul>`;
    }

    case "horizontalRule": {
      return "<hr>";
    }

    case "codeBlock": {
      const code = (node.content ?? []).map((part) => part.text).join("");

      return `<pre><code class="language-${node.attrs.language}">${escapeHtml(code)}</code></pre>`;
    }

    case "callout": {
      const attributes = getAttributes({
        "data-type": DocumentNodeType.CALLOUT,
        role: "note",
        "data-variant": node.attrs.variant,
        "aria-label": CALLOUT_LABELS[node.attrs.variant],
      });

      return `<aside${attributes}>${blocks(node.content)}</aside>`;
    }

    case "table": {
      const rows = node.content.map(
        (row) => `<tr>${(row.content ?? []).map(getCell).join("")}</tr>`,
      );

      return `<div class="tableWrapper" tabindex="0" role="region" aria-label="Table"><table>${getColgroup(node)}<tbody>${rows.join("")}</tbody></table></div>`;
    }

    case "image": {
      const { attachmentId, alt } = node.attrs;
      const resolved = collector.resolve(
        attachmentId,
        alt === "" ? "image" : alt,
      );
      const attributes = getAttributes({
        class: "document-image",
        "data-type": DocumentNodeType.IMAGE,
        "data-attachment-id": attachmentId,
        "data-alt": alt,
        ...(resolved.isAvailable ? {} : { "data-unavailable": "true" }),
      });

      return resolved.isAvailable
        ? `<div${attributes}><img${getAttributes({ src: resolved.href, alt, loading: "lazy" })}></div>`
        : `<div${attributes}><span class="document-image-unavailable">File unavailable: ${escapeHtml(resolved.name)}</span></div>`;
    }

    case "file": {
      const { attachmentId, name, size } = node.attrs;
      const resolved = collector.resolve(attachmentId, name);
      const attributes = getAttributes({
        class: "document-file",
        "data-type": DocumentNodeType.FILE,
        "data-attachment-id": attachmentId,
        "data-name": name,
        "data-size": size,
      });
      const action = resolved.isAvailable
        ? `<a${getAttributes({ class: "document-file-download", href: resolved.href, download: name, rel: "noopener" })}>Download</a>`
        : `<span class="document-file-unavailable">File unavailable: ${escapeHtml(resolved.name)}</span>`;

      return `<div${attributes}><span class="document-file-name">${escapeHtml(name)}</span><span class="document-file-size">${formatBytes(size)}</span>${action}</div>`;
    }

    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};

// The document as one self-contained HTML file (ADR-0025): the editor's
// markup, an inline style, a Content-Security-Policy meta and no script.
// Text is escaped and a link goes through `getLinkHref`.
const contentToHtml = (
  content: DocumentContent,
  options: DocumentExportOptions,
): DocumentExportResult => {
  const collector = createExportAttachmentCollector(options);
  const body = content.content
    .map((block) => getBlock(block, collector))
    .join("\n");
  const title = getDocumentTitle({ content, fallback: "" });
  const html = [
    "<!DOCTYPE html>",
    `<html${getAttributes({ lang: "en" })}>`,
    "<head>",
    `<meta${getAttributes({ charset: "utf-8" })}>`,
    `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`,
    `<meta${getAttributes({ name: "viewport", content: "width=device-width, initial-scale=1" })}>`,
    `<title>${escapeHtml(title)}</title>`,
    `<style>${DOCUMENT_EXPORT_STYLE}</style>`,
    "</head>",
    `<body><main${getAttributes({ class: "document-content" })}>`,
    body,
    "</main></body>",
    "</html>",
    "",
  ].join("\n");

  return { text: html, assets: collector.assets, report: collector.report };
};

export { contentToHtml };
