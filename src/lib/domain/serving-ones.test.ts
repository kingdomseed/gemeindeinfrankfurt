import { describe, expect, it } from "vitest";

import {
  buildServiceCandidates,
  filterAvailableCandidates,
  normalizePersonName,
  registrationPeople,
  suggestRegistrationMatches,
} from "./serving-ones";

describe("normalizePersonName", () => {
  it("trims, collapses inner whitespace, and lowercases", () => {
    expect(normalizePersonName("  Lukas   Example  ")).toBe("lukas example");
  });
});

describe("registrationPeople", () => {
  it("extracts primary and shared-partner registrants from active registrations only", () => {
    const people = registrationPeople([
      {
        id: "r1",
        status: "active",
        seat_type: "shared",
        first_name: "Anna",
        last_name: "Beispiel",
        partner_first_name: "Peter",
        partner_last_name: "Beispiel",
      },
      {
        id: "r2",
        status: "cancelled",
        seat_type: "full_time",
        first_name: "Gone",
        last_name: "Person",
        partner_first_name: null,
        partner_last_name: null,
      },
      {
        id: "r3",
        status: "active",
        seat_type: "full_time",
        first_name: "Clara",
        last_name: "Test",
        partner_first_name: null,
        partner_last_name: null,
      },
    ]);

    expect(people).toEqual([
      { registrationId: "r1", slot: "primary", name: "Anna Beispiel" },
      { registrationId: "r1", slot: "partner", name: "Peter Beispiel" },
      { registrationId: "r3", slot: "primary", name: "Clara Test" },
    ]);
  });
});

describe("buildServiceCandidates & filterAvailableCandidates", () => {
  it("groups registered vs unregistered people, deduplicating coordinators already present", () => {
    const groups = buildServiceCandidates({
      registrants: [
        { registrationId: "r1", slot: "primary", name: "Lukas Example" },
        { registrationId: "r2", slot: "primary", name: "Clara Test" },
      ],
      coordinatorNames: ["Lukas Example", "Helper One", "Coord Extra"],
      servingOnes: [
        { id: "so1", name: "Helper One", registrationId: null, registrationSlot: null },
        { id: "so2", name: "Lukas Example", registrationId: "r1", registrationSlot: "primary" },
      ],
      locale: "de",
    });

    expect(groups.registered.map((c) => [c.value, c.name])).toEqual([
      ["reg:r2:primary", "Clara Test"],
      ["reg:r1:primary", "Lukas Example"],
    ]);
    expect(groups.unregistered.map((c) => [c.value, c.name])).toEqual([
      ["name:Coord Extra", "Coord Extra"],
      ["so:so1", "Helper One"],
    ]);

    const filtered = filterAvailableCandidates(groups, [
      {
        servingOneId: "so2",
        name: "Lukas Example",
        registrationId: "r1",
        registrationSlot: "primary",
      },
      {
        servingOneId: "so1",
        name: "Helper One",
        registrationId: null,
        registrationSlot: null,
      },
    ]);
    expect(filtered.registered.map((c) => c.name)).toEqual(["Clara Test"]);
    expect(filtered.unregistered.map((c) => c.name)).toEqual(["Coord Extra"]);
  });
});

describe("suggestRegistrationMatches", () => {
  it("puts exact and accent-folded token matches in suggested and everyone else in others", () => {
    const matches = suggestRegistrationMatches(
      "Jose",
      [
        { registrationId: "r1", slot: "primary", name: "Bernhard Weber" },
        { registrationId: "r2", slot: "primary", name: "José García" },
        { registrationId: "r3", slot: "partner", name: "Clara Weber" },
      ],
      "en",
    );

    expect(matches.suggested.map((p) => p.name)).toEqual(["José García"]);
    expect(matches.others.map((p) => p.name)).toEqual(["Bernhard Weber", "Clara Weber"]);
  });
});
