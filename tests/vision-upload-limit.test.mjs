import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("QR identity upload enforces the same 15 MiB ceiling as the vision worker", () => {
  const route = readSource(new URL("../src/app/api/enviar/[token]/route.ts", import.meta.url));
  const worker = readSource(new URL("../services/vision/limits.py", import.meta.url));
  assert.match(route, /const MAX_IDENTITY = 15 \* 1024 \* 1024/);
  assert.match(route, /file\.size > \(slot === "identity" \? MAX_IDENTITY : MAX\)/);
  assert.match(worker, /MAX_BYTES = int\(os\.environ\.get\("VISION_MAX_BYTES", 22_000_000\)\)/);
  assert.match(worker, /MAX_IDENTITY_BYTES = int\(os\.environ\.get\("VISION_MAX_IDENTITY_BYTES", 15 \* 1024 \* 1024\)\)/);
  assert.match(readSource(new URL("../deploy/vision/docker-compose.yml", import.meta.url)), /VISION_MAX_IDENTITY_BYTES:\s*"15728640"/);
  assert.match(readSource(new URL("../src/lib/ai/statement-extraction.ts", import.meta.url)), /MAX_PDF_BYTES = 22_000_000/);
});
