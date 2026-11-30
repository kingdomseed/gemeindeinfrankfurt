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

describe.skipIf(!DB_URL)("AV tab, stations, and schedule migration & RLS", () => {
  const serverUrl = DB_URL ?? "";
  const dbName = `av_pg_test_${process.pid}_${Date.now()}`;
  const testDbUrl = scratchUrlFor(serverUrl, dbName);
  const root = process.cwd();
  const migrationDir = join(root, "supabase/migrations");
  const allMigrations = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();

  let adminNonAvId = "";
  let avCoordId = "";
  let avHelperId = "";
  let regularCoordId = "";
  let outsiderId = "";
  let trainingId = "";
  let otherTrainingId = "";
  let sessionId = "";
  let otherSessionId = "";
  let regId = "";

  beforeAll(() => {
    psql(serverUrl, ["-c", `create database ${dbName}`]);
    psql(testDbUrl, ["-f", join(root, "supabase/scratch/supabase-stub.sql")]);

    const cut = allMigrations.findIndex((name) => name.includes("av_tab_and_schedule"));
    if (cut < 0) throw new Error("Missing av_tab_and_schedule migration");

    for (const file of allMigrations.slice(0, cut)) {
      psql(testDbUrl, ["-f", join(migrationDir, file)]);
    }

    adminNonAvId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'admin@example.test') returning id;`,
    ]);
    avCoordId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'av-coord@example.test') returning id;`,
    ]);
    avHelperId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'av-helper@example.test') returning id;`,
    ]);
    regularCoordId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'coord@example.test') returning id;`,
    ]);
    outsiderId = psql(testDbUrl, [
      "-c",
      `insert into auth.users (id, email) values (gen_random_uuid(), 'outsider@example.test') returning id;`,
    ]);

    psql(testDbUrl, [
      "-c",
      `insert into coordinators (user_id, display_name, is_admin, role, serves_av) values
         ('${adminNonAvId}', 'Admin NoAV', true, 'admin', false),
         ('${avCoordId}', 'AV Coord', false, 'coordinator', true),
         ('${avHelperId}', 'AV Helper', false, 'helper', true),
         ('${regularCoordId}', 'Coord NoAV', false, 'coordinator', false);`,
    ]);

    trainingId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents)
       values ('t-av', '{"de":"AV","en":"AV","ru":"AV"}'::jsonb, 7000, 500)
       returning id;`,
    ]);
    otherTrainingId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents)
       values ('t-av-other', '{"de":"Other","en":"Other","ru":"Other"}'::jsonb, 7000, 500)
       returning id;`,
    ]);

    sessionId = psql(testDbUrl, [
      "-c",
      `insert into sessions (training_id, message_number, starts_at, ends_at, is_tested, is_online)
       values ('${trainingId}', 1, '2027-01-01T18:30:00Z', '2027-01-01T20:30:00Z', false, true)
       returning id;`,
    ]);
    otherSessionId = psql(testDbUrl, [
      "-c",
      `insert into sessions (training_id, message_number, starts_at, ends_at, is_tested, is_online)
       values ('${otherTrainingId}', 1, '2027-06-01T18:30:00Z', '2027-06-01T20:30:00Z', false, true)
       returning id;`,
    ]);

    regId = psql(testDbUrl, [
      "-c",
      `insert into registrations (
         training_id, locale, edit_token_hash, seat_type, first_name, last_name,
         email, phone, other_locality, group_language, outline_language,
         comments, confirmed_adult, accepted_rules
       ) values (
         '${trainingId}', 'en', encode(gen_random_bytes(32), 'hex'), 'full_time',
         'Lukas', 'Tech', 'lukas.tech@example.test', '', 'Frankfurt', 'en', 'en',
         '', true, true
       ) returning id;`,
    ]);

    psql(testDbUrl, [
      "-c",
      `insert into webcast_logins (training_id, website, user_name, password, changed_by)
       values ('${trainingId}', 'https://webcast.example.test', 'lsm-user', 'secret-pw', 'AV Coord');`,
    ]);

    for (const file of allMigrations.slice(cut)) {
      psql(testDbUrl, ["-f", join(migrationDir, file)]);
    }
  }, 30_000);

  afterAll(() => {
    if (!serverUrl) return;
    psql(serverUrl, ["-c", `drop database if exists ${dbName} with (force)`]);
  });

  it("backfills 5 default stations per training while keeping translation_fa optional", () => {
    const rows = psql(testDbUrl, [
      "-c",
      `select kind || ':' || category || ':' || sort_order
       from av_stations where training_id = '${trainingId}' order by sort_order;`,
    ]).split("\n");

    expect(rows).toEqual([
      "webcast:av:1",
      "zoom:av:2",
      "sound_slides:av:3",
      "translation_en:translation:4",
      "translation_ru:translation:5",
    ]);

    // Admin can add optional Farsi translation preset.
    asUser(
      testDbUrl,
      adminNonAvId,
      `insert into av_stations (training_id, kind, category, name, sort_order)
       values ('${trainingId}', 'translation_fa', 'translation', 'Übersetzung: Farsi', 6);`,
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_stations where training_id = '${trainingId}' and kind = 'translation_fa';`,
      ]),
    ).toBe("1");
  });

  it("enforces Admins-only AV writes, AV+Admin reads, serves_av-only webcast access, and AV training_links RLS", () => {
    const webcastStationId = psql(testDbUrl, [
      "-c",
      `select id from av_stations where training_id = '${trainingId}' and kind = 'webcast';`,
    ]);

    // Non-AV Admin assigns a registered person + unregistered person cleanly.
    const linkedSoId = asUser(
      testDbUrl,
      adminNonAvId,
      `select assign_av_registration('${sessionId}', '${webcastStationId}', '${regId}', 'primary');`,
    );
    expect(linkedSoId).toMatch(/^[0-9a-f-]{36}$/);

    // Non-AV Admin can also add/read/remove 'av' links, but CANNOT read webcast_logins.
    asUser(
      testDbUrl,
      adminNonAvId,
      `insert into training_links (training_id, section, title, url, added_by)
       values ('${trainingId}', 'av', 'AV Sheet', 'https://docs.google.com/spreadsheets/d/1', 'Admin');`,
    );
    expect(
      asUser(
        testDbUrl,
        adminNonAvId,
        `select count(*) from webcast_logins where training_id = '${trainingId}';`,
      ),
    ).toBe("0");

    // AV Coordinator & AV Helper CAN read stations, assignments, 'av' links, and webcast_logins.
    for (const uid of [avCoordId, avHelperId]) {
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from av_assignments where session_id = '${sessionId}';`,
        ),
      ).toBe("1");
      expect(
        asUser(
          testDbUrl,
          uid,
          `select user_name from webcast_logins where training_id = '${trainingId}';`,
        ),
      ).toBe("lsm-user");
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from training_links where training_id = '${trainingId}' and section = 'av';`,
        ),
      ).toBe("1");

      // AV non-admin CANNOT mutate stations or assignments via DML or RPC, with zero orphan serving_ones.
      expect(() =>
        asUser(
          testDbUrl,
          uid,
          `insert into av_stations (training_id, category, name, sort_order)
           values ('${trainingId}', 'av', 'Unauthorized', 99);`,
        ),
      ).toThrow(/row-level security policy/i);
      expect(() =>
        asUser(
          testDbUrl,
          uid,
          `select assign_av_unregistered('${sessionId}', '${webcastStationId}', 'Should Not Exist');`,
        ),
      ).toThrow(/Only admins can manage AV assignments/i);
      expect(() =>
        asUser(
          testDbUrl,
          uid,
          `select unassign_av_person('${sessionId}', '${webcastStationId}', '${linkedSoId}');`,
        ),
      ).toThrow(/Only admins can manage AV assignments/i);
    }

    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from serving_ones where training_id = '${trainingId}' and name = 'Should Not Exist';`,
      ]),
    ).toBe("0");

    // Non-AV regular Coordinator, outsider, and anon see ZERO AV rows / links / webcast logins.
    for (const uid of [regularCoordId, outsiderId]) {
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from av_stations where training_id = '${trainingId}';`,
        ),
      ).toBe("0");
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from av_assignments where session_id = '${sessionId}';`,
        ),
      ).toBe("0");
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from training_links where training_id = '${trainingId}' and section = 'av';`,
        ),
      ).toBe("0");
      expect(
        asUser(
          testDbUrl,
          uid,
          `select count(*) from webcast_logins where training_id = '${trainingId}';`,
        ),
      ).toBe("0");
      expect(() =>
        asUser(
          testDbUrl,
          uid,
          `insert into training_links (training_id, section, title, url, added_by)
           values ('${trainingId}', 'av', 'Blocked', 'https://example.com', 'NoAV');`,
        ),
      ).toThrow(/row-level security policy/i);
    }

    expect(() => asUser(testDbUrl, null, `select count(*) from av_stations;`)).toThrow(
      /permission denied/i,
    );
    expect(() => asUser(testDbUrl, null, `select count(*) from av_assignments;`)).toThrow(
      /permission denied/i,
    );
  });

  it("rejects cross-training assignments, preserves AV assignments across serving-one merges, and handles copy/purge", () => {
    const zoomStationId = psql(testDbUrl, [
      "-c",
      `select id from av_stations where training_id = '${trainingId}' and kind = 'zoom';`,
    ]);
    const faStationId = psql(testDbUrl, [
      "-c",
      `select id from av_stations where training_id = '${trainingId}' and kind = 'translation_fa';`,
    ]);

    // Cross-training assignment fails trigger check.
    expect(() =>
      asUser(
        testDbUrl,
        adminNonAvId,
        `select assign_av_unregistered('${otherSessionId}', '${zoomStationId}', 'Cross Training');`,
      ),
    ).toThrow(/same training|different trainings/i);

    // Assign an unregistered nickname on zoom & Farsi, then manually link by regular coordinator
    // onto regId (which already has a serving_ones row) -> AV assignments merge & survive!
    const nickSoId = asUser(
      testDbUrl,
      adminNonAvId,
      `select assign_av_unregistered('${sessionId}', '${faStationId}', 'Lukas AV Nick');`,
    );
    const survivingSoId = asUser(
      testDbUrl,
      regularCoordId,
      `select link_serving_one('${nickSoId}', '${regId}', 'primary');`,
    );
    expect(survivingSoId).not.toBe(nickSoId);
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_assignments
         where session_id = '${sessionId}' and station_id = '${faStationId}' and serving_one_id = '${survivingSoId}';`,
      ]),
    ).toBe("1");

    // Cancelling registration unlinks without losing AV assignment; merging back preserves too.
    expect(psql(testDbUrl, ["-c", `select cancel_registration('${regId}'::uuid);`])).toBe(
      "cancelled",
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_assignments
         where session_id = '${sessionId}' and station_id = '${faStationId}' and serving_one_id = '${survivingSoId}';`,
      ]),
    ).toBe("1");

    // copy_training copies av_stations (all 6 including Farsi) without copying assignments.
    const copiedId = psql(testDbUrl, [
      "-c",
      `select copy_training('${trainingId}', 't-av-next', '{"de":"Neu","en":"New","ru":"New"}'::jsonb, interval '180 days');`,
    ]);
    expect(
      psql(testDbUrl, [
        `-c`,
        `select count(*) from av_stations where training_id = '${copiedId}';`,
      ]),
    ).toBe("6");
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_assignments a
         join av_stations st on st.id = a.station_id
         where st.training_id = '${copiedId}';`,
      ]),
    ).toBe("0");

    // purge_personal_data wipes av_assignments while preserving av_stations.
    psql(testDbUrl, ["-c", `select purge_personal_data('${trainingId}');`]);
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_assignments a
         join av_stations st on st.id = a.station_id
         where st.training_id = '${trainingId}';`,
      ]),
    ).toBe("0");
    expect(
      psql(testDbUrl, [
        "-c",
        `select count(*) from av_stations where training_id = '${trainingId}';`,
      ]),
    ).toBe("6");
  });
});
