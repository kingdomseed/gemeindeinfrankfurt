import { spaceSections, type SectionKey } from "./links";

export const coordinatorRoles = ["admin", "coordinator", "helper"] as const;
export type CoordinatorRole = (typeof coordinatorRoles)[number];

export const configurableRoles = ["coordinator", "helper"] as const;
export type ConfigurableRole = (typeof configurableRoles)[number];

// Tabs configurable per role in Setup -> Team. "av" is excluded because it is
// strictly gated to Admins and members marked serves_av.
export const configurableSections = [
  "overview",
  "registrations",
  "outlines",
  "groups",
  "attendance",
  "messages",
  "testing",
  "services",
  "emails",
  "report",
  "setup",
] as const;
export type ConfigurableSectionKey = (typeof configurableSections)[number];

export type RoleTabPermissions = Readonly<
  Record<ConfigurableRole, readonly ConfigurableSectionKey[]>
>;

export const defaultRoleTabPermissions: RoleTabPermissions = {
  coordinator: configurableSections,
  helper: ["messages"],
};

// Maps a raw database/form string to a valid CoordinatorRole, defaulting to "coordinator".
export function parseCoordinatorRole(raw: unknown): CoordinatorRole {
  return coordinatorRoles.find((r) => r === raw) ?? "coordinator";
}

// Resolves a row's stored role while honoring legacy is_admin if set.
export function resolveCoordinatorRole(rawRole: unknown, isAdmin: boolean): CoordinatorRole {
  if (isAdmin) return "admin";
  return parseCoordinatorRole(rawRole);
}

// Filters to valid SectionKeys and sorts them in the canonical workspace nav order.
export function normalizeSectionList(tabs: readonly string[]): SectionKey[] {
  const allowed = new Set(tabs);
  return spaceSections.filter((s) => allowed.has(s));
}

// Filters to valid role-configurable SectionKeys in canonical order (never includes "av").
export function normalizeConfigurableSectionList(
  tabs: readonly string[],
): ConfigurableSectionKey[] {
  const allowed = new Set(tabs);
  return configurableSections.filter((s) => allowed.has(s));
}

// Admins always have access to every section; "av" is strictly limited to admins
// and members serving in AV regardless of role tab permissions.
export function allowedSectionsForRole(
  role: CoordinatorRole,
  permissions: RoleTabPermissions,
  servesAv = false,
): readonly SectionKey[] {
  if (role === "admin") return spaceSections;
  const allowed = new Set<SectionKey>(normalizeConfigurableSectionList(permissions[role]));
  if (servesAv) allowed.add("av");
  return spaceSections.filter((s) => allowed.has(s));
}

export function canAccessSection(
  role: CoordinatorRole,
  permissions: RoleTabPermissions,
  section: SectionKey,
  servesAv = false,
): boolean {
  if (role === "admin") return true;
  if (section === "av") return servesAv;
  return permissions[role].some((s) => s === section);
}

export function firstAllowedSection(
  role: CoordinatorRole,
  permissions: RoleTabPermissions,
  servesAv = false,
): SectionKey | null {
  return allowedSectionsForRole(role, permissions, servesAv)[0] ?? null;
}
