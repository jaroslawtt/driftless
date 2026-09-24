import { type DocumentResponseDto } from "@shared/index";

type DocumentLabels = {
  // Under the title: "Edited 5 minutes ago".
  editedLabel: string;
  // In the status bar, before the version: "Created 14 Sep".
  createdLabel: string;
  // Under the title in the sidebar's Recent list: "5 minutes ago".
  recentLabel: string;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const RELATIVE_TIME = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// Dates are read in UTC: the label is drawn on the server, which does not
// know the reader's time zone, and must come out the same in the browser.
// The month is en-US's short name ("Sep"; en-GB writes "Sept"), the order
// the design's ("14 Sep").
const MONTH = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

// A calendar date as the design writes it: "14 Sep", with the year when it
// is not this year's ("14 Sep 2025").
const getDateLabel = (date: Date, now: Date): string => {
  const dayMonth = `${date.getUTCDate()} ${MONTH.format(date)}`;

  return date.getUTCFullYear() === now.getUTCFullYear()
    ? dayMonth
    : `${dayMonth} ${date.getUTCFullYear()}`;
};

// How long ago a moment was, for "Edited …" and the sidebar's Recent list:
// "just now" under a minute, then minutes, hours and days ("5 minutes ago",
// "yesterday"), and from a week on the date itself ("14 Sep"). A moment in
// the future (a clock ahead of the server's) reads as "just now".
const getRelativeTimeLabel = (isoDate: string, now: Date): string => {
  const date = new Date(isoDate);
  const elapsed = now.getTime() - date.getTime();

  if (elapsed < MINUTE) {
    return "just now";
  }

  if (elapsed < HOUR) {
    return RELATIVE_TIME.format(-Math.floor(elapsed / MINUTE), "minute");
  }

  if (elapsed < DAY) {
    return RELATIVE_TIME.format(-Math.floor(elapsed / HOUR), "hour");
  }

  if (elapsed < WEEK) {
    return RELATIVE_TIME.format(-Math.floor(elapsed / DAY), "day");
  }

  return getDateLabel(date, now);
};

const capitalize = (text: string): string => {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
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
