import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAuth, normalizeIdentifier } from '../../server/auth.mjs';
import { handleBizMitra } from '../../server/bizmitra.mjs';
import { handleAdminKeys, releaseAiReservation, reserveAiAccess, verifyProKey } from '../../server/ai-access.mjs';
import { createEmptyBizState, createQuotationFromNote } from '../../src/core/bizmitraStore.js';

function matchesFilter(doc, filter = {}) {
  for (const [k, cond] of Object.entries(filter)) {
    if (k === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = doc[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$ne' in cond && val === cond.$ne) return false;
      if ('$lt' in cond && !(Number(val) < Number(cond.$lt))) return false;
      if ('$gt' in cond && !(Number(val) > Number(cond.$gt))) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function makeMockMongoDb() {
  const tables = new Map();
  const col = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    const store = tables.get(name);
    const applyUpdate = (doc, update) => {
      const next = { ...doc };
      if (update.$set) Object.assign(next, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] || 0) + Number(delta);
        }
      }
      return next;
    };
    return {
      async createIndex() {},
      async findOne(filter = {}) {
        for (const doc of store.values()) {
          if (matchesFilter(doc, filter)) return structuredClone(doc);
        }
        return null;
      },
      async insertOne(doc) {
        const key = String(doc._id || doc.id);
        store.set(key, structuredClone(doc));
        return { insertedId: key };
      },
      async updateOne(filter = {}, update = {}, opts = {}) {
        for (const [key, doc] of store.entries()) {
          if (matchesFilter(doc, filter)) {
            store.set(key, applyUpdate(doc, update));
            return { matchedCount: 1, modifiedCount: 1 };
          }
        }
        if (opts.upsert) {
          const base = { ...filter, ...(update.$setOnInsert || {}) };
          const created = applyUpdate(base, update);
          const key = String(created._id || created.userId || Math.random());
          if (!created._id) created._id = key;
          store.set(key, created);
          return { matchedCount: 0, upsertedCount: 1 };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      },
      async findOneAndUpdate(filter = {}, update = {}, opts = {}) {
        for (const [key, doc] of store.entries()) {
          if (matchesFilter(doc, filter)) {
            const next = applyUpdate(doc, update);
            store.set(key, next);
            return opts.returnDocument === 'after' ? structuredClone(next) : structuredClone(doc);
          }
        }
        return null;
      },
      async deleteOne(filter = {}) {
        for (const [key, doc] of store.entries()) {
          if (matchesFilter(doc, filter)) {
            store.delete(key);
            return { deletedCount: 1 };
          }
        }
        return { deletedCount: 0 };
      },
      find(filter = {}) {
        let rows = [...store.values()].filter((d) => matchesFilter(d, filter)).map((d) => structuredClone(d));
        return {
          sort(spec = {}) {
            const [[field, dir]] = Object.entries(spec);
            rows.sort((a, b) => (Number(a[field] || 0) - Number(b[field] || 0)) * (dir < 0 ? -1 : 1));
            return this;
          },
          limit(n) {
            rows = rows.slice(0, n);
            return this;
          },
          async toArray() {
            return rows;
          },
        };
      },
    };
  };
  return { collection: col };
}

const ENV = {
  NODE_ENV: 'production',
  VERCEL_ENV: 'production',
  MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/formmitra',
  AUTH_SECRET: 'test-auth-secret-32-chars-minimum',
  FM_ADMIN_SECRET: 'super-admin-secret',
  FORMMITRA_APP_ORIGIN: 'https://docmitra1.vercel.app',
};

test('identifier normalization accepts Indian 10-digit phones and emails cleanly', () => {
  assert.deepEqual(normalizeIdentifier('+91 98765-43210'), {
    identifier: 'phone:9876543210', email: '', phone: '9876543210', kind: 'phone',
  });
  assert.deepEqual(normalizeIdentifier('  Owner@Cafe.IN '), {
    identifier: 'email:owner@cafe.in', email: 'owner@cafe.in', phone: '', kind: 'email',
  });
  assert.equal(normalizeIdentifier('12345'), null);
});

test('MongoDB auth signup, login, BizMitra cloud sync, and admin user management work end-to-end', async () => {
  const db = makeMockMongoDb();
  const deps = { db };
  const origin = 'https://docmitra1.vercel.app';

  // Sign up regular user with mobile number
  const signup = await handleAuth(
    { method: 'POST', origin, body: { action: 'signup', identifier: '9876543210', password: 'password123', name: 'Verma Cafe' } },
    ENV,
    deps
  );
  assert.equal(signup.status, 200);
  assert.equal(signup.json.user.role, 'user');
  assert.ok(signup.json.token);

  // BizMitra sync merges guest local quotation cleanly to cloud
  const guest = createQuotationFromNote(createEmptyBizState(), {
    title: 'Guest Quote',
    partyName: 'Ravi',
    rows: [{ item: 'Door', qty: 1, rateMin: 1200, amount: 1200 }],
  }).state;
  const sync1 = await handleBizMitra(
    { method: 'POST', origin, headers: { authorization: `Bearer ${signup.json.token}` }, body: { action: 'sync', state: guest } },
    ENV,
    deps
  );
  assert.equal(sync1.status, 200);
  assert.equal(sync1.json.state.quotations.length, 1);

  const load = await handleBizMitra(
    { method: 'POST', origin, headers: { authorization: `Bearer ${signup.json.token}` }, body: { action: 'load' } },
    ENV,
    deps
  );
  assert.equal(load.status, 200);
  assert.equal(load.json.state.quotations[0].title, 'Guest Quote');

  // Sign up admin using adminSecret and manage users + Pro keys
  const adminSignup = await handleAuth(
    { method: 'POST', origin, body: { action: 'signup', identifier: 'admin@formmitra.in', password: 'adminpass123', adminSecret: ENV.FM_ADMIN_SECRET } },
    ENV,
    deps
  );
  assert.equal(adminSignup.status, 200);
  assert.equal(adminSignup.json.user.role, 'admin');

  const usersRes = await handleAuth(
    { method: 'POST', origin, headers: { authorization: `Bearer ${adminSignup.json.token}` }, body: { action: 'list_users' } },
    ENV,
    deps
  );
  assert.equal(usersRes.status, 200);
  assert.equal(usersRes.json.users.length, 2);
});

test('MongoDB Pro keys and 10-scan trials enforce quotas atomically', async () => {
  const db = makeMockMongoDb();
  const deps = { db };
  const origin = 'https://docmitra1.vercel.app';
  const trialId = '11111111-2222-4333-8444-555555555555';

  // 10 free trial scans allowed, 11th returns 402
  for (let i = 0; i < 10; i++) {
    const r = await reserveAiAccess({ trialId }, ENV, fetch, deps);
    assert.equal(r.allowed, true);
    assert.equal(r.remaining, 9 - i);
  }
  const blocked = await reserveAiAccess({ trialId }, ENV, fetch, deps);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.status, 402);

  // Admin creates a 2-scan Pro key in MongoDB
  const created = await handleAdminKeys(
    { method: 'POST', origin, ip: '1.1.1.1', headers: { 'x-admin-secret': ENV.FM_ADMIN_SECRET }, body: { action: 'create', label: 'Mongo Shop', maxScans: 2 } },
    ENV,
    fetch,
    null,
    deps
  );
  assert.equal(created.status, 200);
  const code = created.json.item.code;
  const listed = await handleAdminKeys(
    { method: 'POST', origin, ip: '1.1.1.1', headers: { 'x-admin-secret': ENV.FM_ADMIN_SECRET }, body: { action: 'list' } },
    ENV,
    fetch,
    null,
    deps
  );
  assert.equal(listed.json.backend, 'mongodb');
  assert.equal(listed.json.items.length, 1);

  assert.equal((await verifyProKey(code, ENV, fetch, deps)).ok, true);
  const s1 = await reserveAiAccess({ accessKey: code }, ENV, fetch, deps);
  assert.equal(s1.allowed, true);
  assert.equal(s1.remaining, 1);
  const s2 = await reserveAiAccess({ accessKey: code }, ENV, fetch, deps);
  assert.equal(s2.allowed, true);
  assert.equal(s2.remaining, 0);
  const s3 = await reserveAiAccess({ accessKey: code }, ENV, fetch, deps);
  assert.equal(s3.allowed, false);
  assert.equal(s3.status, 402);

  // Releasing a failed scan restores quota
  await releaseAiReservation(s2, ENV, fetch, deps);
  const s4 = await reserveAiAccess({ accessKey: code }, ENV, fetch, deps);
  assert.equal(s4.allowed, true);
});
