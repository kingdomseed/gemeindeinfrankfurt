import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.SCRATCH_DB_URL;

function scratchUrlFor(baseUrl: string, dbName: string): string {
  if (!baseUrl) return "";
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

function psql(url: string, args: string[]): string {
  return execFileSync("psql", [url, "-qXAt", "-v", "ON_ERROR_STOP=1", ...args], {
    env: { ...process.env, PGOPTIONS: "-c client_min_messages=error" },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function asUser(url: string, uid: string | null, sql: string): string {
  const role = uid ? "authenticated" : "anon";
  const claims = uid
    ? `set local role ${role}; set local "request.jwt.claim.sub" = '${uid}';`
    : `set local role ${role}; set local "request.jwt.claim.sub" = '';`;
  return psql(url, ["-c", `begin; ${claims} ${sql} commit;`]);
}

describe.skipIf(!DB_URL)("serving_ones & registration linking migration & RPCs", () => {
  const serverUrl = DB_URL ?? "";
  const dbName = `serving_ones_test_${process.pid}_${Date.now()}`;
  const testDbUrl = scratchUrlFor(serverUrl, dbName);
  const root = process.cwd();
  const migrationDir = join(root, "supabase/migrations");
  const allMigrations = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();

  let coordId = "";
  let outsiderId = "";
  let trainingId = "";
  let preRegId = "";
  let techId = "";
  let hymnsId = "";
  let groupsId = "";

  beforeAll(() => {
    psql(serverUrl, ["-c", `create database ${dbName}`]);
    psql(testDbUrl, ["-f", join(root, "supabase/scratch/supabase-stub.sql")]);

    const cut = allMigrations.findIndex((name) =>
      name.includes("serving_ones_and_registration_links"),
    );
    if (cut < 0) throw new Error("Missing serving_ones_and_registration_links migration");

    for (const file of allMigrations.slice(0, cut)) {
      psql(testDbUrl, ["-f", join(migrationDir, file)]);
    }

    coordId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'coord@example.test') returning id;`,
    ]);
    outsiderId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'outsider@example.test') returning id;`,
    ]);
    psql(testDbUrl, [
      "-c",
      `insert into coordinators (user_id, display_name, is_admin, role) values ('${coordId}', 'Coord One', true, 'admin');`,
    ]);

    trainingId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents) values ('t-so', '{"de":"T","en":"T","ru":"T"}'::jsonb, 7000, 500) returning id;`,
    ]);

    preRegId = psql(testDbUrl, [
      "-c",
      `insert into registrations (
         training_id, locale, edit_token_hash, seat_type, first_name, last_name,
         email, phone, other_locality, group_language, outline_language,
         comments, confirmed_adult, accepted_rules
       ) values (
         '${trainingId}', 'de', encode(gen_random_bytes(32), 'hex'), 'full_time',
         'Lukas', 'Example', 'lukas@example.test', '', 'Frankfurt', 'de', 'de',
         '', true, true
       ) returning id;`,
    ]);

    // Pre-migration services: one matching an existing registrant, one unregistered.
    psql(testDbUrl, [
      "-c",
      `insert into services (training_id, kind, name, sort_order) values
         ('${trainingId}', 'tech', 'Technik', 1),
         ('${trainingId}', 'hymns', 'Lieder', 3),
         ('${trainingId}', 'groups', 'Gruppen', 10);
       select add_service_responsible(id, 'Lukas Example') from services where training_id = '${trainingId}' and kind = 'tech';
       select add_service_responsible(id, 'Helper Unreg') from services where training_id = '${trainingId}' and kind = 'hymns';`,
    ]);

    for (const file of allMigrations.slice(cut)) {
      psql(testDbUrl, ["-f", join(migrationDir, file)]);
    }

    techId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${trainingId}' and kind = 'tech';`,
    ]);
    hymnsId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${trainingId}' and kind = 'hymns';`,
    ]);
    groupsId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${trainingId}' and kind = 'groups';`,
    ]);
  }, 30_000);

  afterAll(() => {
    if (!serverUrl) return;
    psql(serverUrl, ["-c", `drop database if exists ${dbName} with (force)`]);
  });

  it("backfills matching active registrant as linked and non-registrant as unlinked", () => {
    const rows = psql(testDbUrl, [
      "-c",
      `select name || '|' || coalesce(registration_id::text, 'NULL') || '|' || coalesce(registration_slot, 'NULL')
       from serving_ones where training_id = '${trainingId}' order by name;`,
    ]).split("\n");

    expect(rows).toEqual(["Helper Unreg|NULL|NULL", `Lukas Example|${preRegId}|primary`]);
  });

  it("auto-links on registration create for primary and shared partner, guards ambiguity, and preserves service on cancel/edit", () => {
    // 1. Coordinator adds two unregistered serving ones and assigns them across services.
    const unregPrimaryId = asUser(
      testDbUrl,
      coordId,
      `select assign_service_unregistered('${groupsId}', '  hanna   example  ');`,
    );
    const unregPartnerId = asUser(
      testDbUrl,
      coordId,
      `select assign_service_unregistered('${techId}', 'Jonas Partner');`,
    );
    expect(unregPrimaryId).toMatch(/^[0-9a-f-]{36}$/);
    expect(unregPartnerId).toMatch(/^[0-9a-f-]{36}$/);

    // Same unregistered name deduplicates cleanly across services.
    const repeatId = asUser(
      testDbUrl,
      coordId,
      `select assign_service_unregistered('${hymnsId}', 'Hanna Example');`,
    );
    expect(repeatId).toBe(unregPrimaryId);

    // 2. Hanna registers with Jonas as a shared-seat partner -> both auto-link!
    const sharedRegId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'de'::language_code, encode(gen_random_bytes(32), 'hex'),
         'shared'::seat_type, 'Hanna', 'Example', 'hanna@example.test', '', 'Frankfurt',
         'de'::language_code, '', true, true, '{}'::uuid[],
         'Jonas', 'Partner', null, null, 'de'::language_code, null
       );`,
    ]);

    const linkedState = psql(testDbUrl, [
      "-c",
      `select id || '|' || name || '|' || coalesce(registration_id::text, 'NULL') || '|' || coalesce(registration_slot, 'NULL')
       from serving_ones where id in ('${unregPrimaryId}', '${unregPartnerId}') order by name;`,
    ]).split("\n");

    expect(linkedState).toEqual([
      `${unregPrimaryId}|Hanna Example|${sharedRegId}|primary`,
      `${unregPartnerId}|Jonas Partner|${sharedRegId}|partner`,
    ]);

    // 3. Name edit updates serving_one.name AND synced services.responsible_ones.
    psql(testDbUrl, [
      "-c",
      `select save_registration(
         '${sharedRegId}'::uuid, 'shared'::seat_type, 'Hannah', 'Example', 'hanna@example.test', '', 'Frankfurt',
         'de'::language_code, '', true, true, false, '{}'::uuid[],
         null, 'de'::language_code, 'Jonas', 'Renamed', null, null, 'de'::language_code, null
       );`,
    ]);

    const updatedNames = psql(testDbUrl, [
      "-c",
      `select array_to_string(responsible_ones, '|') from services where id = '${techId}';`,
    ]);
    expect(updatedNames).toBe("Lukas Example|Jonas Renamed");

    // 4. Switching away from shared unlinks partner while preserving tech assignment.
    psql(testDbUrl, [
      "-c",
      `select save_registration(
         '${sharedRegId}'::uuid, 'full_time'::seat_type, 'Hannah', 'Example', 'hanna@example.test', '', 'Frankfurt',
         'de'::language_code, '', true, true, false, '{}'::uuid[],
         null, 'de'::language_code, null, null, null, null, 'de'::language_code, null
       );`,
    ]);

    const partnerAfterUnshared = psql(testDbUrl, [
      "-c",
      `select coalesce(registration_id::text, 'NULL') || '|' || coalesce(registration_slot, 'NULL')
       from serving_ones where id = '${unregPartnerId}';`,
    ]);
    expect(partnerAfterUnshared).toBe("NULL|NULL");
    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') from services where id = '${techId}';`,
      ]),
    ).toBe("Lukas Example|Jonas Renamed");

    // 5. Cancelling registration unlinks primary while keeping service assignments.
    expect(psql(testDbUrl, ["-c", `select cancel_registration('${sharedRegId}'::uuid);`])).toBe(
      "cancelled",
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select coalesce(registration_id::text, 'NULL') from serving_ones where id = '${unregPrimaryId}';`,
      ]),
    ).toBe("NULL");
    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') from services where id = '${groupsId}';`,
      ]),
    ).toBe("Hannah Example");

    // 6. Ambiguity guard: two active registrants named "Alex Same" prevent auto-link.
    asUser(testDbUrl, coordId, `select add_serving_one('${trainingId}', 'Alex Same');`);
    psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'de'::language_code, encode(gen_random_bytes(32), 'hex'),
         'full_time'::seat_type, 'Alex', 'Same', 'alex1@example.test', '', 'Frankfurt',
         'de'::language_code, '', true, true, '{}'::uuid[],
         null, null, null, null, 'de'::language_code, null
       );`,
    ]);
    // Second Alex registers -> existing linked or unlinked? First became uniquely linked; test unlinked ambiguity instead!
    asUser(
      testDbUrl,
      coordId,
      `select unlink_serving_one(id) from serving_ones where training_id = '${trainingId}' and name = 'Alex Same';`,
    );
    const secondAlexId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'de'::language_code, encode(gen_random_bytes(32), 'hex'),
         'full_time'::seat_type, 'Alex', 'Same', 'alex2@example.test', '', 'Frankfurt',
         'de'::language_code, '', true, true, '{}'::uuid[],
         null, null, null, null, 'de'::language_code, null
       );`,
    ]);
    expect(secondAlexId).toMatch(/^[0-9a-f-]{36}$/);
    const alexLink = psql(testDbUrl, [
      "-c",
      `select coalesce(registration_id::text, 'NULL') from serving_ones where training_id = '${trainingId}' and name = 'Alex Same';`,
    ]);
    expect(alexLink).toBe("NULL");
  });

  it("supports manual link with merge, unlink, remove, RLS isolation, copy_training, and purge_personal_data", () => {
    // Unregistered nickname "Hanna M." already assigned to hymns; registrant preRegId ("Lukas Example") is on tech.
    const nickId = asUser(
      testDbUrl,
      coordId,
      `select assign_service_unregistered('${hymnsId}', 'Lukas Nick');`,
    );

    // Manually link Lukas Nick onto preRegId (which already has a serving_ones row on tech) -> merges safely!
    const mergedId = asUser(
      testDbUrl,
      coordId,
      `select link_serving_one('${nickId}', '${preRegId}', 'primary');`,
    );
    expect(mergedId).not.toBe(nickId);
    expect(
      psql(testDbUrl, ["-c", `select count(*) from serving_ones where id = '${nickId}';`]),
    ).toBe("0");

    // Surviving row has Lukas Example on both tech and hymns.
    const hymnNames = psql(testDbUrl, [
      "-c",
      `select array_to_string(responsible_ones, '|') from services where id = '${hymnsId}';`,
    ]);
    expect(hymnNames.split("|")).toContain("Lukas Example");

    // Non-coordinator (outsider) cannot mutate serving_ones via RLS or RPC.
    expect(() =>
      asUser(
        testDbUrl,
        outsiderId,
        `insert into serving_ones (training_id, name) values ('${trainingId}', 'Evil');`,
      ),
    ).toThrow(/row-level security policy/i);
    asUser(
      testDbUrl,
      outsiderId,
      `select assign_service_unregistered('${techId}', 'Blocked Name');`,
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from serving_ones where training_id = '${trainingId}' and name = 'Blocked Name';`,
      ]),
    ).toBe("0");

    // Unlink and remove work cleanly.
    const unlinkedId = asUser(testDbUrl, coordId, `select unlink_serving_one('${mergedId}');`);
    expect(unlinkedId).toBe(mergedId);
    asUser(testDbUrl, coordId, `select remove_serving_one('${mergedId}');`);
    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') from services where id = '${hymnsId}';`,
      ]).split("|"),
    ).not.toContain("Lukas Example");

    // copy_training copies services without copying serving_ones; purge clears serving_ones.
    const copiedId = psql(testDbUrl, [
      "-c",
      `select copy_training('${trainingId}', 't-so-next', '{"de":"N","en":"N","ru":"N"}'::jsonb, interval '180 days');`,
    ]);
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from serving_ones where training_id = '${copiedId}';`,
      ]),
    ).toBe("0");

    psql(testDbUrl, ["-c", `select purge_personal_data('${trainingId}');`]);
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from serving_ones where training_id = '${trainingId}';`,
      ]),
    ).toBe("0");
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from services where training_id = '${trainingId}' and (cardinality(responsible_ones) > 0 or lead <> '');`,
      ]),
    ).toBe("0");
  });
});
