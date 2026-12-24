import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const push = loadTs("src/lib/push/send.ts", {
  "server-only": {},
  "web-push": {},
  "@/lib/operator/permissions": {},
  "@/lib/supabase/admin": {},
  "@/lib/logger": {},
});
const migration = readFileSync(new URL("../supabase/migrations/202611210224_notification_queue_reliability.sql", import.meta.url), "utf8");
const hardening = readFileSync(new URL("../supabase/migrations/202611210229_notification_unknown_no_retry.sql", import.meta.url), "utf8");

test("push delivery distinguishes accepted, retryable rejection, and uncertain outcomes", () => {
  assert.equal(push.pushDeliveryState({ sent: 1, failed: 0, unknown: 0, retryable: 0 }), "sent");
  assert.equal(push.pushDeliveryState({ sent: 0, failed: 1, unknown: 0, retryable: 1 }), "retry");
  assert.equal(push.pushDeliveryState({ sent: 0, failed: 0, unknown: 1, retryable: 0 }), "unknown");
  assert.equal(push.pushDeliveryState({ sent: 1, failed: 1, unknown: 0, retryable: 0 }), "unknown");
});

test("queue claims preserve opt-outs and never reclaim uncertain sends", () => {
  assert.match(migration, /contact_optouts[\s\S]*channel = 'all'/);
  assert.match(migration, /channel in \('whatsapp', 'all'\)/);
  assert.match(migration, /status = 'retry'[\s\S]*next_attempt_at <= now\(\)/);
  assert.match(migration, /status = 'unknown'/);
  assert.match(migration, /claim_customer_notices/);
  assert.match(migration, /claim_push_due_reminder_jobs/);
  assert.match(migration, /returns table \(id uuid, cpf text, kind text, details jsonb, push boolean, first_name text, whatsapp_phone text\)/);
  assert.match(migration, /where d\.status = 'sending'[\s\S]*?d\.claimed_at < now\(\) - interval '1 hour'/);
});

test("health queue counts only states and exposes failed, unknown, and stale claims", () => {
  assert.match(migration, /'notifications_failed'[\s\S]*'failed'[\s\S]*'unknown'/);
  assert.match(migration, /'notifications_stuck'[\s\S]*'sending'[\s\S]*interval '1 hour'/);
  const sqlTest = readFileSync(new URL("../tests/db/notification-queue-reliability.sql", import.meta.url), "utf8");
  assert.match(sqlTest, /system_health\(\)[\s\S]*check_key='push_due_failed'/);
});

test("uncertain WhatsApp delivery is terminal and cannot be manually retried", () => {
  assert.match(hardening, /last_error_code\s+is not distinct from\s+'delivery_result_unknown'/i);
  const page = readSource(new URL("../src/app/operador/cobrancas/lembretes/page.tsx", import.meta.url));
  assert.match(page, /last_error_code\s*!==\s*["']delivery_result_unknown["']/);
});
