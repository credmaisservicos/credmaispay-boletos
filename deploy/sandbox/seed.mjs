import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const root = '/opt/credmais-sandbox';
assert.equal(hostname(), 'srv2261658');
assert.ok(existsSync(`${root}/SANDBOX`));
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, 'http://127.0.0.1:54321');
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const path = `${root}/private/accounts.json`;
const accounts = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
const save = () => writeFileSync(path, JSON.stringify(accounts, null, 2) + '\n', { mode: 0o600 });
const must = (result) => { if (result.error) throw Error(result.error.message); return result.data; };
for (const [key, email, phone] of [
  ['operator', 'qa-sandbox-admin@example.com', '+15555550100'],
  ['store', 'qa-sandbox-loja@example.com', '+15555550101'],
]) {
  if (!accounts[key]) {
    const password = randomBytes(24).toString('base64url');
    const { user } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
    accounts[key] = { id: user.id, email, password, phone };
    save();
  }
  const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
  must(await client.auth.signInWithPassword({ email, password: accounts[key].password }));
  const factors = must(await client.auth.mfa.listFactors());
  let factor = factors.all.find(item => item.factor_type === 'phone');
  if (!factor) factor = must(await client.auth.mfa.enroll({ factorType: 'phone', phone }));
  const challenge = must(await client.auth.mfa.challenge({ factorId: factor.id, channel: 'sms' }));
  const code = execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-X', '-qAt', '-c',
    `select code from sandbox_ops.sms_outbox where phone='${phone.slice(1)}' order by created_at desc limit 1`],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'postgres' } }).trim();
  assert.match(code, /^\d{6}$/);
  const verification = must(await client.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.id, code }));
  assert.equal(JSON.parse(Buffer.from(verification.access_token.split('.')[1], 'base64url')).aal, 'aal2');
  await client.auth.signOut();
}
const storeValues = { name: 'Loja QA Sandbox', slug: 'loja-teste-qa-sandbox', segment: 'outro' };
const store = must(await (accounts.store.store_id
  ? admin.from('stores').update(storeValues).eq('id', accounts.store.store_id)
  : admin.from('stores').upsert(storeValues, { onConflict: 'slug' })).select('id').single());
must(await admin.from('user_memberships').upsert({ user_id: accounts.operator.id, role: 'operator', operator_role: 'admin', active: true }));
must(await admin.from('user_memberships').upsert({ user_id: accounts.store.id, role: 'store_admin', store_id: store.id, active: true }));
accounts.store.store_id = store.id;
save();
console.log('SANDBOX_ACCOUNTS_READY: operador e loja; MFA nativo validado com números de teste.');
