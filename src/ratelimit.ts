import type { Env } from "./config";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 1000;

/** Must match "limit" in wrangler.jsonc. */
const CAPACITY = 60_000;

/** Reads RATE_LIMIT as requests per minute, where 0 means no limit. */
function parseRateLimit(value: unknown): number {
  if (value === undefined || value === "") return DEFAULT_LIMIT;
  const text = String(value).trim();
  if (/^\d{1,4}$/.test(text) && Number(text) <= MAX_LIMIT) return Number(text);

  console.warn(`RATE_LIMIT is invalid, using ${DEFAULT_LIMIT} per minute`);
  return DEFAULT_LIMIT;
}

/**
 * Counts a request from the address and returns whether it may continue.
 *
 * The capacity of the Cloudflare rate limiter is fixed when deploying. To let
 * RATE_LIMIT change without a deployment, each request uses up a share of it:
 * at 10 per minute, one request takes a tenth of the capacity.
 */
export async function withinRateLimit(env: Env, address: string): Promise<boolean> {
  const limit = parseRateLimit(env.RATE_LIMIT);
  if (limit === 0 || !env.RATE_LIMITER) return true;
  const { success } = await env.RATE_LIMITER.limit({ key: address, delta: Math.ceil(CAPACITY / limit) });
  return success;
}
