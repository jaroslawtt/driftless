import { type SpaceDto } from "@shared/index";
import { describe, expect, it } from "vitest";
import { getMovePlaces, getPlaceValue } from "./get-move-places.helper";

const NOW = "2026-11-15T00:00:00.000Z";

const folder = (id: string, name: string) => ({
  id,
  name,
  createdAt: NOW,
  updatedAt: NOW,
});

const SPACES: SpaceDto[] = [
  {
    id: "s1",
    name: "Plans",
    createdAt: NOW,
    updatedAt: NOW,
    access: "owner",
    owner: { fullName: "Ada Lovelace" },
    folders: [folder("f1", "Q4"), folder("f2", "Roadmap")],
  },
  {
    id: "s2",
    name: "Notes",
    createdAt: NOW,
    updatedAt: NOW,
    access: "owner",
    owner: { fullName: "Ada Lovelace" },
    folders: [folder("f3", "Roadmap ideas")],
  },
];

const labels = (query: string): string[] => {
  return getMovePlaces(SPACES, query).map(({ label }) => label);
};

describe("getMovePlaces", () => {
  it("без текста: No space, затем каждое пространство и его папки", () => {
    expect(labels("")).toEqual([
      "No space",
      "Plans",
      "Q4",
      "Roadmap",
      "Notes",
      "Roadmap ideas",
    ]);
  });

  it("совпавшее пространство держит все свои папки", () => {
    expect(labels("plans")).toEqual(["Plans", "Q4", "Roadmap"]);
  });

  it("пространство без совпадения остаётся с совпавшими папками, без регистра", () => {
    expect(labels("ROAD")).toEqual([
      "Plans",
      "Roadmap",
      "Notes",
      "Roadmap ideas",
    ]);
  });

  it("No space находится по тексту; ничего не совпало — пусто", () => {
    expect(labels("no sp")).toEqual(["No space"]);
    expect(labels("zzz")).toEqual([]);
  });

  it("место в запросе переноса: No space — оба null, папка — оба id", () => {
    const places = getMovePlaces(SPACES, "");

    expect(places.map(({ place }) => place)).toEqual([
      { spaceId: null, folderId: null },
      { spaceId: "s1", folderId: null },
      { spaceId: "s1", folderId: "f1" },
      { spaceId: "s1", folderId: "f2" },
      { spaceId: "s2", folderId: null },
      { spaceId: "s2", folderId: "f3" },
    ]);
  });

  it("getPlaceValue совпадает со значениями списка", () => {
    const places = getMovePlaces(SPACES, "");

    for (const { value, place } of places) {
      expect(getPlaceValue(place)).toBe(value);
    }
  });

  it("пространство, куда пользователя пригласили, не предлагается", () => {
    const invited: SpaceDto = {
      ...(SPACES[0] as SpaceDto),
      id: "s9",
      name: "Shared plans",
      access: "editor",
      owner: { fullName: "Grace Hopper" },
    };

    expect(
      getMovePlaces([...SPACES, invited], "").map(({ label }) => label),
    ).not.toContain("Shared plans");
    expect(getMovePlaces([invited], "").map(({ label }) => label)).toEqual([
      "No space",
    ]);
  });
});
