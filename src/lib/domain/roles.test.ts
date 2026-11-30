import { describe, expect, it } from "vitest";

import { spaceSections } from "./links";
import {
  allowedSectionsForRole,
  canAccessSection,
  configurableSections,
  defaultRoleTabPermissions,
  firstAllowedSection,
  normalizeConfigurableSectionList,
  normalizeSectionList,
  parseCoordinatorRole,
  resolveCoordinatorRole,
} from "./roles";

describe("coordinator roles and tab permissions", () => {
  it("parses known roles and falls back to coordinator", () => {
    expect(parseCoordinatorRole("admin")).toBe("admin");
    expect(parseCoordinatorRole("coordinator")).toBe("coordinator");
    expect(parseCoordinatorRole("helper")).toBe("helper");
    expect(parseCoordinatorRole("unknown")).toBe("coordinator");
    expect(parseCoordinatorRole(null)).toBe("coordinator");
    expect(resolveCoordinatorRole("helper", true)).toBe("admin");
    expect(resolveCoordinatorRole("helper", false)).toBe("helper");
  });

  it("normalizes section lists in canonical order, keeping configurableSections equal to non-AV spaceSections", () => {
    expect(configurableSections).toEqual(spaceSections.filter((s) => s !== "av"));
    expect(normalizeSectionList(["setup", "bogus", "av", "messages", "setup"])).toEqual([
      "messages",
      "av",
      "setup",
    ]);
    expect(normalizeConfigurableSectionList(["setup", "bogus", "av", "messages", "setup"])).toEqual(
      ["messages", "setup"],
    );
  });

  it("grants admins every section (including av) regardless of configured permissions", () => {
    const restricted = { coordinator: [], helper: [] };
    expect(allowedSectionsForRole("admin", restricted, false)).toEqual(spaceSections);
    expect(canAccessSection("admin", restricted, "setup", false)).toBe(true);
    expect(canAccessSection("admin", restricted, "av", false)).toBe(true);
    expect(firstAllowedSection("admin", restricted, false)).toBe("overview");
  });

  it("gates the av tab strictly to admins and servesAv members", () => {
    expect(allowedSectionsForRole("coordinator", defaultRoleTabPermissions, false)).toEqual(
      configurableSections,
    );
    expect(allowedSectionsForRole("coordinator", defaultRoleTabPermissions, true)).toEqual(
      spaceSections,
    );
    expect(canAccessSection("coordinator", defaultRoleTabPermissions, "av", false)).toBe(false);
    expect(canAccessSection("coordinator", defaultRoleTabPermissions, "av", true)).toBe(true);

    expect(allowedSectionsForRole("helper", defaultRoleTabPermissions, false)).toEqual([
      "messages",
    ]);
    expect(allowedSectionsForRole("helper", defaultRoleTabPermissions, true)).toEqual([
      "messages",
      "av",
    ]);
    expect(canAccessSection("helper", defaultRoleTabPermissions, "av", false)).toBe(false);
    expect(canAccessSection("helper", defaultRoleTabPermissions, "av", true)).toBe(true);
  });

  it("returns null or av fallback when a role has zero configurable sections", () => {
    const perms = { coordinator: ["overview"] as const, helper: [] as const };
    expect(firstAllowedSection("helper", perms, false)).toBeNull();
    expect(firstAllowedSection("helper", perms, true)).toBe("av");
    expect(canAccessSection("helper", perms, "messages", false)).toBe(false);
  });
});
