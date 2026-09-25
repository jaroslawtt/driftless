import { describe, expect, it } from "vitest";
import { getDocumentLabels } from "./get-document-labels.helper";

const NOW = new Date("2026-09-25T12:00:00.000Z");

const ago = (milliseconds: number): string => {
  return new Date(NOW.getTime() - milliseconds).toISOString();
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("getDocumentLabels", () => {
  it.each([
    [ago(0), "Edited just now", "Just now"],
    [ago(59_000), "Edited just now", "Just now"],
    // Часы клиента и сервера расходятся: будущее — тоже «только что».
    [ago(-5000), "Edited just now", "Just now"],
    [ago(MINUTE), "Edited 1 minute ago", "1 minute ago"],
    [ago(2 * MINUTE + 5000), "Edited 2 minutes ago", "2 minutes ago"],
    [ago(3 * HOUR), "Edited 3 hours ago", "3 hours ago"],
    [ago(DAY), "Edited yesterday", "Yesterday"],
    [ago(6 * DAY), "Edited 6 days ago", "6 days ago"],
    ["2026-09-14T08:00:00.000Z", "Edited 14 Sep", "14 Sep"],
    ["2025-12-31T23:00:00.000Z", "Edited 31 Dec 2025", "31 Dec 2025"],
  ])("правка %s — %s", (updatedAt, editedLabel, recentLabel) => {
    const labels = getDocumentLabels(
      { createdAt: "2026-01-14T10:00:00.000Z", updatedAt },
      NOW,
    );

    expect(labels.editedLabel).toBe(editedLabel);
    expect(labels.recentLabel).toBe(recentLabel);
  });

  it.each([
    ["2026-01-14T10:00:00.000Z", "Created 14 Jan"],
    ["2025-09-14T10:00:00.000Z", "Created 14 Sep 2025"],
    // Дата по UTC: сервер не знает часового пояса читателя.
    ["2026-09-24T23:30:00.000Z", "Created 24 Sep"],
  ])("создан %s — %s", (createdAt, createdLabel) => {
    expect(
      getDocumentLabels({ createdAt, updatedAt: createdAt }, NOW).createdLabel,
    ).toBe(createdLabel);
  });
});
