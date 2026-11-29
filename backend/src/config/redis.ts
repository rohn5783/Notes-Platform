import crypto from "node:crypto";
import { createClient, RESP_TYPES } from "redis";

export const PUBLISHED_CATALOG_CACHE_KEY = "catalog:published:v1";
export const PUBLISHED_CATALOG_CACHE_TTL_SECONDS = 120;

const releaseLockScript = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
`;

type AppRedisClient = ReturnType<typeof createClient>;

let redisClient: AppRedisClient | undefined;
let binaryRedisClient: ReturnType<AppRedisClient["withTypeMapping"]> | undefined;
let connectPromise: Promise<AppRedisClient> | undefined;
let configuredRedisUrl: string | undefined;

export function getRedisClient() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;

  if (redisClient && configuredRedisUrl === redisUrl) {
    return redisClient;
  }

  configuredRedisUrl = redisUrl;
  binaryRedisClient = undefined;
  redisClient = createClient({
    url: redisUrl,
    pingInterval: 30_000,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => Math.min(retries * 200, 5_000),
    },
  });
  redisClient.on("error", (error) => {
    console.error("Redis connection error:", error.message);
  });
  return redisClient;
}

function getBinaryRedisClient() {
  const client = getRedisClient();
  if (!client?.isReady) return null;
  if (!binaryRedisClient) {
    binaryRedisClient = client.withTypeMapping({
      [RESP_TYPES.BLOB_STRING]: Buffer,
    });
  }
  return binaryRedisClient;
}

export async function connectRedis() {
  const client = getRedisClient();
  if (!client) {
    console.warn("REDIS_URL is not set; using process-local rate limits without API caching.");
    return false;
  }
  if (client.isReady) return true;
  if (!connectPromise) {
    connectPromise = client.connect().finally(() => {
      connectPromise = undefined;
    });
  }

  try {
    await connectPromise;
    console.log("Connected to Redis");
    return true;
  } catch (error) {
    console.error("Redis unavailable; using process-local rate limits without API caching:", error.message);
    return false;
  }
}

export async function getCachedString(key: string): Promise<string | null> {
  const client = getRedisClient();
  if (!client?.isReady) return null;

  try {
    const value = await client.get(key);
    return typeof value === "string" ? value : null;
  } catch (error) {
    console.error("Redis string cache read failed:", error.message);
    return null;
  }
}

export async function setCachedString(key: string, value: string, ttlSeconds: number): Promise<void> {
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    await client.set(key, value, { EX: ttlSeconds });
  } catch (error) {
    console.error("Redis string cache write failed:", error.message);
  }
}

export async function getCachedJson<T = any>(key: string): Promise<T | null> {
  const value = await getCachedString(key);
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    console.error("Redis JSON cache parse failed:", error.message);
    return null;
  }
}

export async function setCachedJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  await setCachedString(key, JSON.stringify(value), ttlSeconds);
}

export async function getCachedBuffer(key: string): Promise<Buffer | null> {
  const binaryClient = getBinaryRedisClient();
  if (!binaryClient) return null;

  try {
    const value = await binaryClient.get(key);
    return Buffer.isBuffer(value) ? value : null;
  } catch (error) {
    console.error("Redis binary cache read failed:", error.message);
    return null;
  }
}

export async function setCachedBuffer(key: string, buffer: Buffer, ttlSeconds: number): Promise<void> {
  const client = getRedisClient();
  if (!client?.isReady || !Buffer.isBuffer(buffer) || buffer.length === 0) return;

  try {
    await client.set(key, buffer, { EX: ttlSeconds });
  } catch (error) {
    console.error("Redis binary cache write failed:", error.message);
  }
}

export async function deleteCacheKey(key: string): Promise<void> {
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    await client.del(key);
  } catch (error) {
    console.error("Redis cache invalidation failed:", error.message);
  }
}

export async function deleteCacheKeys(keys: string[]): Promise<void> {
  const client = getRedisClient();
  if (!client?.isReady || keys.length === 0) return;

  try {
    await client.del(keys);
  } catch (error) {
    console.error("Redis multi-key invalidation failed:", error.message);
  }
}

export async function deleteCachePrefix(prefix: string): Promise<void> {
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    const batch: string[] = [];
    for await (const key of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      if (Array.isArray(key)) {
        batch.push(...key.map(String));
      } else {
        batch.push(String(key));
      }
      if (batch.length >= 100) {
        await client.del(batch.splice(0, batch.length));
      }
    }
    if (batch.length > 0) {
      await client.del(batch);
    }
  } catch (error) {
    console.error("Redis prefix invalidation failed:", error.message);
  }
}

/**
 * Atomically claims a one-time or cooldown key in Redis.
 * Returns true if the caller claimed it (or Redis is unavailable), false if already claimed.
 */
export async function claimOnceKey(key: string, ttlSeconds: number): Promise<boolean> {
  const client = getRedisClient();
  if (!client?.isReady) return true;

  try {
    const result = await client.set(key, "1", { NX: true, EX: ttlSeconds });
    return result === "OK";
  } catch (error) {
    console.error("Redis claim key failed:", error.message);
    return true;
  }
}

/**
 * Acquires a short-lived distributed lock.
 * Returns a lock token string if acquired, "bypass" if Redis is unavailable, or null if contended.
 */
export async function acquireRedisLock(key: string, ttlMs: number): Promise<string | null> {
  const client = getRedisClient();
  if (!client?.isReady) return "bypass";

  const token = crypto.randomUUID();
  try {
    const result = await client.set(key, token, { NX: true, PX: ttlMs });
    return result === "OK" ? token : null;
  } catch (error) {
    console.error("Redis lock acquire failed:", error.message);
    return "bypass";
  }
}

export async function releaseRedisLock(key: string, token: string | null): Promise<void> {
  if (!token || token === "bypass") return;
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    await client.eval(releaseLockScript, { keys: [key], arguments: [token] });
  } catch (error) {
    console.error("Redis lock release failed:", error.message);
  }
}
