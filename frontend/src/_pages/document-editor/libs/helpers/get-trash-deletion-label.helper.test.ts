import { describe, expect, it } from "vitest";
import { getTrashDeletionLabel } from "./get-trash-deletion-label.helper";

describe("getTrashDeletionLabel", () => {
  const now = new Date("2026-10-19T12:00:00.000Z");

  it("через 30 дней после удаления, дата UTC без года в этом году", () => {
    expect(getTrashDeletionLabel("2026-10-19T08:00:00.000Z", now)).toBe(
      "18 Nov",
    );
  });

  it("считает дату в UTC: 23:30 UTC — тот же день, не следующий", () => {
    expect(getTrashDeletionLabel("2026-10-01T23:30:00.000Z", now)).toBe(
      "31 Oct",
    );
  });

  it("в следующем году — с годом", () => {
    expect(getTrashDeletionLabel("2026-12-15T10:00:00.000Z", now)).toBe(
      "14 Jan 2027",
    );
  });
});
