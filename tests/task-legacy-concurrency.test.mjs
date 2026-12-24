import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { readSource } from "./_source.mjs";

const id = '11111111-1111-4111-8111-111111111111';
const author = '22222222-2222-4222-8222-222222222222';
const currentVersion = '2026-11-09T18:01:00.000001+00:00';
const staleVersion = '2026-11-09T18:00:00.000001+00:00';

function loadAction(file) {
  const row = { id, created_by: author, title: 'New title from queue', updated_at: currentVersion, done_at: null };
  const client = { from() { return {
    delete() { const conditions = []; const chain = {
      eq(key, value) { conditions.push([key, value]); return chain; },
      select() { const match = conditions.every(([key, value]) => row[key] === value); if (match) row.deleted = true; return Promise.resolve({ data: match ? [{ id }] : [], error: null }); },
    }; return chain; },
    update(patch) { const conditions = []; const chain = {
      eq(key, value) { conditions.push([key, value]); return chain; },
      is(key, value) { conditions.push([key, value]); return chain; },
      select() { const match = conditions.every(([key, value]) => row[key] === value); if (match) Object.assign(row, patch); return Promise.resolve({ data: match ? [{ id }] : [], error: null }); },
    }; return chain; },
  }; } };
  const module = { exports: {} };
  const imports = {
    'zod': { z }, 'next/cache': { revalidatePath() {} },
    'next/navigation': { redirect(url) { throw Object.assign(new Error('redirect'), { url }); } },
    '@/lib/auth/access': { getAccessContext: async () => ({ client, user: { id: author }, membership: { active: true, role: 'operator', operator_role: 'admin' } }) },
    '@/lib/operator/task-date': { parseTaskDateTime: value => new Date(`${value}:00-03:00`) },
  };
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { module, exports: module.exports, require: name => imports[name] ?? {}, Date, URLSearchParams });
  return { actions: module.exports, row };
}

for (const [file, action, extra] of [
  ['../src/app/actions/operator-edits.ts', 'updateTask', { title: 'Stale title', due_at: '2026-12-01T10:00' }],
  ['../src/app/actions/operator-tools.ts', 'setTaskDone', { done: 'true' }],
  ['../src/app/actions/operator-tools.ts', 'deleteTask', {}],
]) {
  test(`${action} refuses stale reminder form after a queue edit`, async () => {
    const { actions, row } = loadAction(file);
    const form = new FormData();
    for (const [key, value] of Object.entries({ id, version: staleVersion, ...extra })) form.set(key, value);
    await assert.rejects(actions[action](form), error => error.url.includes('erro='));
    assert.equal(row.title, 'New title from queue');
    assert.equal(row.done_at, null);
    assert.equal(row.deleted, undefined);
  });
  test(`${action} still accepts the current reminder version`, async () => {
    const { actions, row } = loadAction(file);
    const form = new FormData();
    for (const [key, value] of Object.entries({ id, version: currentVersion, ...extra })) form.set(key, value);
    await assert.rejects(actions[action](form), error => !error.url.includes('erro='));
    if (action === 'updateTask') assert.equal(row.title, 'Stale title');
    else if (action === 'deleteTask') assert.equal(row.deleted, true);
    else assert.notEqual(row.done_at, null);
  });
}
