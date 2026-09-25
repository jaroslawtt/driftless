import { type DocumentResponseDto } from "@shared/index";
import {
  capitalize,
  getDateLabel,
  getRelativeTimeLabel,
} from "~/libs/helpers/helpers";

type DocumentLabels = {
  // Under the title: "Edited 5 minutes ago".
  editedLabel: string;
  // In the status bar, before the version: "Created 14 Sep".
  createdLabel: string;
  // Under the title in the sidebar's Recent list: "5 minutes ago".
  recentLabel: string;
};

// The editor's labels for one document, from its dates at the moment the
// page is drawn.
const getDocumentLabels = (
  {
    createdAt,
    updatedAt,
  }: Pick<DocumentResponseDto, "createdAt" | "updatedAt">,
  now: Date,
): DocumentLabels => {
  const edited = getRelativeTimeLabel(updatedAt, now);

  return {
    editedLabel: `Edited ${edited}`,
    createdLabel: `Created ${getDateLabel(new Date(createdAt), now)}`,
    recentLabel: capitalize(edited),
  };
};

export { getDocumentLabels };
