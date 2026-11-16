import { type DocumentAccessValue } from "@shared/index";

// A space as the repository reads it back, with the caller's access to it
// and its owner's full name (never an email).
type SpaceObject = {
  access: DocumentAccessValue;
  createdAt: Date;
  id: string;
  name: string;
  ownerFullName: string;
  ownerId: string;
  updatedAt: Date;
};

export { type SpaceObject };
