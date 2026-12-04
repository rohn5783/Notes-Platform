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

type AppValkeyClient = ReturnType<typeof createClient>;

let valkeyClient: AppValkeyClient | undefined;
let binaryValkeyClient: ReturnType<AppValkeyClient["withTypeMapping"]> | undefined;
let connectPromise: Promise<AppValkeyClient> | undefined;
let configuredValkeyUrl: string | undefined;
let legacyRedisWarningEmitted = false;

export function getSafeValkeyErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/(rediss?:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi, "$1[redacted]@");
}

export function resolveValkeyUrl(env: NodeJS.ProcessEnv = process.env) {
  const valkeyUrl = env.VALKEY_URL?.trim();
  if (valkeyUrl) return valkeyUrl;

  const legacyRedisUrl = env.REDIS_URL?.trim();
  return legacyRedisUrl || null;
}

function logLegacyRedisFallback() {
  const valkeyUrl = process.env.VALKEY_URL?.trim();
  const legacyRedisUrl = process.env.REDIS_URL?.trim();
  if (!valkeyUrl && legacyRedisUrl && !legacyRedisWarningEmitted) {
    legacyRedisWarningEmitted = true;
    console.warn("VALKEY_URL is unset; using legacy REDIS_URL for rollback compatibility.");
  }
}

export function getValkeyClient() {
  const valkeyUrl = resolveValkeyUrl();
  if (!valkeyUrl) return null;
  logLegacyRedisFallback();

  if (valkeyClient && configuredValkeyUrl === valkeyUrl) {
    return valkeyClient;
  }

  try {
    const client = createClient({
      url: valkeyUrl,
      pingInterval: 30_000,
      socket: {
        connectTimeout: 5_000,
        reconnectStrategy: (retries) => Math.min(retries * 200, 5_000),
      },
    }) as AppValkeyClient;
    client.on("error", (error) => {
      console.error("Valkey connection error:", getSafeValkeyErrorMessage(error));
    });
    configuredValkeyUrl = valkeyUrl;
    binaryValkeyClient = undefined;
    valkeyClient = client;
    return client;
  } catch (error) {
    console.error("Valkey client configuration failed:", getSafeValkeyErrorMessage(error));
    return null;
  }
}

function getBinaryValkeyClient() {
  const client = getValkeyClient();
  if (!client?.isReady) return null;
  if (!binaryValkeyClient) {
    binaryValkeyClient = client.withTypeMapping({
      [RESP_TYPES.BLOB_STRING]: Buffer,
    }) as ReturnType<AppValkeyClient["withTypeMapping"]>;
  }
  return binaryValkeyClient;
}

export async function connectValkey() {
  const client = getValkeyClient();
  if (!client) {
    console.warn("VALKEY_URL is not set; using process-local rate limits without API caching.");
    return false;
  }
  try {
    if (!client.isReady) {
      if (!connectPromise) {
        connectPromise = client.connect().finally(() => {
          connectPromise = undefined;
        });
      }
      await connectPromise;
    }
    const pong = await client.ping();
    if (pong !== "PONG") throw new Error("Valkey PING returned an unexpected response.");
    console.log("Connected to Valkey (PING/PONG succeeded)");
    return true;
  } catch (error) {
    console.error("Valkey unavailable; using process-local rate limits without API caching:", getSafeValkeyErrorMessage(error));
    return false;
  }
}

export async function getCachedString(key: string): Promise<string | null> {
  const client = getValkeyClient();
  if (!client?.isReady) return null;

  try {
    const value = await client.get(key);
    return typeof value === "string" ? value : null;
  } catch (error) {
    console.error("Valkey string cache read failed:", getSafeValkeyErrorMessage(error));
    return null;
  }
}

export async function setCachedString(key: string, value: string, ttlSeconds: number): Promise<void> {
  const client = getValkeyClient();
  if (!client?.isReady) return;

  try {
    await client.set(key, value, { EX: ttlSeconds });
  } catch (error) {
    console.error("Valkey string cache write failed:", getSafeValkeyErrorMessage(error));
  }
}

export async function getCachedJson<T = any>(key: string): Promise<T | null> {
  const value = await getCachedString(key);
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    console.error("Valkey JSON cache parse failed:", getSafeValkeyErrorMessage(error));
    return null;
  }
}

export async function setCachedJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  await setCachedString(key, JSON.stringify(value), ttlSeconds);
}

export async function getCachedBuffer(key: string): Promise<Buffer | null> {
  const binaryClient = getBinaryValkeyClient();
  if (!binaryClient) return null;

  try {
    const value = await binaryClient.get(key);
    return Buffer.isBuffer(value) ? value : null;
  } catch (error) {
    console.error("Valkey binary cache read failed:", getSafeValkeyErrorMessage(error));
    return null;
  }
}

export async function setCachedBuffer(key: string, buffer: Buffer, ttlSeconds: number): Promise<void> {
  const client = getValkeyClient();
  if (!client?.isReady || !Buffer.isBuffer(buffer) || buffer.length === 0) return;

  try {
    await client.set(key, buffer, { EX: ttlSeconds });
  } catch (error) {
    console.error("Valkey binary cache write failed:", getSafeValkeyErrorMessage(error));
  }
}

export async function deleteCacheKey(key: string): Promise<void> {
  const client = getValkeyClient();
  if (!client?.isReady) return;

  try {
    await client.del(key);
  } catch (error) {
    console.error("Valkey cache invalidation failed:", getSafeValkeyErrorMessage(error));
  }
}

export async function deleteCacheKeys(keys: string[]): Promise<void> {
  const client = getValkeyClient();
  if (!client?.isReady || keys.length === 0) return;

  try {
    await client.del(keys);
  } catch (error) {
    console.error("Valkey multi-key invalidation failed:", getSafeValkeyErrorMessage(error));
  }
}

export async function deleteCachePrefix(prefix: string): Promise<void> {
  const client = getValkeyClient();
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
    console.error("Valkey prefix invalidation failed:", getSafeValkeyErrorMessage(error));
  }
}

/**
 * Atomically claims a one-time or cooldown key in Valkey.
 * Returns true if the caller claimed it (or Valkey is unavailable), false if already claimed.
 */
export async function claimOnceKey(key: string, ttlSeconds: number): Promise<boolean> {
  const client = getValkeyClient();
  if (!client?.isReady) return true;

  try {
    const result = await client.set(key, "1", { NX: true, EX: ttlSeconds });
    return result === "OK";
  } catch (error) {
    console.error("Valkey claim key failed:", getSafeValkeyErrorMessage(error));
    return true;
  }
}

/**
 * Acquires a short-lived distributed lock.
 * Returns a lock token string if acquired, "bypass" if Valkey is unavailable, or null if contended.
 */
export async function acquireValkeyLock(key: string, ttlMs: number): Promise<string | null> {
  const client = getValkeyClient();
  if (!client?.isReady) return "bypass";

  const token = crypto.randomUUID();
  try {
    const result = await client.set(key, token, { NX: true, PX: ttlMs });
    return result === "OK" ? token : null;
  } catch (error) {
    console.error("Valkey lock acquire failed:", getSafeValkeyErrorMessage(error));
    return "bypass";
  }
}

export async function releaseValkeyLock(key: string, token: string | null): Promise<void> {
  if (!token || token === "bypass") return;
  const client = getValkeyClient();
  if (!client?.isReady) return;

  try {
    await client.eval(releaseLockScript, { keys: [key], arguments: [token] });
  } catch (error) {
    console.error("Valkey lock release failed:", getSafeValkeyErrorMessage(error));
  }
}
