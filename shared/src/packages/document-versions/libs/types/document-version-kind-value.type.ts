import { type DocumentVersionKind } from "../constants/constants";
type DocumentVersionKindValue =
  (typeof DocumentVersionKind)[keyof typeof DocumentVersionKind];
export { type DocumentVersionKindValue };
