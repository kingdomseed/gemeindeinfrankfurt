import { describe, expect, it } from "vitest";

import { spaceSections } from "@/lib/domain/links";
import { allowedSectionsForRole, defaultRoleTabPermissions } from "@/lib/domain/roles";

import { activeSubNav, sectionFromPath, visibleWorkspaceNavTabs } from "./sections";

describe("coordinator workspace navigation", () => {
  it("shows the 9 top-level tabs in the grouped order for admins", () => {
    const tabs = visibleWorkspaceNavTabs(spaceSections);
    expect(tabs.map((tab) => [tab.key, tab.group])).toEqual([
      ["overview", "overview"],
      ["groups", "training"],
      ["attendance", "training"],
      ["testing", "training"],
      ["messages", "training"],
      ["registrations", "admin"],
      ["av", "admin"],
      ["report", "admin"],
      ["setup", "admin"],
    ]);
    expect(tabs.find((tab) => tab.key === "registrations")?.matchHrefs).toEqual([
      "/training/coordinator/registrations",
      "/training/coordinator/emails",
    ]);
    expect(tabs.find((tab) => tab.key === "setup")?.matchHrefs).toEqual([
      "/training/coordinator/setup",
      "/training/coordinator/outlines",
      "/training/coordinator/services",
    ]);
  });

  it("omits AV for non-AV coordinators and points hub tabs at the first allowed child", () => {
    const nonAv = allowedSectionsForRole("coordinator", defaultRoleTabPermissions, false);
    expect(visibleWorkspaceNavTabs(nonAv).map((t) => t.key)).not.toContain("av");

    const emailOnly = visibleWorkspaceNavTabs(["emails"]);
    expect(emailOnly).toEqual([
      {
        key: "registrations",
        group: "admin",
        href: "/training/coordinator/emails",
        exact: false,
        matchHrefs: ["/training/coordinator/emails"],
      },
    ]);

    const outlinesAndServices = visibleWorkspaceNavTabs(["outlines", "services"]);
    expect(outlinesAndServices).toEqual([
      {
        key: "setup",
        group: "admin",
        href: "/training/coordinator/outlines",
        exact: false,
        matchHrefs: ["/training/coordinator/outlines", "/training/coordinator/services"],
      },
    ]);
  });

  it("builds active sub-navigation for Registrations and Setup and omits detail pages", () => {
    const reg = activeSubNav("/en/training/coordinator/registrations", spaceSections);
    expect(reg?.group).toBe("registrations");
    expect(reg?.items.map((item) => [item.key, item.active])).toEqual([
      ["list", true],
      ["emails", false],
    ]);

    const emails = activeSubNav("/training/coordinator/emails", spaceSections);
    expect(emails?.group).toBe("registrations");
    expect(emails?.items.map((item) => [item.key, item.active])).toEqual([
      ["list", false],
      ["emails", true],
    ]);

    expect(
      activeSubNav(
        "/training/coordinator/registrations/11111111-1111-4111-8111-111111111111",
        spaceSections,
      ),
    ).toBeNull();

    const outlines = activeSubNav("/de/training/coordinator/outlines", spaceSections);
    expect(outlines?.group).toBe("setup");
    expect(outlines?.items.map((item) => [item.key, item.active])).toEqual([
      ["training", false],
      ["outlines", true],
      ["services", false],
      ["team", false],
    ]);

    const team = activeSubNav("/ru/training/coordinator/setup/team", spaceSections);
    expect(team?.items.map((item) => [item.key, item.active])).toEqual([
      ["training", false],
      ["outlines", false],
      ["services", false],
      ["team", true],
    ]);

    expect(activeSubNav("/training/coordinator/emails", ["emails"])).toBeNull();
    expect(activeSubNav("/training/coordinator/outlines", ["outlines"])).toBeNull();
  });

  it("keeps mapping moved sub-section paths to their own spaceSections key", () => {
    expect(sectionFromPath("/training/coordinator/emails")).toBe("emails");
    expect(sectionFromPath("/training/coordinator/outlines")).toBe("outlines");
    expect(sectionFromPath("/training/coordinator/services")).toBe("services");
    expect(sectionFromPath("/training/coordinator/setup/team")).toBe("setup");
    expect(sectionFromPath("/training/coordinator/messages/1")).toBe("messages");
  });
});
