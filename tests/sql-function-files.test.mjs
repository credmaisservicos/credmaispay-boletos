import assert from "node:assert/strict";
import test from "node:test";
import { baselineFunctions, blockDefinesFunction, check, unresolvedHandwrittenDefinitions } from "../scripts/sql-function-files.mjs";

test("supabase/sql-functions matches the database definition of every function", () => {
  assert.deepEqual(check(), []);
});

test("overloads of a name share one file, in dump order, as CREATE OR REPLACE", () => {
  const dump = [
    "CREATE FUNCTION public.f(a integer) RETURNS integer",
    "    LANGUAGE sql",
    "    AS $$ select a $$;",
    "",
    "",
    "ALTER FUNCTION public.f(a integer) OWNER TO postgres;",
    "CREATE FUNCTION public.f(a text) RETURNS text",
    "    LANGUAGE sql",
    "    AS $$ select a $$;",
    "",
    "",
    "ALTER FUNCTION public.f(a text) OWNER TO postgres;",
  ].join("\n");
  const files = baselineFunctions(dump);
  assert.deepEqual([...files.keys()], ["public.f"]);
  assert.equal(
    files.get("public.f"),
    "CREATE OR REPLACE FUNCTION public.f(a integer) RETURNS integer\n    LANGUAGE sql\n    AS $$ select a $$;\n\n" +
      "CREATE OR REPLACE FUNCTION public.f(a text) RETURNS text\n    LANGUAGE sql\n    AS $$ select a $$;\n",
  );
});

test("a later generated migration supersedes a handwritten historical definition", () => {
  const unresolved = unresolvedHandwrittenDefinitions([
    { file: "202612240572_guard.sql", key: "public.retry_notification_job", type: "handwritten" },
    { file: "202612240573_sync.sql", key: "public.retry_notification_job", type: "generated" },
  ]);
  assert.equal(unresolved.has("public.retry_notification_job"), false);
});

test("a handwritten definition remains reported until a generated replacement exists", () => {
  const unresolved = unresolvedHandwrittenDefinitions([
    { file: "202612240572_guard.sql", key: "public.retry_notification_job", type: "handwritten" },
  ]);
  assert.equal(unresolved.get("public.retry_notification_job"), "202612240572_guard.sql");
});

test("a generated marker without the matching CREATE FUNCTION cannot supersede history", () => {
  assert.equal(blockDefinesFunction("-- only a marker, no function body\n", "public.retry_notification_job"), false);
  assert.equal(
    blockDefinesFunction("CREATE OR REPLACE FUNCTION public.other_job(p_id uuid) RETURNS void AS $$ SELECT $$;", "public.retry_notification_job"),
    false,
  );
});
