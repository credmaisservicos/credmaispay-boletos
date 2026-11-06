import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createVisibleTask } from "../src/lib/ui/visible-task.mjs";
import { subscribePixPoll } from "../src/lib/ui/pix-poll-group.mjs";

let timers;
let clock;
let original;
beforeEach(() => {
  original = { window: globalThis.window, document: globalThis.document, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), now: Date.now };
  timers = new Map(); clock = 0;
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout(callback, delay) { const id = Symbol(); timers.set(id, { at: clock + delay, callback }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  Date.now = () => clock;
});
afterEach(() => {
  globalThis.window = original.window; globalThis.document = original.document;
  if (original.navigator) Object.defineProperty(globalThis, "navigator", original.navigator);
  else delete globalThis.navigator;
  Date.now = original.now;
});
async function tick(ms) {
  const target = clock + ms;
  while (true) {
    const next = [...timers].filter(([, value]) => value.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) break;
    clock = next[1].at; timers.delete(next[0]); next[1].callback();
    await Promise.resolve(); await Promise.resolve();
  }
  clock = target;
}
function visible(value) { document.visibilityState = value ? "visible" : "hidden"; document.dispatchEvent(new Event("visibilitychange")); }
function online(value) { navigator.onLine = value; window.dispatchEvent(new Event(value ? "online" : "offline")); }

test("a burst produces one task and requests during slow work wait for completion", async () => {
  let calls = 0; let finish;
  const task = createVisibleTask(() => { calls++; return new Promise((resolve) => { finish = resolve; }); }, { delayMs: 100 });
  task.request(); task.request(); task.request();
  await tick(100); assert.equal(calls, 1);
  task.request(); await tick(10_000); assert.equal(calls, 1);
  finish(); await Promise.resolve(); await Promise.resolve();
  await tick(100); assert.equal(calls, 2);
  task.stop(); finish();
});

test("polling pauses hidden and offline, resumes once, and never overlaps slow work", async () => {
  let calls = 0; let finish;
  const task = createVisibleTask(() => { calls++; return new Promise((resolve) => { finish = resolve; }); }, { everyMs: 4_000, immediate: true });
  await tick(0); assert.equal(calls, 1);
  await tick(25_000); assert.equal(calls, 1);
  visible(false); finish(); await Promise.resolve(); await Promise.resolve();
  await tick(8_000); assert.equal(calls, 1);
  online(false); visible(true); await tick(0); assert.equal(calls, 1);
  online(true); await tick(0); assert.equal(calls, 2);
  task.stop(); finish();
  online(false); online(true); await tick(20_000); assert.equal(calls, 2);
  assert.equal(timers.size, 0);
});

test("expiration stops polling even while hidden and notifies once", async () => {
  let calls = 0; let expired = 0;
  const task = createVisibleTask(() => { calls++; }, { everyMs: 3_000, immediate: true, expiresAt: 30_000, onExpire: () => expired++ });
  await tick(0); visible(false);
  await tick(30_000); visible(true); online(false); online(true);
  await tick(10_000);
  assert.equal(calls, 1); assert.equal(expired, 1); assert.equal(timers.size, 0);
  task.stop();
});

test("failed task reports its error and the next poll can recover", async () => {
  let calls = 0; const errors = [];
  const task = createVisibleTask(() => { if (++calls === 1) throw new Error("network"); }, { everyMs: 3_000, immediate: true, onError: (error) => errors.push(error.message) });
  await tick(0); await tick(3_000);
  assert.equal(calls, 2); assert.deepEqual(errors, ["network"]);
  task.stop();
});

test("stopping before dispatch removes queued work and listeners", async () => {
  let calls = 0;
  const task = createVisibleTask(() => { calls++; }, { everyMs: 3_000, immediate: true });
  task.stop(); visible(false); visible(true); online(false); online(true);
  await tick(20_000); assert.equal(calls, 0); assert.equal(timers.size, 0);
});

test("a task rejected after unmount cannot notify or schedule another request", async () => {
  let reject; let errors = 0;
  const task = createVisibleTask(() => new Promise((_resolve, fail) => { reject = fail; }), { everyMs: 3_000, immediate: true, onError: () => errors++ });
  await tick(0); task.stop(); reject(new Error("late response"));
  await Promise.resolve(); await Promise.resolve(); await tick(10_000);
  assert.equal(errors, 0); assert.equal(timers.size, 0);
});

test("several Pix codes share one read, pending state, and resume after returning online", async () => {
  const owner = {}; let reads = 0; let finish; const states = [[], []];
  const read = () => { reads++; return new Promise((resolve) => { finish = resolve; }); };
  const first = subscribePixPoll(owner, { read, onStatus: (state) => states[0].push(state) });
  const second = subscribePixPoll(owner, { read, onStatus: (state) => states[1].push(state) });
  await tick(12_000); assert.equal(reads, 1);
  assert.equal(states[0].at(-1).pending, true); assert.equal(states[1].at(-1).pending, true);
  await tick(36_000); assert.equal(reads, 1);
  online(false); finish(); await Promise.resolve(); await Promise.resolve();
  assert.equal(states[0].at(-1).status, "offline");
  online(true); await tick(0); assert.equal(reads, 2);
  first.stop(); second.stop(); finish(); await Promise.resolve(); await Promise.resolve();
  online(false); online(true); await tick(24_000);
  assert.equal(reads, 2); assert.equal(timers.size, 0);
});

test("Pix automatic window expires; manual verification still works and renews it", async () => {
  let reads = 0; let latest;
  const poll = subscribePixPoll({}, { read: async () => { reads++; }, onStatus: (state) => { latest = state; } });
  await tick(15 * 60_000);
  assert.equal(latest.status, "paused"); const before = reads;
  await tick(60_000); assert.equal(reads, before);
  poll.verify(); await tick(0); assert.equal(reads, before + 1); assert.equal(latest.status, "active");
  poll.stop();
});

test("a Pix with automatic polling disabled only reads on manual verification", async () => {
  let reads = 0; let latest;
  const poll = subscribePixPoll({}, { automatic: false, read: async () => { reads++; }, onStatus: (state) => { latest = state; } });
  await tick(24_000); assert.equal(reads, 0);
  poll.verify(); await tick(0); assert.equal(reads, 1); assert.equal(latest.status, "paused");
  visible(false); visible(true); await tick(0); assert.equal(reads, 1);
  poll.stop();
});
