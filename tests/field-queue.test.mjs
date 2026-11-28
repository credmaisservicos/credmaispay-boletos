import assert from "node:assert/strict";
import test from "node:test";
import { fieldQueueKey } from "../src/lib/security/field-queue-key.mjs";
import { FieldQueueConflictError, listFieldQueue, openFieldQueueEntry, removeFieldQueueEntry, saveFieldQueueEntry } from "../src/lib/field-queue.mjs";

const agent = "001e4567-e89b-42d3-a456-426614174000";
const other = "002e4567-e89b-42d3-a456-426614174000";
const key = fieldQueueKey(agent, "queue-qa-secret");
const otherKey = fieldQueueKey(other, "queue-qa-secret");
const now = Date.now();

function memoryStorage() {
  const records = new Map();
  return {
    records,
    get length() { return records.size; },
    key: (index) => [...records.keys()][index],
    getItem: (id) => records.get(id) ?? null,
    setItem: (id, value) => records.set(id, value),
    removeItem: (id) => records.delete(id),
  };
}

function example(index = 0, overrides = {}) {
  const form = new FormData();
  const values = {
    store: "loja-qa", full_name: "Pessoa sintética QA", cpf: "529.982.247-25", phone: "11999999999",
    consent: "yes", submission_token: String(index).padStart(43, "a"), ...overrides,
  };
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

test("offline fichas survive reload encrypted and retain the original token and payload on retry", async () => {
  const storage = memoryStorage();
  const id = await saveFieldQueueEntry(storage, agent, key, example(), { now });
  const again = await saveFieldQueueEntry(storage, agent, key, example(), { now: now + 1 });
  assert.equal(again, id);
  await assert.rejects(() => saveFieldQueueEntry(storage, agent, key, example(0, { full_name: "Outro rascunho" }), { now: now + 1 }), FieldQueueConflictError);
  const serialized = JSON.stringify([...storage.records]);
  assert.doesNotMatch(serialized, /Pessoa sintética QA|529\.982|loja-qa|a{40}|queue-qa-secret/);
  const restoredStorage = memoryStorage();
  for (const [name, ciphertext] of JSON.parse(serialized)) restoredStorage.setItem(name, ciphertext);
  assert.deepEqual(listFieldQueue(restoredStorage, agent, now), [{ id, createdAt: now }]);
  assert.deepEqual([...await openFieldQueueEntry(restoredStorage, agent, key, id, now)].sort(), [...example()].sort());
});

test("two capture attempts with the same identifier and different content retain one original ficha", async () => {
  const storage = memoryStorage();
  const results = await Promise.allSettled([
    saveFieldQueueEntry(storage, agent, key, example(0, { full_name: "Primeira ficha QA" }), { now }),
    saveFieldQueueEntry(storage, agent, key, example(0, { full_name: "Segunda ficha QA" }), { now }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.ok(results.find(result => result.status === "rejected").reason instanceof FieldQueueConflictError);
  const [{ id }] = listFieldQueue(storage, agent, now);
  const winner = results[0].status === "fulfilled" ? "Primeira ficha QA" : "Segunda ficha QA";
  assert.equal((await openFieldQueueEntry(storage, agent, key, id, now)).get("full_name"), winner);
});

test("offline fichas are isolated by account, and copied or tampered envelopes cannot be opened", async () => {
  const storage = memoryStorage();
  const id = await saveFieldQueueEntry(storage, agent, key, example(), { now });
  assert.deepEqual(listFieldQueue(storage, other, now), []);
  await assert.rejects(() => openFieldQueueEntry(storage, agent, otherKey, id, now));
  const [name, envelope] = [...storage.records][0];
  storage.setItem(name.replace(agent, other), envelope);
  await assert.rejects(() => openFieldQueueEntry(storage, other, key, id, now));
  const tampered = JSON.parse(envelope);
  tampered.createdAt--;
  storage.setItem(name, JSON.stringify(tampered));
  await assert.rejects(() => openFieldQueueEntry(storage, agent, key, id, now));
});

test("the queue requires consent, permits explicit correction and expires local copies", async () => {
  const storage = memoryStorage();
  await assert.rejects(() => saveFieldQueueEntry(storage, agent, key, example(0, { consent: "" }), { now }));
  const id = await saveFieldQueueEntry(storage, agent, key, example(), { now });
  await saveFieldQueueEntry(storage, agent, key, example(0, { full_name: "Pessoa corrigida QA" }), { replace: true, now: now + 1 });
  const corrected = await openFieldQueueEntry(storage, agent, key, id, now + 1);
  assert.equal(corrected.get("full_name"), "Pessoa corrigida QA");
  assert.equal(corrected.get("submission_token"), example().get("submission_token"));
  const second = await saveFieldQueueEntry(storage, agent, key, example(1), { now: now + 1 });
  removeFieldQueueEntry(storage, agent, second);
  assert.deepEqual(listFieldQueue(storage, agent, now + 1), [{ id, createdAt: now }]);
  assert.deepEqual(listFieldQueue(storage, agent, now + 48 * 3600 * 1000), []);
  assert.equal(storage.length, 0);
});
