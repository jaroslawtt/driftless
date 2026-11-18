// A tiny DOCX built in memory, for the tests of the DOCX import.
import { zipSync } from "fflate";

// A 1x1 PNG.
export const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (character) => character.charCodeAt(0),
);

export const encode = (text: string): Uint8Array =>
  new TextEncoder().encode(text);
export const W = String.raw`xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`;
export const R = String.raw`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`;

export const paragraph = (text: string, style?: string, extra = ""): string => {
  const properties =
    style === undefined
      ? ""
      : `<w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>`;

  return `<w:p>${properties}<w:r><w:t>${text}</w:t></w:r></w:p>`;
};

export const picture = String.raw`<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture 1" descr="A dot"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="dot.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

export const buildDocx = ({
  body,
  extra = {},
}: {
  body: string;
  extra?: Record<string, string>;
}): Uint8Array => {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": encode(
      String.raw`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    ),
    "_rels/.rels": encode(
      String.raw`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/_rels/document.xml.rels": encode(
      String.raw`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>`,
    ),
    "word/styles.xml": encode(
      `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style></w:styles>`,
    ),
    "word/numbering.xml": encode(
      `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    ),
    "word/media/image1.png": PNG,
    "word/document.xml": encode(
      `<?xml version="1.0"?><w:document ${W} ${R}><w:body>${body}</w:body></w:document>`,
    ),
  };

  for (const [name, content] of Object.entries(extra)) {
    files[name] = encode(content);
  }

  return zipSync(files);
};

export const list = String.raw`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>`;
export const table = `<w:tbl><w:tr><w:tc>${paragraph("Cell A")}</w:tc><w:tc>${paragraph("Cell B")}</w:tc></w:tr></w:tbl>`;
export const bold =
  "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Strong</w:t></w:r></w:p>";
