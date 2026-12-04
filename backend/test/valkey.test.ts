import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, test } from "node:test";

const originalValkeyUrl = process.env.VALKEY_URL;
const originalRedisUrl = process.env.REDIS_URL;
const valkeyTestUrl = process.env.VALKEY_TEST_URL?.trim();
if (valkeyTestUrl) {
  process.env.VALKEY_URL = valkeyTestUrl;
  delete process.env.REDIS_URL;
}

const {
  acquireValkeyLock,
  claimOnceKey,
  connectValkey,
  deleteCacheKey,
  deleteCachePrefix,
  getCachedBuffer,
  getCachedJson,
  getCachedString,
  getValkeyClient,
  resolveValkeyUrl,
  releaseValkeyLock,
  setCachedBuffer,
  setCachedJson,
  setCachedString,
} = await import("../src/config/valkey.js");
const { ValkeyRateLimitStore } = await import("../src/middleware/valkey-rate-limit.js");

const prefix = `valkey-migration-test:${process.pid}:${crypto.randomUUID()}:`;
let integrationClient: ReturnType<typeof getValkeyClient>;
const integrationOptions = { skip: !valkeyTestUrl };

function rateLimitIncrement(store: InstanceType<typeof ValkeyRateLimitStore>, key: string, windowMs: number) {
  return new Promise<{ current: number; ttl: number }>((resolve, reject) => {
    store.incr(key, (error, result) => {
      if (error) reject(error);
      else if (!result) reject(new Error("Rate-limit store returned no result."));
      else resolve(result);
    }, windowMs);
  });
}

before(async () => {
  if (!valkeyTestUrl) return;
  assert.equal(await connectValkey(), true, "VALKEY_TEST_URL should connect and answer PING");
  integrationClient = getValkeyClient();
  assert.ok(integrationClient?.isReady);
});

after(async () => {
  if (integrationClient?.isReady) {
    const keys: string[] = [];
    for await (const key of integrationClient.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      keys.push(String(key));
    }
    if (keys.length) await integrationClient.del(keys);
    await integrationClient.close();
  }
  if (originalValkeyUrl === undefined) delete process.env.VALKEY_URL;
  else process.env.VALKEY_URL = originalValkeyUrl;
  if (originalRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = originalRedisUrl;
});

test("VALKEY_URL takes precedence and REDIS_URL remains a rollback fallback", () => {
  assert.equal(resolveValkeyUrl({
    VALKEY_URL: "rediss://valkey-host:6379",
    REDIS_URL: "rediss://redis-host:6379",
  }), "rediss://valkey-host:6379");
  assert.equal(resolveValkeyUrl({ VALKEY_URL: "  ", REDIS_URL: "redis://legacy:6379" }), "redis://legacy:6379");
  assert.equal(resolveValkeyUrl({ VALKEY_URL: "", REDIS_URL: "" }), null);
});

test("missing Valkey uses existing local fallbacks without throwing", async () => {
  const valkeyUrl = process.env.VALKEY_URL;
  const redisUrl = process.env.REDIS_URL;
  delete process.env.VALKEY_URL;
  delete process.env.REDIS_URL;
  try {
    assert.equal(getValkeyClient(), null);
    assert.equal(await connectValkey(), false);
    assert.equal(await getCachedString(`${prefix}missing`), null);
    await setCachedString(`${prefix}missing`, "value", 10);
    await setCachedJson(`${prefix}missing-json`, { ok: true }, 10);
    await setCachedBuffer(`${prefix}missing-buffer`, Buffer.from("pdf"), 10);
    await deleteCacheKey(`${prefix}missing`);
    assert.equal(await claimOnceKey(`${prefix}claim`, 10), true);
    assert.equal(await acquireValkeyLock(`${prefix}lock`, 100), "bypass");
    await releaseValkeyLock(`${prefix}lock`, "bypass");

    const store = new ValkeyRateLimitStore();
    const firstIncrement = await rateLimitIncrement(store, `${prefix}local-rate`, 1_000);
    const secondIncrement = await rateLimitIncrement(store, `${prefix}local-rate`, 1_000);
    assert.equal(firstIncrement.current, 1);
    assert.equal(secondIncrement.current, 2);
    assert.ok(firstIncrement.ttl <= 1_000 && firstIncrement.ttl > 0);
    assert.ok(secondIncrement.ttl <= firstIncrement.ttl && secondIncrement.ttl > 0);
  } finally {
    if (valkeyUrl === undefined) delete process.env.VALKEY_URL;
    else process.env.VALKEY_URL = valkeyUrl;
    if (redisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = redisUrl;
  }
});

test("Valkey answers PING and supports SET, GET, DEL, JSON, and binary values", integrationOptions, async () => {
  assert.equal(await integrationClient!.ping(), "PONG");
  const stringKey = `${prefix}string`;
  await setCachedString(stringKey, "valkey-ok", 30);
  assert.equal(await getCachedString(stringKey), "valkey-ok");
  await deleteCacheKey(stringKey);
  assert.equal(await getCachedString(stringKey), null);

  const jsonKey = `${prefix}json`;
  await setCachedJson(jsonKey, { store: "valkey", ok: true }, 30);
  assert.deepEqual(await getCachedJson(jsonKey), { store: "valkey", ok: true });

  const binaryKey = `${prefix}binary`;
  const binary = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]);
  await setCachedBuffer(binaryKey, binary, 30);
  assert.deepEqual(await getCachedBuffer(binaryKey), binary);
});

