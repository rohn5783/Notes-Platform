import type { FastifyRequest } from "fastify";
import { getSafeValkeyErrorMessage, getValkeyClient } from "../config/valkey.js";

const incrementScript = `
  local total = redis.call('INCR', KEYS[1])
  local ttl = redis.call('PTTL', KEYS[1])
  if total == 1 or ttl < 0 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    ttl = ARGV[1]
  end
  return { total, ttl }
`;

type IncrementCallback = (error: Error | null, result?: { current: number; ttl: number }) => void;

export class ValkeyRateLimitStore {
  private readonly fallback = new Map<string, { current: number; expiresAt: number }>();
  private static readonly maxFallbackEntries = 10_000;
  private opsSinceSweep = 0;

  incr(key: string, callback: IncrementCallback, timeWindow: number): void {
    const client = getValkeyClient();
    if (!client?.isReady) {
      callback(null, this.incrementLocally(key, timeWindow));
      return;
    }

    void client.eval(incrementScript, {
      keys: [`rate-limit:${key}`],
      arguments: [String(timeWindow)],
    }).then((result) => {
      const [current, ttl] = result as [number | string, number | string];
      callback(null, { current: Number(current), ttl: Math.max(0, Number(ttl)) });
    }).catch((error: unknown) => {
      console.error("Valkey rate-limit increment failed; using local limit:", getSafeValkeyErrorMessage(error));
      callback(null, this.incrementLocally(key, timeWindow));
    });
  }

  child(): ValkeyRateLimitStore {
    return new ValkeyRateLimitStore();
  }

  private incrementLocally(key: string, timeWindow: number) {
    const now = Date.now();
    this.opsSinceSweep += 1;
    if (this.opsSinceSweep >= 250 || this.fallback.size >= ValkeyRateLimitStore.maxFallbackEntries) {
      this.opsSinceSweep = 0;
      for (const [entryKey, entry] of this.fallback) {
        if (entry.expiresAt <= now) {
          this.fallback.delete(entryKey);
        }
      }
      while (this.fallback.size >= ValkeyRateLimitStore.maxFallbackEntries) {
        const oldestKey = this.fallback.keys().next().value;
        if (!oldestKey) break;
        this.fallback.delete(oldestKey);
      }
    }

    let entry = this.fallback.get(key);
    if (!entry || entry.expiresAt <= now) {
      entry = { current: 0, expiresAt: now + timeWindow };
    }
    entry.current += 1;
    // Refresh insertion order for bounded LRU eviction under fallback load.
    this.fallback.delete(key);
    this.fallback.set(key, entry);
    return { current: entry.current, ttl: Math.max(0, entry.expiresAt - now) };
  }
}

type LimitOptions = {
  windowMs: number;
  limit: number;
  message?: string;
  keyGenerator?: (request: FastifyRequest) => string;
  skip?: (request: FastifyRequest) => boolean;
};

export function createApiRateLimit(namespace: string, options: LimitOptions) {
  return {
    rateLimit: {
      max: options.limit,
      timeWindow: options.windowMs,
      keyGenerator: options.keyGenerator ?? ((request: FastifyRequest) => `${namespace}:${request.ip}`),
      allowList: options.skip,
      errorResponseBuilder: () => ({
        success: false,
        message: options.message ?? "Too many requests. Try again later.",
      }),
    },
  };
}
