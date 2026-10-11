import { MemoryStore, rateLimit } from "express-rate-limit";
import { getRedisClient } from "../config/redis.js";

const incrementScript = `
  local total = redis.call('INCR', KEYS[1])
  local ttl = redis.call('PTTL', KEYS[1])
  if total == 1 or ttl < 0 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    ttl = ARGV[1]
  end
  return { total, ttl }
`;

const decrementScript = `
  local total = redis.call('DECR', KEYS[1])
  if total <= 0 then
    redis.call('DEL', KEYS[1])
  end
  return total
`;

class RedisRateLimitStore {
  constructor(namespace) {
    this.namespace = namespace;
    this.fallback = new MemoryStore();
    this.windowMs = 60_000;
  }

  init(options) {
    this.windowMs = options.windowMs;
    this.fallback.init(options);
  }

  redisKey(key) {
    return `rate-limit:${this.namespace}:${key}`;
  }

  async increment(key) {
    const client = getRedisClient();
    if (!client?.isReady) return this.fallback.increment(key);

    try {
      const [totalHits, ttl] = await client.eval(incrementScript, {
        keys: [this.redisKey(key)],
        arguments: [String(this.windowMs)],
      });
      return {
        totalHits: Number(totalHits),
        resetTime: new Date(Date.now() + Math.max(0, Number(ttl))),
      };
    } catch (error) {
      console.error("Redis rate-limit increment failed; using local limit:", error.message);
      return this.fallback.increment(key);
    }
  }

  async decrement(key) {
    const client = getRedisClient();
    if (!client?.isReady) return this.fallback.decrement(key);

    try {
      await client.eval(decrementScript, { keys: [this.redisKey(key)] });
    } catch (error) {
      console.error("Redis rate-limit decrement failed:", error.message);
      await this.fallback.decrement(key);
    }
  }

  async resetKey(key) {
    const client = getRedisClient();
    if (!client?.isReady) return this.fallback.resetKey(key);

    try {
      await client.del(this.redisKey(key));
    } catch (error) {
      console.error("Redis rate-limit reset failed:", error.message);
      await this.fallback.resetKey(key);
    }
  }

  async getKey(key) {
    const client = getRedisClient();
    if (!client?.isReady) return this.fallback.getKey(key);

    try {
      const redisKey = this.redisKey(key);
      const [totalHits, ttl] = await Promise.all([
        client.get(redisKey),
        client.pTTL(redisKey),
      ]);
      if (totalHits === null) return undefined;
      return {
        totalHits: Number(totalHits),
        resetTime: new Date(Date.now() + Math.max(0, ttl)),
      };
    } catch (error) {
      console.error("Redis rate-limit lookup failed:", error.message);
      return this.fallback.getKey(key);
    }
  }

  shutdown() {
    return this.fallback.shutdown();
  }
}

export function createApiRateLimit(namespace, options) {
  return rateLimit({
    ...options,
    store: new RedisRateLimitStore(namespace),
  });
}
