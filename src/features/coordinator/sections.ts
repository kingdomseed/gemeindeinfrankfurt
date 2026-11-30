import type { SectionKey } from "@/lib/domain/links";

export type { SectionKey };

// The coordinator pages in canonical permission order.
export const coordinatorSections = [
  { key: "overview", href: "/training/coordinator" },
  { key: "groups", href: "/training/coordinator/groups" },
  { key: "attendance", href: "/training/coordinator/attendance" },
  { key: "testing", href: "/training/coordinator/testing" },
  { key: "messages", href: "/training/coordinator/messages" },
  { key: "registrations", href: "/training/coordinator/registrations" },
  { key: "emails", href: "/training/coordinator/emails" },
  { key: "av", href: "/training/coordinator/av" },
  { key: "report", href: "/training/coordinator/report" },
  { key: "setup", href: "/training/coordinator/setup" },
  { key: "outlines", href: "/training/coordinator/outlines" },
  { key: "services", href: "/training/coordinator/services" },
] as const satisfies readonly { key: SectionKey; href: string }[];

export const configurableCoordinatorSections = coordinatorSections.filter((s) => s.key !== "av");

export type WorkspaceNavGroup = "overview" | "training" | "admin";
export type TopLevelSectionKey = Exclude<SectionKey, "emails" | "outlines" | "services">;
export type SubNavGroup = "registrations" | "setup";

export const subSectionParent: Partial<Record<SectionKey, TopLevelSectionKey>> = {
  emails: "registrations",
  outlines: "setup",
  services: "setup",
};

export const workspaceNavTabs = [
  { key: "overview", group: "overview", sections: ["overview"] },
  { key: "groups", group: "training", sections: ["groups"] },
  { key: "attendance", group: "training", sections: ["attendance"] },
  { key: "testing", group: "training", sections: ["testing"] },
  { key: "messages", group: "training", sections: ["messages"] },
  { key: "registrations", group: "admin", sections: ["registrations", "emails"] },
  { key: "av", group: "admin", sections: ["av"] },
  { key: "report", group: "admin", sections: ["report"] },
  { key: "setup", group: "admin", sections: ["setup", "outlines", "services"] },
] as const satisfies readonly {
  key: TopLevelSectionKey;
  group: WorkspaceNavGroup;
  sections: readonly SectionKey[];
}[];

export type VisibleWorkspaceNavTab = {
  key: TopLevelSectionKey;
  group: WorkspaceNavGroup;
  href: string;
  exact: boolean;
  matchHrefs: readonly string[];
};

export function visibleWorkspaceNavTabs(
  allowedSections: readonly SectionKey[],
): readonly VisibleWorkspaceNavTab[] {
  const allowed = new Set(allowedSections);
  const tabs: VisibleWorkspaceNavTab[] = [];
  for (const tab of workspaceNavTabs) {
    const allowedTabSections = tab.sections.filter((s) => allowed.has(s));
    const first = allowedTabSections[0];
    if (!first) continue;
    tabs.push({
      key: tab.key,
      group: tab.group,
      href: sectionHref(first),
      exact: tab.key === "overview",
      matchHrefs: allowedTabSections.map(sectionHref),
    });
  }
  return tabs;
}

export type SubNavLabelKey =
  | "subnav.registrationsList"
  | "nav.emails"
  | "subnav.setupTraining"
  | "nav.outlines"
  | "nav.services"
  | "subnav.setupTeam";

export type SubNavGroupLabelKey = "subnav.registrationsLabel" | "subnav.setupLabel";

export type SubNavItem = {
  key: string;
  href: string;
  labelKey: SubNavLabelKey;
  section: SectionKey;
  active: boolean;
};

export type ActiveSubNav = {
  group: SubNavGroup;
  labelKey: SubNavGroupLabelKey;
  items: readonly SubNavItem[];
};

export function sectionHref(key: SectionKey) {
  return coordinatorSections.find((s) => s.key === key)?.href ?? coordinatorSections[0].href;
}

