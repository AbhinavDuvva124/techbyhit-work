/**
 * In-memory sliding-window rate limiter for auth, security, and sensitive API routes.
 * Note: Per-instance memory protects single-node and burst traffic; pair with WAF/edge
 * rate limiting in production for distributed enforcement across serverless instances.
 */
type Bucket = { hits: number[]; blockedUntil: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

function prune(now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, b] of buckets) {
    if (b.blockedUntil < now && (b.hits.length === 0 || now - b.hits[b.hits.length - 1] > 15 * 60_000)) {
      buckets.delete(k);
    }
  }
}

export type RateLimitOptions = {
  key: string;
  limit: number;
  windowMs: number;
  blockMs?: number;
  now?: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export function checkRateLimit(opts: RateLimitOptions): RateLimitResult {
  const now = opts.now ?? Date.now();
  prune(now);
  const b = buckets.get(opts.key) ?? { hits: [], blockedUntil: 0 };

  if (b.blockedUntil > now) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((b.blockedUntil - now) / 1000)),
    };
  }

  const cutoff = now - opts.windowMs;
  while (b.hits.length > 0 && b.hits[0] <= cutoff) {
    b.hits.shift();
  }

  if (b.hits.length >= opts.limit) {
    if (opts.blockMs && opts.blockMs > 0) {
      b.blockedUntil = now + opts.blockMs;
    }
    buckets.set(opts.key, b);
    const oldest = b.hits[0] ?? now;
    const retryMs = b.blockedUntil > now ? b.blockedUntil - now : Math.max(1000, oldest + opts.windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
    };
  }

  b.hits.push(now);
  buckets.set(opts.key, b);
  return {
    allowed: true,
    remaining: Math.max(0, opts.limit - b.hits.length),
    retryAfterSeconds: 0,
  };
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && /^[0-9a-fA-F.:]{2,64}$/.test(first)) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp && /^[0-9a-fA-F.:]{2,64}$/.test(realIp)) return realIp;
  return "unknown";
}

export function resetRateLimitsForTest() {
  buckets.clear();
}
