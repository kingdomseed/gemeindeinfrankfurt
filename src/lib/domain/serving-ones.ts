export type RegistrationSlot = "primary" | "partner";

export type RegistrantPerson = {
  registrationId: string;
  slot: RegistrationSlot;
  name: string;
};

export type ServingOneRecord = {
  id: string;
  name: string;
  registrationId: string | null;
  registrationSlot: RegistrationSlot | null;
};

export type ServiceResponsible = {
  servingOneId: string;
  name: string;
  registrationId: string | null;
  registrationSlot: RegistrationSlot | null;
};

export type ServiceCandidate = {
  value: string;
  name: string;
  servingOneId: string | null;
  registrationId: string | null;
  registrationSlot: RegistrationSlot | null;
};

export type ServiceCandidateGroups = {
  registered: readonly ServiceCandidate[];
  unregistered: readonly ServiceCandidate[];
};

export type RegistrationMatchGroups = {
  suggested: readonly RegistrantPerson[];
  others: readonly RegistrantPerson[];
};

type RegistrationRow = {
  id: string;
  status: string;
  seat_type: string;
  first_name: string;
  last_name: string;
  partner_first_name: string | null;
  partner_last_name: string | null;
};

function cleanName(name: string): string {
  return name.trim().replaceAll(/\s+/g, " ");
}

export function normalizePersonName(name: string): string {
  return cleanName(name).toLowerCase();
}

function foldedTokens(name: string): string[] {
  return cleanName(name)
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9\p{L}]+/u)
    .filter((token) => token.length >= 2);
}

// Active registrants eligible for service assignments (primary plus shared-seat partner).
export function registrationPeople(registrations: readonly RegistrationRow[]): RegistrantPerson[] {
  const people: RegistrantPerson[] = [];
  for (const r of registrations) {
    if (r.status !== "active") continue;
    const primary = cleanName(`${r.first_name} ${r.last_name}`);
    if (primary && primary !== "-") {
      people.push({ registrationId: r.id, slot: "primary", name: primary });
    }
    if (r.seat_type === "shared" && r.partner_first_name && r.partner_last_name) {
      const partner = cleanName(`${r.partner_first_name} ${r.partner_last_name}`);
      if (partner && partner !== "-") {
        people.push({ registrationId: r.id, slot: "partner", name: partner });
      }
    }
  }
  return people;
}

// Groups available service assignment candidates into registered people and
// unregistered people (existing unlinked serving ones plus coordinators not yet registered).
export function buildServiceCandidates(opts: {
  registrants: readonly RegistrantPerson[];
  coordinatorNames: readonly string[];
  servingOnes: readonly ServingOneRecord[];
  locale: string;
}): ServiceCandidateGroups {
  const compare = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, opts.locale);

  const registered: ServiceCandidate[] = opts.registrants.map((person) => ({
    value: `reg:${person.registrationId}:${person.slot}`,
    name: person.name,
    servingOneId: null,
    registrationId: person.registrationId,
    registrationSlot: person.slot,
  }));

  const registeredNames = new Set(registered.map((person) => normalizePersonName(person.name)));
  const unregistered: ServiceCandidate[] = [];
  const unregisteredNames = new Set<string>();

  for (const so of opts.servingOnes) {
    if (so.registrationId !== null) continue;
    const norm = normalizePersonName(so.name);
    if (!norm || unregisteredNames.has(norm)) continue;
    unregisteredNames.add(norm);
    unregistered.push({
      value: `so:${so.id}`,
      name: cleanName(so.name),
      servingOneId: so.id,
      registrationId: null,
      registrationSlot: null,
    });
  }

  for (const coordName of opts.coordinatorNames) {
    const clean = cleanName(coordName);
    const norm = normalizePersonName(clean);
    if (!norm || registeredNames.has(norm) || unregisteredNames.has(norm)) continue;
    unregisteredNames.add(norm);
    unregistered.push({
      value: `name:${clean}`,
      name: clean,
      servingOneId: null,
      registrationId: null,
      registrationSlot: null,
    });
  }

  return {
    registered: registered.toSorted(compare),
    unregistered: unregistered.toSorted(compare),
  };
}

// Excludes candidates who are already assigned to the service.
export function filterAvailableCandidates(
  groups: ServiceCandidateGroups,
  assigned: readonly ServiceResponsible[],
): ServiceCandidateGroups {
  const assignedIds = new Set(assigned.map((a) => a.servingOneId));
  const assignedRegSlots = new Set(
    assigned
      .filter((a) => a.registrationId !== null && a.registrationSlot !== null)
      .map((a) => `${a.registrationId}:${a.registrationSlot}`),
  );
  const assignedNames = new Set(assigned.map((a) => normalizePersonName(a.name)));

  const isFree = (candidate: ServiceCandidate) => {
    if (candidate.servingOneId !== null && assignedIds.has(candidate.servingOneId)) {
      return false;
    }
    if (
      candidate.registrationId !== null &&
      candidate.registrationSlot !== null &&
      assignedRegSlots.has(`${candidate.registrationId}:${candidate.registrationSlot}`)
    ) {
      return false;
    }
    if (candidate.servingOneId === null && candidate.registrationId === null) {
      return !assignedNames.has(normalizePersonName(candidate.name));
    }
    return true;
  };

  return {
    registered: groups.registered.filter(isFree),
    unregistered: groups.unregistered.filter(isFree),
  };
}

// Ranks active registrants for manual linking: probable name/token matches first,
// then everyone else alphabetically.
export function suggestRegistrationMatches(
  unlinkedName: string,
  registrants: readonly RegistrantPerson[],
  locale: string,
): RegistrationMatchGroups {
  const targetNorm = normalizePersonName(unlinkedName);
  const targetTokens = new Set(foldedTokens(unlinkedName));

  const scored = registrants.map((person) => {
    const exact = normalizePersonName(person.name) === targetNorm;
    const overlap = foldedTokens(person.name).filter((t) => targetTokens.has(t)).length;
    return { person, exact, overlap };
  });

  const suggested = scored
    .filter((entry) => entry.exact || entry.overlap > 0)
    .toSorted(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        b.overlap - a.overlap ||
        a.person.name.localeCompare(b.person.name, locale),
    )
    .map((entry) => entry.person);

  const suggestedSet = new Set(suggested.map((p) => `${p.registrationId}:${p.slot}`));
  const others = registrants
    .filter((p) => !suggestedSet.has(`${p.registrationId}:${p.slot}`))
    .toSorted((a, b) => a.name.localeCompare(b.name, locale));

  return { suggested, others };
}
