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

describe.skipIf(!DB_URL)("merge_registrations migration & RPC", () => {
  const serverUrl = DB_URL ?? "";
  const dbName = `merge_reg_pg_test_${process.pid}_${Date.now()}`;
  const testDbUrl = scratchUrlFor(serverUrl, dbName);
  const root = process.cwd();
  const migrationDir = join(root, "supabase/migrations");
  const allMigrations = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();

  let adminId = "";
  let coordId = "";
  let outsiderId = "";
  let trainingId = "";
  let otherTrainingId = "";
  let session1Id = "";
  let session2Id = "";
  let siteId = "";
  let techServiceId = "";
  let groupsServiceId = "";
  let webcastStationId = "";

  beforeAll(() => {
    psql(serverUrl, ["-c", `create database ${dbName}`]);
    psql(testDbUrl, ["-f", join(root, "supabase/scratch/supabase-stub.sql")]);

    for (const file of allMigrations) {
      psql(testDbUrl, ["-f", join(migrationDir, file)]);
    }

    adminId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'admin@example.test') returning id;`,
    ]);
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
      `insert into coordinators (user_id, display_name, is_admin, role) values
         ('${adminId}', 'Admin One', true, 'admin'),
         ('${coordId}', 'Coord One', false, 'coordinator');`,
    ]);

    trainingId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents)
       values ('t-merge', '{"de":"M","en":"M","ru":"M"}'::jsonb, 7000, 500)
       returning id;`,
    ]);
    otherTrainingId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents)
       values ('t-merge-other', '{"de":"O","en":"O","ru":"O"}'::jsonb, 7000, 500)
       returning id;`,
    ]);

    session1Id = psql(testDbUrl, [
      "-c",
      `insert into sessions (training_id, message_number, starts_at, ends_at, is_tested, is_online)
       values ('${trainingId}', 1, '2027-01-01T18:30:00Z', '2027-01-01T20:30:00Z', false, true)
       returning id;`,
    ]);
    session2Id = psql(testDbUrl, [
      "-c",
      `insert into sessions (training_id, message_number, starts_at, ends_at, is_tested, is_online)
       values ('${trainingId}', 2, '2027-01-02T18:30:00Z', '2027-01-02T20:30:00Z', false, false)
       returning id;`,
    ]);

    siteId = psql(testDbUrl, [
      "-c",
      `insert into training_sites (training_id, name, sort_order)
       values ('${trainingId}', 'Frankfurt am Main', 1) returning id;`,
    ]);

    psql(testDbUrl, [
      "-c",
      `insert into services (training_id, kind, name, sort_order) values
         ('${trainingId}', 'tech', 'Technik', 1),
         ('${trainingId}', 'groups', 'Gruppen', 10);
       insert into av_stations (training_id, kind, category, name, sort_order)
       values ('${trainingId}', 'webcast', 'av', 'Webcast', 1);`,
    ]);

    techServiceId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${trainingId}' and kind = 'tech';`,
    ]);
    groupsServiceId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${trainingId}' and kind = 'groups';`,
    ]);
    webcastStationId = psql(testDbUrl, [
      "-c",
      `select id from av_stations where training_id = '${trainingId}' and kind = 'webcast';`,
    ]);
  }, 30_000);

  afterAll(() => {
    if (!serverUrl) return;
    psql(serverUrl, ["-c", `drop database if exists ${dbName} with (force)`]);
  });

  it("merges payments, waiver, notes, attendance, group, serving ones (services + AV), and events while deleting the duplicate", () => {
    // Duplicate (older shared seat with partner serving one, fee+outline paid, attendance, group, events)
    const dupId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'de'::language_code, encode(gen_random_bytes(32), 'hex'),
         'shared'::seat_type, 'Anna', 'Beispiel', 'anna@example.test', '+49 111', 'Frankfurt',
         'de'::language_code, 'Old comment', true, true, '{}'::uuid[],
         'Ben', 'Beispiel', null, '${siteId}'::uuid, 'de'::language_code, null
       );`,
    ]);
    // Kept (newer full-time seat with empty phone, different comment, outline transaction missing)
    const keepId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'de'::language_code, encode(gen_random_bytes(32), 'hex'),
         'full_time'::seat_type, 'Anna', 'Beispiel', 'anna@example.test', '', 'Frankfurt',
         'de'::language_code, 'New comment', true, true, '{}'::uuid[],
         null, null, null, null, 'de'::language_code, null
       );`,
    ]);

    // Mark payments & payer name on dup; give keep a different attendance mark on s1.
    asUser(
      testDbUrl,
      coordId,
      `update registrations set
         fee_paid = true, fee_paid_on = '2026-12-01', fee_transaction = 'TX-FEE-1',
         outline_paid = true, outline_paid_on = '2026-12-02', outline_transaction = 'TX-OUT-1',
         waiver = 'hardship', waiver_reason = 'Student', payer_name = 'A. Beispiel'
       where id = '${dupId}';
       insert into attendance (registration_id, session_id, mark) values
         ('${keepId}', '${session1Id}', 'present'),
         ('${dupId}', '${session1Id}', 'absent'),
         ('${dupId}', '${session2Id}', 'excused');`,
    );

    const groupId = psql(testDbUrl, [
      "-c",
      `insert into study_groups (training_id, name, language, sort_order)
       values ('${trainingId}', '1', 'de', 1) returning id;`,
    ]);
    psql(testDbUrl, [
      "-c",
      `insert into study_group_members (group_id, registration_id) values ('${groupId}', '${dupId}');`,
    ]);

    // Both keep and dup have primary serving ones; dup also has a partner serving one!
    asUser(
      testDbUrl,
      coordId,
      `select assign_service_registration('${techServiceId}', '${keepId}', 'primary');
       select assign_service_registration('${groupsServiceId}', '${dupId}', 'primary');
       select assign_service_registration('${groupsServiceId}', '${dupId}', 'partner');`,
    );
    asUser(
      testDbUrl,
      adminId,
      `select assign_av_registration('${session1Id}', '${webcastStationId}', '${dupId}', 'primary');`,
    );
    asUser(
      testDbUrl,
      adminId,
      `select assign_av_registration('${session2Id}', '${webcastStationId}', '${dupId}', 'partner');`,
    );

    // Seed an audit event on dup so history carryover is checked too.
    asUser(
      testDbUrl,
      coordId,
      `insert into registration_events (registration_id, kind, actor_name)
       values ('${dupId}', 'fee_received', 'Coord One');`,
    );

    // Non-admin Coordinator runs merge_registrations cleanly (even with AV assignments!).
    const mergeRes = asUser(
      testDbUrl,
      coordId,
      `select merge_registrations('${keepId}'::uuid, '${dupId}'::uuid);`,
    );
    expect(mergeRes).toBe("merged");

    // Duplicate row is gone.
    expect(
      psql(testDbUrl, ["-c", `select count(*) from registrations where id = '${dupId}';`]),
    ).toBe("0");

    // Kept row has non-destructively backfilled data.
    expect(
      psql(testDbUrl, [
        "-c",
        `select fee_paid::text || '|' || fee_transaction || '|' || outline_paid::text || '|' ||
                outline_transaction || '|' || coalesce(waiver::text, '') || '|' || waiver_reason || '|' ||
                phone || '|' || payer_name || '|' || coalesce(site_id::text, '') || '|' ||
                replace(comments, E'\n', ' / ')
         from registrations where id = '${keepId}';`,
      ]),
    ).toBe(
      `true|TX-FEE-1|true|TX-OUT-1|hardship|Student|+49 111|A. Beispiel|${siteId}|New comment / Old comment`,
    );

    // Attendance preserves keep's s1 ('present') and pulls dup's s2 ('excused').
    expect(
      psql(testDbUrl, [
        "-c",
        `select string_agg(s.message_number || ':' || a.mark::text, ',' order by s.message_number)
         from attendance a join sessions s on s.id = a.session_id
         where a.registration_id = '${keepId}';`,
      ]),
    ).toBe("1:present,2:excused");

    // Study group membership moved to keep.
    expect(
      psql(testDbUrl, [
        "-c",
        `select group_id from study_group_members where registration_id = '${keepId}';`,
      ]),
    ).toBe(groupId);

    // Primary serving one merged into keep's row; incompatible partner unlinked without losing service/AV!
    const keepPrimarySoId = psql(testDbUrl, [
      "-c",
      `select id from serving_ones where registration_id = '${keepId}' and registration_slot = 'primary';`,
    ]);
    expect(keepPrimarySoId).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from service_responsibles where serving_one_id = '${keepPrimarySoId}';`,
      ]),
    ).toBe("2");
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_assignments where serving_one_id = '${keepPrimarySoId}' and session_id = '${session1Id}';`,
      ]),
    ).toBe("1");

    const unlinkedPartnerCount = psql(testDbUrl, [
      "-c",
      `select count(*) from serving_ones so
       join av_assignments a on a.serving_one_id = so.id
       where so.name = 'Ben Beispiel' and so.registration_id is null and a.session_id = '${session2Id}';`,
    ]);
    expect(unlinkedPartnerCount).toBe("1");

    // Both old history from dup AND the new 'merged' event live on keep.
    expect(
      psql(testDbUrl, [
        "-c",
        `select string_agg(kind, ',' order by created_at, kind)
         from registration_events where registration_id = '${keepId}';`,
      ]).split(","),
    ).toEqual(["fee_received", "merged"]);
  });

  it("enforces coordinator permissions and rejects invalid merges", () => {
    const aId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${trainingId}'::uuid, 'en'::language_code, encode(gen_random_bytes(32), 'hex'),
         'full_time'::seat_type, 'Eva', 'One', 'eva@example.test', '', 'Frankfurt',
         'en'::language_code, '', true, true, '{}'::uuid[],
         null, null, null, null, 'en'::language_code, null
       );`,
    ]);
    const otherId = psql(testDbUrl, [
      "-c",
      `select create_registration(
         '${otherTrainingId}'::uuid, 'en'::language_code, encode(gen_random_bytes(32), 'hex'),
         'full_time'::seat_type, 'Eva', 'Two', 'eva@example.test', '', 'Frankfurt',
         'en'::language_code, '', true, true, '{}'::uuid[],
         null, null, null, null, 'en'::language_code, null
       );`,
    ]);

    expect(() =>
      asUser(testDbUrl, coordId, `select merge_registrations('${aId}'::uuid, '${aId}'::uuid);`),
    ).toThrow(/cannot merge a registration with itself/i);

    expect(
      asUser(testDbUrl, coordId, `select merge_registrations('${aId}'::uuid, '${otherId}'::uuid);`),
    ).toBe("not_found");

    expect(() =>
      asUser(
        testDbUrl,
        outsiderId,
        `select merge_registrations('${aId}'::uuid, '${otherId}'::uuid);`,
      ),
    ).toThrow(/Forbidden/i);

    expect(() =>
      asUser(testDbUrl, null, `select merge_registrations('${aId}'::uuid, '${otherId}'::uuid);`),
    ).toThrow(/permission denied/i);
  });
});
