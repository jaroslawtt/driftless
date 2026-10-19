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

  it("срок прошёл, а очистка ещё не дошла — сегодняшняя дата, не вчерашняя", () => {
    expect(getTrashDeletionLabel("2026-09-19T08:00:00.000Z", now)).toBe(
      "19 Oct",
    );
    expect(getTrashDeletionLabel("2026-09-18T20:00:00.000Z", now)).toBe(
      "19 Oct",
    );
  });

  // Те же пары, что у списка корзины (documents.test.tsx): «tomorrow» там —
  // завтрашняя дата здесь, «today» — сегодняшняя, «in 28 days» — через 28.
  it.each([
    ["2026-09-21T22:00:00.000Z", "2026-10-20T12:00:00.000Z", "21 Oct"],
    ["2026-09-21T00:30:00.000Z", "2026-10-20T23:30:00.000Z", "21 Oct"],
    ["2026-09-20T23:45:00.000Z", "2026-10-20T23:30:00.000Z", "20 Oct"],
    ["2026-09-19T20:00:00.000Z", "2026-10-20T12:00:00.000Z", "20 Oct"],
    ["2026-10-18T08:00:00.000Z", "2026-10-20T12:00:00.000Z", "17 Nov"],
  ])("удалён %s, сейчас %s — %s, как у списка", (trashedAt, at, label) => {
    expect(getTrashDeletionLabel(trashedAt, new Date(at))).toBe(label);
  });

  it("в следующем году — с годом", () => {
    expect(getTrashDeletionLabel("2026-12-15T10:00:00.000Z", now)).toBe(
      "14 Jan 2027",
    );
  });
});