export function normalizeCoordinatorPath(pathname: string): string {
  const stripped = pathname.replace(/^\/(de|en|ru)(?=\/|$)/, "").replace(/\/+$/, "");
  return stripped || "/";
}

const fullScreenSuffixes = ["/screen", "/questionnaire", "/name-tags"];

// Maps a coordinator URL path to its space section, or null on print/screen views.
export function sectionFromPath(pathname: string): SectionKey | null {
  const path = normalizeCoordinatorPath(pathname);
  if (fullScreenSuffixes.some((suffix) => path.endsWith(suffix))) return null;
  if (path === "/training/coordinator") return "overview";
  for (const s of coordinatorSections) {
    if (s.key !== "overview" && (path === s.href || path.startsWith(`${s.href}/`))) return s.key;
  }
  return null;
}

// Pages reached from a section rather than from the section links.
export const teamHref = "/training/coordinator/setup/team";
export const nameTagsHref = "/training/coordinator/groups/name-tags";

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// Secondary pill tabs inside Registrations (List & Emails) and Setup (Training,
// Outlines, Services, Team), filtered to sections the user may view.
export function activeSubNav(
  pathname: string,
  allowedSections: readonly SectionKey[],
): ActiveSubNav | null {
  const path = normalizeCoordinatorPath(pathname);
  const allowed = new Set(allowedSections);

  if (
    path === "/training/coordinator/registrations" ||
    matchesPrefix(path, "/training/coordinator/emails")
  ) {
    const items: SubNavItem[] = [
      {
        key: "list",
        href: "/training/coordinator/registrations",
        labelKey: "subnav.registrationsList",
        section: "registrations",
        active: path === "/training/coordinator/registrations",
      },
      {
        key: "emails",
        href: "/training/coordinator/emails",
        labelKey: "nav.emails",
        section: "emails",
        active: matchesPrefix(path, "/training/coordinator/emails"),
      },
    ];
    const visible = items.filter((item) => allowed.has(item.section));
    return visible.length > 1
      ? { group: "registrations", labelKey: "subnav.registrationsLabel", items: visible }
      : null;
  }

  if (
    matchesPrefix(path, "/training/coordinator/setup") ||
    matchesPrefix(path, "/training/coordinator/outlines") ||
    matchesPrefix(path, "/training/coordinator/services")
  ) {
    const items: SubNavItem[] = [
      {
        key: "training",
        href: "/training/coordinator/setup",
        labelKey: "subnav.setupTraining",
        section: "setup",
        active: path === "/training/coordinator/setup",
      },
      {
        key: "outlines",
        href: "/training/coordinator/outlines",
        labelKey: "nav.outlines",
        section: "outlines",
        active: matchesPrefix(path, "/training/coordinator/outlines"),
      },
      {
        key: "services",
        href: "/training/coordinator/services",
        labelKey: "nav.services",
        section: "services",
        active: matchesPrefix(path, "/training/coordinator/services"),
      },
      {
        key: "team",
        href: teamHref,
        labelKey: "subnav.setupTeam",
        section: "setup",
        active: matchesPrefix(path, teamHref),
      },
    ];
    const visible = items.filter((item) => allowed.has(item.section));
    return visible.length > 1
      ? { group: "setup", labelKey: "subnav.setupLabel", items: visible }
      : null;
  }

  return null;
}

// Taking attendance for one message, on a phone.
export function attendanceHref(messageNumber: number, group?: number | null) {
  const path = `${sectionHref("attendance")}/${messageNumber}`;
  return group ? `${path}?group=${group}` : path;
}

// One message's hymns and verses, and its slides for the room's screen.
export function messageHref(messageNumber: number) {
  return `${sectionHref("messages")}/${messageNumber}`;
}
export function screenHref(messageNumber: number) {
  return `${messageHref(messageNumber)}/screen`;
}

// The registrations page, opened on a filter or a search.
export function registrationsHref(open?: { show?: "unpaid"; q?: string }) {
  const params = new URLSearchParams(open);
  const query = params.toString();
  const href = sectionHref("registrations");
  return query ? `${href}?${query}` : href;
}
