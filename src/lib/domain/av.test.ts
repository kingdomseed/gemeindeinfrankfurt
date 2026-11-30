import { describe, expect, it } from "vitest";

import {
  avScheduleCoverage,
  avSlotKey,
  avStationPresets,
  buildAvCandidates,
  filterAvailableAvCandidates,
  findAvStationPreset,
  missingAvPresets,
} from "./av";

describe("AV station presets", () => {
  it("seeds webcast, zoom, sound_slides, translation_en, and translation_ru by default and offers Farsi as optional preset", () => {
    const defaults = avStationPresets.filter((p) => p.includedByDefault).map((p) => p.kind);
    expect(defaults).toEqual([
      "webcast",
      "zoom",
      "sound_slides",
      "translation_en",
      "translation_ru",
    ]);
    expect(findAvStationPreset("translation_fa")).toMatchObject({
      kind: "translation_fa",
      category: "translation",
      includedByDefault: false,
    });
    expect(missingAvPresets(defaults).map((p) => p.kind)).toEqual(["translation_fa"]);
    expect(missingAvPresets([])).toHaveLength(6);
  });
});

describe("AV candidate grouping and availability filtering", () => {
  const candidates = buildAvCandidates({
    registrants: [
      { registrationId: "r1", slot: "primary", name: "Anna Tech" },
      { registrationId: "r2", slot: "primary", name: "Bob Audio" },
      { registrationId: "r3", slot: "primary", name: "Clara Reg" },
    ],
    coordinatorNames: ["Bob Audio", "David Coord"],
    avCoordinatorNames: ["Anna Tech", "Evan AvOnly"],
    avServiceServingOnes: [
      {
        servingOneId: "so-trans",
        name: "Miriam Trans",
        registrationId: null,
        registrationSlot: null,
      },
    ],
    servingOnes: [
      { id: "so-trans", name: "Miriam Trans", registrationId: null, registrationSlot: null },
      { id: "so-other", name: "Zoe Unreg", registrationId: null, registrationSlot: null },
    ],
    locale: "en",
  });

  it("prioritizes AV & Translation team without duplicating people in Registered or Not registered", () => {
    expect(candidates.avTeam.map((c) => `${c.name}:${c.value}`)).toEqual([
      "Anna Tech:reg:r1:primary",
      "Evan AvOnly:name:Evan AvOnly",
      "Miriam Trans:so:so-trans",
    ]);
    expect(candidates.registered.map((c) => c.name)).toEqual(["Bob Audio", "Clara Reg"]);
    expect(candidates.unregistered.map((c) => c.name)).toEqual(["David Coord", "Zoe Unreg"]);
  });

  it("filters out already assigned candidates across all three groups", () => {
    const available = filterAvailableAvCandidates(candidates, [
      {
        servingOneId: "so-anna",
        name: "Anna Tech",
        registrationId: "r1",
        registrationSlot: "primary",
      },
      {
        servingOneId: "so-trans",
        name: "Miriam Trans",
        registrationId: null,
        registrationSlot: null,
      },
      {
        servingOneId: "so-david",
        name: "David Coord",
        registrationId: null,
        registrationSlot: null,
      },
    ]);

    expect(available.avTeam.map((c) => c.name)).toEqual(["Evan AvOnly"]);
    expect(available.registered.map((c) => c.name)).toEqual(["Bob Audio", "Clara Reg"]);
    expect(available.unregistered.map((c) => c.name)).toEqual(["Zoe Unreg"]);
  });
});

describe("avScheduleCoverage", () => {
  it("counts filled slots and fully covered sessions", () => {
    const sessions = [{ id: "s1" }, { id: "s2" }];
    const stations = [{ id: "st1" }, { id: "st2" }];
    const person = {
      servingOneId: "so1",
      name: "Alice",
      registrationId: null,
      registrationSlot: null,
    };

    expect(
      avScheduleCoverage(sessions, stations, {
        [avSlotKey("s1", "st1")]: [person],
        [avSlotKey("s1", "st2")]: [person],
        [avSlotKey("s2", "st1")]: [person],
      }),
    ).toEqual({
      filledSlots: 3,
      totalSlots: 4,
      coveredSessions: 1,
      totalSessions: 2,
    });
  });
});
