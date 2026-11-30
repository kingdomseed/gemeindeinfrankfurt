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

describe.skipIf(!DB_URL)("services responsible_ones migration & RPCs", () => {
  const serverUrl = DB_URL ?? "";
  const dbName = `services_test_${process.pid}_${Date.now()}`;
  const testDbUrl = scratchUrlFor(serverUrl, dbName);
  const root = process.cwd();
  const migrationDir = join(root, "supabase/migrations");
  const allMigrations = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();

  let coordId = "";
  let outsiderId = "";

  beforeAll(() => {
    psql(serverUrl, ["-c", `create database ${dbName}`]);
    psql(testDbUrl, ["-f", join(root, "supabase/scratch/supabase-stub.sql")]);

    const cut = allMigrations.findIndex((name) => name.includes("services_responsible_ones"));
    if (cut < 0) throw new Error("Missing services_responsible_ones migration");
    const beforeNew = allMigrations.slice(0, cut);
    for (const file of beforeNew) {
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

    const tId = psql(testDbUrl, [
      "-c",
      `insert into trainings (slug, title, fee_cents, outline_price_cents) values ('t-pre', '{"de":"Alt","en":"Old","ru":"Old"}'::jsonb, 7000, 500) returning id;`,
    ]);
    // Simulate a pre-migration training with the old 9 services, an existing lead, and a custom row.
    psql(testDbUrl, [
      "-c",
      `
      insert into services (training_id, kind, name, lead, sort_order) values
        ('${tId}', 'tech', 'Technik', 'Alice Example', 1),
        ('${tId}', 'groups', 'Gruppen', '', 9),
        ('${tId}', null, 'Sonderaufgabe', 'Custom Lead', 10);
      `,
    ]);

    const newest = allMigrations.find((name) => name.includes("services_responsible_ones"));
    if (!newest) throw new Error("Missing services_responsible_ones migration");
    psql(testDbUrl, ["-f", join(migrationDir, newest)]);
  }, 30_000);

  afterAll(() => {
    if (!serverUrl) return;
    psql(serverUrl, ["-c", `drop database if exists ${dbName} with (force)`]);
  });

  it("backfills lead into responsible_ones, inserts all 15 kinds, and orders custom rows after them", () => {
    const tId = psql(testDbUrl, ["-c", `select id from trainings where slug = 't-pre';`]);
    const rows = psql(testDbUrl, [
      "-c",
      `select coalesce(kind, 'CUSTOM') || '|' || name || '|' || sort_order || '|' || array_to_string(responsible_ones, ',')
       from services where training_id = '${tId}' order by sort_order, name;`,
    ]).split("\n");

    expect(rows).toEqual([
      "tech|Technik|1|Alice Example",
      "rules|Regeln|2|",
      "hymns|Lieder|3|",
      "verses|Versen|4|",
      "questions|Fragen / Ankündigungen|5|",
      "testing|Testing|6|",
      "name_tags|Namensschilder|7|",
      "outlines|Hefte|8|",
      "attendance|Anwesenheit|9|",
      "groups|Gruppen|10|",
      "outline_payments|Heftebezahlung|11|",
      "open_session_outlines|Gliederungen für offene Sitzungen|12|",
      "whatsapp_group|WhatsApp-Gruppe|13|",
      "payments|Bezahlung|14|",
      "translation|Übersetzung|15|",
      "CUSTOM|Sonderaufgabe|25|Custom Lead",
    ]);
  });

  it("adds and removes responsible_ones atomically while enforcing RLS, deduplication, and copy/purge", () => {
    const tId = psql(testDbUrl, ["-c", `select id from trainings where slug = 't-pre';`]);
    const translationId = psql(testDbUrl, [
      "-c",
      `select id from services where training_id = '${tId}' and kind = 'translation';`,
    ]);

    // Coordinator adds two distinct people and repeats the first (deduped).
    asUser(
      testDbUrl,
      coordId,
      `select add_service_responsible('${translationId}', '  Alice Example  ');
       select add_service_responsible('${translationId}', 'Bob Example');
       select add_service_responsible('${translationId}', 'Alice Example');`,
    );

    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') || '#' || lead from services where id = '${translationId}';`,
      ]),
    ).toBe("Alice Example|Bob Example#Alice Example");

    // Non-coordinator update is ignored by RLS (0 rows match).
    asUser(
      testDbUrl,
      outsiderId,
      `select add_service_responsible('${translationId}', 'Eve Outsider');`,
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') from services where id = '${translationId}';`,
      ]),
    ).toBe("Alice Example|Bob Example");

    // Removing first shifts lead to remaining second person.
    asUser(
      testDbUrl,
      coordId,
      `select remove_service_responsible('${translationId}', 'Alice Example');`,
    );
    expect(
      psql(testDbUrl, [
        "-c",
        `select array_to_string(responsible_ones, '|') || '#' || lead from services where id = '${translationId}';`,
      ]),
    ).toBe("Bob Example#Bob Example");

    // copy_training brings all 15 kinds + custom service without copying people.
    const copiedId = psql(testDbUrl, [
      "-c",
      `select copy_training('${tId}', 't-next', '{"de":"Neu","en":"New","ru":"New"}'::jsonb, interval '180 days');`,
    ]);
    const copiedCount = Number(
      psql(testDbUrl, [
        "-c",
        `select count(*) from services where training_id = '${copiedId}' and cardinality(responsible_ones) = 0 and lead = '';`,
      ]),
    );
    expect(copiedCount).toBe(16);

    // purge_personal_data clears both responsible_ones and lead on the source training.
    psql(testDbUrl, ["-c", `select purge_personal_data('${tId}');`]);
    const remaining = Number(
      psql(testDbUrl, [
        "-c",
        `select count(*) from services where training_id = '${tId}' and (cardinality(responsible_ones) > 0 or lead <> '');`,
      ]),
    );
    expect(remaining).toBe(0);
  });
});
