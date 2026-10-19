import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrashPurgeDays } from "./get-trash-purge-days.helper";

describe("getTrashPurgeDays", () => {
  // Местный пояс процесса — Europe/Kyiv (UTC+3): счёт обязан остаться UTC.
  beforeEach(() => {
    vi.stubEnv("TZ", "Europe/Kyiv");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    // [trashedAt, now, дней до очистки]
    ["2026-10-20T11:55:00.000Z", "2026-10-20T12:00:00.000Z", 30],
    ["2026-10-19T12:30:00.000Z", "2026-10-20T12:00:00.000Z", 29],
    // Срок 21 Oct 22:00 UTC — в Киеве 22 Oct 01:00; по UTC это завтра.
    ["2026-09-21T22:00:00.000Z", "2026-10-20T12:00:00.000Z", 1],
    // В 23:30 UTC срок в 00:30 UTC следующего дня — завтра, хотя до него час.
    ["2026-09-21T00:30:00.000Z", "2026-10-20T23:30:00.000Z", 1],
    // Срок сегодня позже.
    ["2026-09-20T23:45:00.000Z", "2026-10-20T23:30:00.000Z", 0],
    // Срок прошёл, очистка ещё не дошла — 0, не -1.
    ["2026-09-20T11:00:00.000Z", "2026-10-20T12:00:00.000Z", 0],
    ["2026-09-19T20:00:00.000Z", "2026-10-20T12:00:00.000Z", 0],
  ])("удалён %s, сейчас %s — %i", (trashedAt, now, days) => {
    expect(new Date(now).getTimezoneOffset()).toBe(-180);
    expect(getTrashPurgeDays(trashedAt, new Date(now))).toBe(days);
  });
});
