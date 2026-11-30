import {
  normalizePersonName,
  type RegistrantPerson,
  type RegistrationSlot,
  type ServingOneRecord,
} from "./serving-ones";

export const avStationKinds = [
  "webcast",
  "zoom",
  "sound_slides",
  "translation_en",
  "translation_ru",
  "translation_fa",
] as const;
export type AvStationKind = (typeof avStationKinds)[number];

export const avStationCategories = ["av", "translation"] as const;
export type AvStationCategory = (typeof avStationCategories)[number];

export type AvStationPreset = {
  kind: AvStationKind;
  category: AvStationCategory;
  defaultName: string;
  sortOrder: number;
  includedByDefault: boolean;
};

export const avStationPresets: readonly AvStationPreset[] = [
  {
    kind: "webcast",
    category: "av",
    defaultName: "Webcast",
    sortOrder: 1,
    includedByDefault: true,
  },
  { kind: "zoom", category: "av", defaultName: "Zoom", sortOrder: 2, includedByDefault: true },
  {
    kind: "sound_slides",
    category: "av",
    defaultName: "Ton & Folien",
    sortOrder: 3,
    includedByDefault: true,
  },
  {
    kind: "translation_en",
    category: "translation",
    defaultName: "Übersetzung: Englisch",
    sortOrder: 4,
    includedByDefault: true,
  },
  {
    kind: "translation_ru",
    category: "translation",
    defaultName: "Übersetzung: Russisch",
    sortOrder: 5,
    includedByDefault: true,
  },
  {
    kind: "translation_fa",
    category: "translation",
    defaultName: "Übersetzung: Farsi",
    sortOrder: 6,
    includedByDefault: false,
  },
];

export type AvStation = {
  id: string;
  kind: AvStationKind | null;
  category: AvStationCategory;
  name: string;
  sortOrder: number;
};

export type AvAssignedPerson = {
  servingOneId: string;
  name: string;
  registrationId: string | null;
  registrationSlot: RegistrationSlot | null;
};

export type AvCandidate = {
  value: string;
  name: string;
  servingOneId: string | null;
  registrationId: string | null;
  registrationSlot: RegistrationSlot | null;
};

export type AvCandidateGroups = {
  avTeam: readonly AvCandidate[];
  registered: readonly AvCandidate[];
  unregistered: readonly AvCandidate[];
};

export function avSlotKey(sessionId: string, stationId: string): string {
  return `${sessionId}:${stationId}`;
}

export function findAvStationPreset(kind: AvStationKind): AvStationPreset | null {
  return avStationPresets.find((preset) => preset.kind === kind) ?? null;
}

export function missingAvPresets(
  existingKinds: readonly (AvStationKind | null)[],
): readonly AvStationPreset[] {
  const present = new Set(existingKinds.filter((kind): kind is AvStationKind => kind !== null));
  return avStationPresets.filter((preset) => !present.has(preset.kind));
}

function slotKey(registrationId: string, slot: RegistrationSlot): string {
  return `${registrationId}:${slot}`;
}

