import assert from "node:assert/strict";
import test from "node:test";
import { baselineFunctions, check } from "../scripts/sql-function-files.mjs";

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
