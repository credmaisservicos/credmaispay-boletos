import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/202611220233_operator_store_role_boundaries.sql", import.meta.url), "utf8");

function functionBody(name) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `migration must replace ${name}`);
  const end = migration.indexOf("$$;", start);
  assert.notEqual(end, -1, `${name} must have a function body`);
  return migration.slice(start, end);
}

test("store staff need selling permission to read proposals and their documents", () => {
  for (const policy of ["applications_read", "application_documents_read"]) {
    const start = migration.indexOf(`create policy ${policy} `);
    assert.notEqual(start, -1, `migration must replace ${policy}`);
    const end = migration.indexOf(";", start);
    assert.match(migration.slice(start, end), /private\.store_can\('vender'\)/i);
  }
});

test("only operator admins can publish store announcements", () => {
  for (const name of ["create_announcement", "create_scheduled_announcement"]) {
    assert.match(functionBody(name), /if not \(select private\.operator_can\('admin'\)\)/i);
    assert.doesNotMatch(functionBody(name), /p_audience\s*=\s*'all'/i);
  }
  const actions = readFileSync(new URL("../src/app/actions/operator-tools.ts", import.meta.url), "utf8");
  const announcementAction = actions.slice(actions.indexOf("export async function createAnnouncement"), actions.indexOf("export async function createAnnouncement") + 600);
  assert.match(announcementAction, /operatorCan\(context\.membership\?\.operator_role \?\? "admin", "admin"\)/);
  const page = readFileSync(new URL("../src/app/operador/comunicados/page.tsx", import.meta.url), "utf8");
  assert.match(page, /operatorCan\(membership\.operator_role \?\? "admin", "admin"\)/);
});
