import { ApiPath, SpacesApiPath } from "@shared/index";

// The path of a space route with its ids put in (`:id`, `:folderId`).
const getSpacesApiPath = (
  template: (typeof SpacesApiPath)[keyof typeof SpacesApiPath],
  ids: { id?: string; folderId?: string } = {},
): string => {
  const path = template
    .replace(":id", ids.id ?? "")
    .replace(":folderId", ids.folderId ?? "");

  return `${ApiPath.SPACES}${path === "/" ? "" : path}`;
};

export { getSpacesApiPath };
