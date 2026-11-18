// The styles of an exported HTML file, inline so the file stands alone (the
// CSP of the file allows no other source). A plain subset of the editor's
// `.document-content` rules in the frontend's globals.css: the same markup
// classes, light colours as literal values since the file has no theme tokens.
const DOCUMENT_EXPORT_STYLE = `
body { margin: 0; background: #fff; color: #171717; font: 16px/1.6 system-ui, sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 32px 20px; }
h1, h2, h3 { line-height: 1.25; }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #d4d4d4; color: #404040; }
code { font-family: ui-monospace, monospace; background: #f5f5f5; padding: 0.1em 0.3em; border-radius: 4px; }
pre { background: #f5f5f5; padding: 12px 16px; border-radius: 8px; overflow-x: auto; white-space: pre; }
pre code { background: none; padding: 0; }
hr { border: 0; border-top: 1px solid #d4d4d4; margin: 1.5em 0; }
ul[data-type="taskList"] { list-style: none; padding-left: 0; }
ul[data-type="taskList"] li > label { margin-right: 0.5em; }
ul[data-type="taskList"] li { display: flex; }
mark { padding: 0 0.15em; border-radius: 3px; }
mark[data-color="yellow"] { background: #fef08a; }
mark[data-color="green"] { background: #bbf7d0; }
mark[data-color="blue"] { background: #bfdbfe; }
mark[data-color="red"] { background: #fecaca; }
mark[data-color="purple"] { background: #e9d5ff; }
aside[data-type="callout"] { margin: 1em 0; padding: 8px 16px; border-left: 4px solid; border-radius: 6px; }
aside[data-type="callout"][data-variant="info"] { background: #f5f9ff; border-color: #3b82f6; }
aside[data-type="callout"][data-variant="warning"] { background: #fffbeb; border-color: #d97706; }
.tableWrapper { overflow-x: auto; margin: 1em 0; }
table { border-collapse: collapse; }
th, td { border: 1px solid #a3a3a3; padding: 6px 10px; vertical-align: top; }
th { background: #f5f5f5; text-align: left; }
.document-image img { max-width: 100%; height: auto; }
.document-image-unavailable, .document-file-unavailable { color: #525252; font-style: italic; }
.document-file { display: flex; gap: 12px; align-items: center; border: 1px solid #d4d4d4; border-radius: 8px; padding: 8px 12px; margin: 1em 0; }
.document-file-size { color: #525252; font-size: 0.875em; }
`;

export { DOCUMENT_EXPORT_STYLE };
