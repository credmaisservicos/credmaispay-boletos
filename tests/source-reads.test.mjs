import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";

test("source reads use whitespace-safe helpers unless compilation needs raw text", () => {
  for (const name of readdirSync(new URL("./", import.meta.url)).filter(name => name.endsWith(".test.mjs"))) {
    const lines = readFileSync(new URL(`./${name}`, import.meta.url), "utf8").split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (!/readFileSync\([^\n]*src\//.test(line)) continue;
      assert.ok(line.includes("// raw: compiled") || /(?:transpileModule|loadTs)\([^\n]*readFileSync/.test(line), `${name}:${index + 1} must use readSource or mark raw compiled`);
    }
  }
});
