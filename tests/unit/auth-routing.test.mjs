import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAuth, hashPassword, verifyPassword, verifySessionToken } from '../../server/auth.mjs';
import { orderForMode, TOOL_IDS } from '../../src/app/toolRegistry.js';
import { getModeConfig } from '../../src/app/modeRegistry.js';

const env = { AUTH_SECRET: 'synthetic-test-signing-secret', NODE_ENV: 'production' };
const origin = 'https://formmitra.test';
function database(initial = [], race = null) {
  const docs = initial.map(doc => ({ ...doc }));
  return { docs, collection() { return {
    async findOne(query) { return docs.find(doc => Object.entries(query).every(([key, value]) => doc[key] === value)) || null; },
    async insertOne(doc) {
      if (race) { docs.push(race); throw Object.assign(new Error('duplicate'), { code: 11000 }); }
      assert.equal(docs.some(item => item.identifier === doc.identifier), false);
      docs.push(doc);
    },
    async updateOne(query, update) { const doc = docs.find(item => item._id === query._id); Object.assign(doc, update.$set); },
  }; } };
}
const request = (db, body, settings = env) => handleAuth({ method: 'POST', origin, body }, settings,
  { db, allowedOriginsFn: () => [origin] });
const account = (password = 'secret123') => ({ _id: 'usr-existing', identifier: 'email:owner@example.test',
  email: 'owner@example.test', phone: '', role: 'admin', name: 'Existing Owner', passwordHash: hashPassword(password) });

test('automatic account flow signs in an existing owner without creating or changing the account', async () => {
  const db = database([account()]);
  const out = await request(db, { action: 'continue', identifier: 'OWNER@example.test', password: 'secret123', name: 'Replacement' });
  assert.equal(out.status, 200);
  assert.equal(db.docs.length, 1);
  assert.equal(out.json.user.name, 'Existing Owner');
  assert.equal(out.json.user.role, 'admin');
  assert.equal(verifySessionToken(out.json.token, env).userId, 'usr-existing');
  assert.match(out.headers['Set-Cookie'], /HttpOnly/);
  assert.match(out.headers['Set-Cookie'], /Secure/);
  assert.equal(out.json.user.passwordHash, undefined);
});

test('automatic account flow creates a new ordinary account with a hashed password', async () => {
  const db = database();
  const out = await request(db, { action: 'continue', identifier: '+91 98765 43210', password: 'secret123', name: 'Cafe' });
  assert.equal(out.status, 200);
  assert.equal(db.docs.length, 1);
  assert.equal(out.json.user.phone, '9876543210');
  assert.equal(out.json.user.role, 'user');
  assert.equal(verifyPassword('secret123', db.docs[0].passwordHash), true);
});

test('wrong passwords never turn an existing account into signup or replace its password', async () => {
  const existing = account();
  const db = database([existing]);
  const out = await request(db, { action: 'continue', identifier: 'owner@example.test', password: 'wrong123' });
  assert.equal(out.status, 401);
  assert.equal(out.json.token, undefined);
  assert.equal(db.docs.length, 1);
  assert.equal(db.docs[0].passwordHash, existing.passwordHash);
});

test('automatic signup cannot claim seeded or requested administrator privileges', async () => {
  const db = database();
  const out = await request(db, { action: 'continue', identifier: 'owner@example.test', password: 'secret123', adminSecret: 'admin-test' },
    { ...env, ADMIN_IDENTIFIERS: 'owner@example.test', FM_ADMIN_SECRET: 'admin-test' });
  assert.equal(out.status, 200);
  assert.equal(out.json.user.role, 'user');
});

test('concurrent account creation resolves an identifier conflict through password verification', async () => {
  const winner = account();
  const db = database([], winner);
  const out = await request(db, { action: 'continue', identifier: 'owner@example.test', password: 'secret123' });
  assert.equal(out.status, 200);
  assert.equal(out.json.user.id, winner._id);
  assert.equal(db.docs.length, 1);
});

test('a concurrent signup with another password cannot authenticate the losing request', async () => {
  const db = database([], account('different123'));
  const out = await request(db, { action: 'continue', identifier: 'owner@example.test', password: 'secret123' });
  assert.equal(out.status, 401);
  assert.equal(out.json.token, undefined);
});

test('automatic account flow validates credentials before creating a record', async () => {
  for (const body of [{ identifier: 'bad', password: 'secret123' }, { identifier: 'owner@example.test', password: 'tiny' },
    { identifier: 'owner@example.test', password: 'x'.repeat(129) }]) {
    const db = database();
    assert.equal((await request(db, { action: 'continue', ...body })).status, 400);
    assert.equal(db.docs.length, 0);
  }
});

test('legacy explicit login and signup keep their existing behavior', async () => {
  const db = database([account()]);
  assert.equal((await request(db, { action: 'login', identifier: 'owner@example.test', password: 'secret123' })).status, 200);
  assert.equal((await request(db, { action: 'signup', identifier: 'owner@example.test', password: 'secret123' })).status, 409);
  assert.equal((await request(db, { action: 'signup', identifier: 'another@example.test', password: 'secret123' })).status, 200);
});

test('Document Scan is second in every built-in mode with common tools first and all deep links preserved', () => {
  for (const mode of ['cafe', 'business', 'both', '', 'unknown', undefined]) {
    const { primary, more, hidden = [] } = orderForMode(mode);
    assert.equal(primary[1], 'scanner', String(mode));
    assert.deepEqual(primary.slice(0,3), ['note_excel','scanner','aadhaar']);
    assert.deepEqual([...primary, ...more, ...hidden].sort(), [...TOOL_IDS].sort());
  }
  for (const mode of ['cafe', 'business', 'both']) assert.equal(getModeConfig(mode).toolOrder[1], 'scanner');
});