test("Valkey TTL expires cache entries", integrationOptions, async () => {
  const key = `${prefix}ttl`;
  await setCachedString(key, "short-lived", 1);
  assert.equal(await getCachedString(key), "short-lived");
  await new Promise((resolve) => setTimeout(resolve, 1_150));
  assert.equal(await getCachedString(key), null);
});

test("PDF raw and watermarked cache writes and prefix invalidation use Valkey", integrationOptions, async () => {
  const noteId = `64c00000000000000000${crypto.randomBytes(2).toString("hex")}`;
  const version = "valkey-integration-v1";
  const pdf = Buffer.from("%PDF-1.7\nValkey cache integration\n%%EOF");
  const {
    invalidateNoteRawPdfCache,
    warmRawPdfCache,
  } = await import("../src/features/buyer/services/pdf-storage.service.js");
  await warmRawPdfCache("note", noteId, version, pdf);
  const rawKeyHash = crypto.createHash("sha256").update(`note\0${noteId}\0${version}`).digest("hex");
  const rawKey = `pdf:raw:note:${noteId}:${rawKeyHash}`;
  assert.deepEqual(await getCachedBuffer(rawKey), pdf);

  const { getOrCreateCachedWatermark } = await import("../src/features/buyer/services/watermark.service.js");
  const watermarkCacheKey = `${noteId}:integration-watermark`;
  const watermarkKey = `pdf:wm:${watermarkCacheKey}`;
  const watermarked = Buffer.from("%PDF-1.7\nBuyer-specific cache bytes\n%%EOF");
  assert.deepEqual(await getOrCreateCachedWatermark(watermarkCacheKey, async () => watermarked), watermarked);
  for (let attempt = 0; attempt < 20 && !(await getCachedBuffer(watermarkKey)); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.deepEqual(await getCachedBuffer(watermarkKey), watermarked);

  await invalidateNoteRawPdfCache(noteId);
  await deleteCachePrefix(`pdf:wm:${noteId}:`);
  assert.equal(await getCachedBuffer(rawKey), null);
  assert.equal(await getCachedBuffer(watermarkKey), null);
});

test("auth and entitlement cache helpers preserve their keys and invalidation", integrationOptions, async () => {
  const userId = crypto.randomUUID();
  const { cacheUserAuthSnapshot, invalidateUserAuthCache, userAuthCacheKey } = await import("../src/middleware/auth.middleware.js");
  await cacheUserAuthSnapshot({
    _id: userId,
    username: "valkey-test",
    email: "valkey-test@example.com",
    role: "buyer",
    emailVerified: true,
    tokenVersion: 2,
  });
  assert.equal((await getCachedJson(userAuthCacheKey(userId)))?.tokenVersion, 2);
  await invalidateUserAuthCache(userId);
  assert.equal(await getCachedJson(userAuthCacheKey(userId)), null);

  const buyerId = crypto.randomUUID();
  const noteId = crypto.randomUUID();
  const {
    cacheBuyerNoteEntitlement,
    entitlementCacheKey,
    invalidateBuyerNoteEntitlement,
  } = await import("../src/features/buyer/notes-download.controller.js");
  await cacheBuyerNoteEntitlement(buyerId, noteId);
  assert.equal(await getCachedString(entitlementCacheKey(buyerId, noteId)), "1");
  await invalidateBuyerNoteEntitlement(buyerId, noteId);
  assert.equal(await getCachedString(entitlementCacheKey(buyerId, noteId)), null);
});

test("Lua rate limiting is atomic across store instances under concurrent requests", integrationOptions, async () => {
  const key = `${prefix}concurrent-limit`;
  const stores = [new ValkeyRateLimitStore(), new ValkeyRateLimitStore()];
  const counts = await Promise.all(Array.from({ length: 40 }, (_, index) => (
    rateLimitIncrement(stores[index % stores.length], key, 5_000)
  )));
  assert.deepEqual(counts.map(({ current }) => current).sort((a, b) => a - b), Array.from({ length: 40 }, (_, index) => index + 1));
  assert.ok(counts.every(({ ttl }) => ttl > 0 && ttl <= 5_000));
});

test("one-time claims and token-checked distributed locks remain atomic", integrationOptions, async () => {
  const claimKey = `${prefix}once`;
  assert.equal(await claimOnceKey(claimKey, 5), true);
  assert.equal(await claimOnceKey(claimKey, 5), false);

  const lockKey = `${prefix}lock`;
  const token = await acquireValkeyLock(lockKey, 5_000);
  assert.ok(token && token !== "bypass");
  assert.equal(await acquireValkeyLock(lockKey, 5_000), null);
  await releaseValkeyLock(lockKey, "wrong-token");
  assert.equal(await acquireValkeyLock(lockKey, 5_000), null);
  await releaseValkeyLock(lockKey, token);
  const nextToken = await acquireValkeyLock(lockKey, 5_000);
  assert.ok(nextToken && nextToken !== "bypass");
  await releaseValkeyLock(lockKey, nextToken);
});

test("Fastify starts and serves its health endpoint with Valkey connected", integrationOptions, async () => {
  process.env.JWT_SECRET = "valkey-test-secret-with-enough-length-for-hmac";
  process.env.CLIENT_ORIGIN = "http://localhost:5173";
  process.env.TRUST_PROXY_HOPS = "0";
  const { default: app } = await import("../src/app.js");
  const baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
  try {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  } finally {
    await app.close();
  }
});
