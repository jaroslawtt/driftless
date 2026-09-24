import { z } from "zod";
import { isStorableText } from "../helpers/is-storable-text/is-storable-text.helper";
import { documentContent } from "./document-content.validation-schema";

// POST /documents. The title is a fallback: the backend stores the text of
// the content's first heading when there is one (ADR-0007, decision 2).
const documentCreate = z.strictObject({
  title: z.string().refine(isStorableText),
  content: documentContent,
});

export { documentCreate };
