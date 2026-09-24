import { type AvatarTone } from "../enums/enums";
import { type ValueOf } from "./value-of.type";

// A person shown as an avatar next to a document: initials and one of the
// design's three fills.
type Collaborator = {
  initials: string;
  tone: ValueOf<typeof AvatarTone>;
};

export { type Collaborator };
