import { normalizeHostname } from "./hostname";

export interface Env {
  CLOUDFLARE_API_TOKEN?: string;
  /** A JSON value (plain variable) or JSON text (secret or text variable). */
  DEVICES?: unknown;
  /** Requests per minute for each IP address. 0 means no limit. */
  RATE_LIMIT?: unknown;
  /** Configured in wrangler.jsonc. Without it, requests are not limited. */
  RATE_LIMITER?: RateLimit;
}

export interface Device {
  name: string;
  passwordHash: Uint8Array;
  hostnames: ReadonlySet<string>;
}

export interface Config {
  apiToken: string;
  devices: ReadonlyMap<string, Device>;
}

/** Returns null if anything is missing or invalid, so that callers fail closed. */
export function loadConfig(env: Env): Config | null {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  if (typeof apiToken !== "string" || apiToken.trim() === "") return null;

  const devices = parseDevices(env.DEVICES);
  if (!devices) return null;

  return { apiToken: apiToken.trim(), devices };
}

function parseDevices(input: unknown): Map<string, Device> | null {
  let value = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isObject(value)) return null;

  const devices = new Map<string, Device>();
  for (const [name, entry] of Object.entries(value)) {
    const device = parseDevice(name, entry);
    if (!device) return null;
    devices.set(name, device);
  }
  return devices.size > 0 ? devices : null;
}

function parseDevice(name: string, entry: unknown): Device | null {
  // Basic auth cannot carry a colon in the username.
  if (name === "" || name.includes(":") || !isObject(entry)) return null;

  const { passwordHash, hostnames = [] } = entry;
  if (typeof passwordHash !== "string" || !Array.isArray(hostnames)) return null;

  const hex = /^sha256:([0-9a-f]{64})$/i.exec(passwordHash)?.[1];
  if (!hex) return null;

  const allowed = new Set<string>();
  for (const item of hostnames) {
    const hostname = typeof item === "string" ? normalizeHostname(item) : null;
    if (!hostname) return null;
    allowed.add(hostname);
  }

  const bytes = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  return { name, passwordHash: bytes, hostnames: allowed };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
