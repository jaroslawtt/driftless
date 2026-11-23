import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { NewDocumentEditorPage } from "~/_pages/document-editor/document-editor";

// A static segment: App Router matches it before the dynamic [id] sibling,
// so "new" never reaches the document page as an unknown id.
const metadata = {
  title: `New document · ${PRODUCT_NAME}`,
} satisfies Metadata;

export { metadata };
export default NewDocumentEditorPage;
