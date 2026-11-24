import { createClient } from "redis";

export const PUBLISHED_CATALOG_CACHE_KEY = "catalog:published:v1";
export const PUBLISHED_CATALOG_CACHE_TTL_SECONDS = 120;

let redisClient;
let connectPromise;

export function getRedisClient() {
  if (!process.env.REDIS_URL) return null;
  if (redisClient) return redisClient;

  redisClient = createClient({ url: process.env.REDIS_URL });
  redisClient.on("error", (error) => {
    console.error("Redis connection error:", error.message);
  });
  return redisClient;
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

export async function getCachedJson(key) {
  const client = getRedisClient();
  if (!client?.isReady) return null;

  try {
    const value = await client.get(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.error("Redis cache read failed:", error.message);
    return null;
  }
}

export async function setCachedJson(key, value, ttlSeconds) {
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch (error) {
    console.error("Redis cache write failed:", error.message);
  }
}

export async function deleteCacheKey(key) {
  const client = getRedisClient();
  if (!client?.isReady) return;

  try {
    await client.del(key);
  } catch (error) {
    console.error("Redis cache invalidation failed:", error.message);
  }
}
