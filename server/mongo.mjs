/**
 * Shared MongoDB Atlas connector for Vercel Serverless Functions.
 * Reuses a global MongoClient promise across warm invocations to avoid connection storms.
 */
import { MongoClient } from 'mongodb';

const CLIENT_CACHE_KEY = '__fmMongoClientPromises';
const INDEX_CACHE_KEY = '__fmMongoIndexesReady';

export function getMongoConfig(env = process.env) {
  const uri = String(env.MONGODB_URI || '').trim();
  const dbName = String(env.MONGODB_DB || 'formmitra').trim() || 'formmitra';
  return { uri, dbName, configured: Boolean(uri) };
}

export function isMongoConfigured(env = process.env) {
  return getMongoConfig(env).configured;
}

async function ensureIndexes(db, cacheKey) {
  if (!globalThis[INDEX_CACHE_KEY]) globalThis[INDEX_CACHE_KEY] = new Set();
  if (globalThis[INDEX_CACHE_KEY].has(cacheKey)) return;
  await Promise.all([
    db.collection('users').createIndex({ identifier: 1 }, { unique: true }),
    db.collection('users').createIndex({ createdAt: -1 }),
    db.collection('biz_workspaces').createIndex({ userId: 1 }, { unique: true }),
    db.collection('pro_keys').createIndex({ createdAt: -1 }),
    db.collection('trials').createIndex({ updatedAt: -1 }),
    db.collection('admin_failures').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  globalThis[INDEX_CACHE_KEY].add(cacheKey);
}

/**
 * Returns a connected MongoDB `Db` instance (or throws if MONGODB_URI is missing).
 * Accepts optional `deps.db` for unit tests without a live database.
 */
export async function getMongoDb(env = process.env, deps = {}) {
  if (deps?.db) return deps.db;
  const { uri, dbName, configured } = getMongoConfig(env);
  if (!configured) {
    throw new Error('MongoDB is not configured (MONGODB_URI missing).');
  }
  if (!globalThis[CLIENT_CACHE_KEY]) globalThis[CLIENT_CACHE_KEY] = new Map();
  const cache = globalThis[CLIENT_CACHE_KEY];
  let clientPromise = cache.get(uri);
  if (!clientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 8,
      serverSelectionTimeoutMS: 8_000,
    });
    clientPromise = client.connect().catch((err) => {
      cache.delete(uri);
      throw err;
    });
    cache.set(uri, clientPromise);
  }
  const client = await clientPromise;
  const db = client.db(dbName);
  await ensureIndexes(db, `${uri}::${dbName}`);
  return db;
}