// Groups AV scheduling candidates into AV & Translation team (shown first),
// other registered participants, and other unregistered serving ones/coordinators.
export function buildAvCandidates(opts: {
  registrants: readonly RegistrantPerson[];
  coordinatorNames: readonly string[];
  avCoordinatorNames: readonly string[];
  avServiceServingOnes: readonly AvAssignedPerson[];
  servingOnes: readonly ServingOneRecord[];
  locale: string;
}): AvCandidateGroups {
  const compare = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, opts.locale);

  const uniqueRegByNorm = new Map<string, RegistrantPerson | "ambiguous">();
  for (const person of opts.registrants) {
    const norm = normalizePersonName(person.name);
    if (!norm) continue;
    uniqueRegByNorm.set(norm, uniqueRegByNorm.has(norm) ? "ambiguous" : person);
  }

  const soByNorm = new Map<string, ServingOneRecord>();
  for (const so of opts.servingOnes) {
    const norm = normalizePersonName(so.name);
    if (norm && !soByNorm.has(norm)) soByNorm.set(norm, so);
  }

  const avTeam: AvCandidate[] = [];
  const usedSoIds = new Set<string>();
  const usedRegSlots = new Set<string>();
  const usedNorms = new Set<string>();

  for (const person of opts.avServiceServingOnes) {
    const norm = normalizePersonName(person.name);
    if (!norm || usedSoIds.has(person.servingOneId)) continue;
    usedSoIds.add(person.servingOneId);
    if (person.registrationId && person.registrationSlot) {
      usedRegSlots.add(slotKey(person.registrationId, person.registrationSlot));
    }
    usedNorms.add(norm);
    avTeam.push({
      value: `so:${person.servingOneId}`,
      name: person.name.trim().replaceAll(/\s+/g, " "),
      servingOneId: person.servingOneId,
      registrationId: person.registrationId,
      registrationSlot: person.registrationSlot,
    });
  }

  for (const rawName of opts.avCoordinatorNames) {
    const clean = rawName.trim().replaceAll(/\s+/g, " ");
    const norm = normalizePersonName(clean);
    if (!norm || usedNorms.has(norm)) continue;

    const existingSo = soByNorm.get(norm);
    if (existingSo && !usedSoIds.has(existingSo.id)) {
      usedSoIds.add(existingSo.id);
      if (existingSo.registrationId && existingSo.registrationSlot) {
        usedRegSlots.add(slotKey(existingSo.registrationId, existingSo.registrationSlot));
      }
      usedNorms.add(norm);
      avTeam.push({
        value: `so:${existingSo.id}`,
        name: existingSo.name,
        servingOneId: existingSo.id,
        registrationId: existingSo.registrationId,
        registrationSlot: existingSo.registrationSlot,
      });
      continue;
    }

    const regMatch = uniqueRegByNorm.get(norm);
    if (regMatch && regMatch !== "ambiguous") {
      const regKey = slotKey(regMatch.registrationId, regMatch.slot);
      if (!usedRegSlots.has(regKey)) {
        usedRegSlots.add(regKey);
        usedNorms.add(norm);
        avTeam.push({
          value: `reg:${regMatch.registrationId}:${regMatch.slot}`,
          name: regMatch.name,
          servingOneId: null,
          registrationId: regMatch.registrationId,
          registrationSlot: regMatch.slot,
        });
        continue;
      }
    }

    usedNorms.add(norm);
    avTeam.push({
      value: `name:${clean}`,
      name: clean,
      servingOneId: null,
      registrationId: null,
      registrationSlot: null,
    });
  }

  const registered: AvCandidate[] = [];
  const registeredNorms = new Set<string>();
  for (const person of opts.registrants) {
    const clean = person.name.trim().replaceAll(/\s+/g, " ");
    const norm = normalizePersonName(clean);
    if (norm) registeredNorms.add(norm);
    if (usedRegSlots.has(slotKey(person.registrationId, person.slot))) continue;
    registered.push({
      value: `reg:${person.registrationId}:${person.slot}`,
      name: clean,
      servingOneId: null,
      registrationId: person.registrationId,
      registrationSlot: person.slot,
    });
  }

  const unregistered: AvCandidate[] = [];
  const unregisteredNorms = new Set<string>();

  for (const so of opts.servingOnes) {
    if (so.registrationId !== null || usedSoIds.has(so.id)) continue;
    const norm = normalizePersonName(so.name);
    if (!norm || usedNorms.has(norm) || unregisteredNorms.has(norm)) continue;
    unregisteredNorms.add(norm);
    unregistered.push({
      value: `so:${so.id}`,
      name: so.name.trim().replaceAll(/\s+/g, " "),
      servingOneId: so.id,
      registrationId: null,
      registrationSlot: null,
    });
  }

  for (const coordName of opts.coordinatorNames) {
    const clean = coordName.trim().replaceAll(/\s+/g, " ");
    const norm = normalizePersonName(clean);
    if (!norm || usedNorms.has(norm) || registeredNorms.has(norm) || unregisteredNorms.has(norm)) {
      continue;
    }
    unregisteredNorms.add(norm);
    unregistered.push({
      value: `name:${clean}`,
      name: clean,
      servingOneId: null,
      registrationId: null,
      registrationSlot: null,
    });
  }

  return {
    avTeam: avTeam.toSorted(compare),
    registered: registered.toSorted(compare),
    unregistered: unregistered.toSorted(compare),
  };
}

export function filterAvailableAvCandidates(
  groups: AvCandidateGroups,
  assigned: readonly AvAssignedPerson[],
): AvCandidateGroups {
  const assignedSoIds = new Set(assigned.map((person) => person.servingOneId));
  const assignedRegSlots = new Set(
    assigned
      .filter((person) => person.registrationId !== null && person.registrationSlot !== null)
      .map((person) => slotKey(person.registrationId ?? "", person.registrationSlot ?? "primary")),
  );
  const assignedNames = new Set(assigned.map((person) => normalizePersonName(person.name)));

  const isFree = (candidate: AvCandidate) => {
    if (candidate.servingOneId !== null && assignedSoIds.has(candidate.servingOneId)) {
      return false;
    }
    if (
      candidate.registrationId !== null &&
      candidate.registrationSlot !== null &&
      assignedRegSlots.has(slotKey(candidate.registrationId, candidate.registrationSlot))
    ) {
      return false;
    }
    if (candidate.servingOneId === null && candidate.registrationId === null) {
      return !assignedNames.has(normalizePersonName(candidate.name));
    }
    return true;
  };

  return {
    avTeam: groups.avTeam.filter(isFree),
    registered: groups.registered.filter(isFree),
    unregistered: groups.unregistered.filter(isFree),
  };
}

export function avScheduleCoverage(
  sessions: readonly { id: string }[],
  stations: readonly { id: string }[],
  assignmentsBySlot: Readonly<Record<string, readonly AvAssignedPerson[]>>,
): { filledSlots: number; totalSlots: number; coveredSessions: number; totalSessions: number } {
  const totalSessions = sessions.length;
  const totalSlots = totalSessions * stations.length;
  let filledSlots = 0;
  let coveredSessions = 0;

  for (const session of sessions) {
    let sessionCovered = stations.length > 0;
    for (const station of stations) {
      const assigned = assignmentsBySlot[avSlotKey(session.id, station.id)] ?? [];
      if (assigned.length > 0) filledSlots += 1;
      else sessionCovered = false;
    }
    if (sessionCovered) coveredSessions += 1;
  }

  return { filledSlots, totalSlots, coveredSessions, totalSessions };
}
