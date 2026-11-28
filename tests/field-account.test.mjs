import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("street team account page is limited to field agents and signs out only the other devices", () => {
  assert.match(read("src/app/rua/conta/page.tsx"), /requireRole\(\["field_agent"\]\)/);
  const action = read("src/app/actions/field.ts");
  const body = action.slice(action.indexOf("export async function signOutOtherFieldDevices"), action.indexOf("export async function submitFieldForm"));
  assert.match(body, /context\.membership\.role !== "field_agent"\) redirect\("\/entrar"\)/);
  assert.match(body, /signOut\(\{ scope: "others" \}\)/);
  assert.match(read("src/app/rua/layout.tsx"), /href="\/rua\/conta"/);
});
