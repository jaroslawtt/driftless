import { z } from "zod";

// ISO 8601: JSON has no Date.
const spaceFolder = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// A space with its folders, oldest first. Only the owner's spaces are listed
// until ticket 03 adds members.
const space = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  folders: z.array(spaceFolder),
});

const spaceList = z.object({ spaces: z.array(space) });

export { space, spaceFolder, spaceList };
