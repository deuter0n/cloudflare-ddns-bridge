import type { Config, Device } from "./config";

interface Credentials {
  username: string;
  password: string;
}

const UNKNOWN_DEVICE_HASH = new Uint8Array(32);

/** Returns the device the request logs in as, or null if the login fails. */
export async function authenticate(request: Request, url: URL, config: Config): Promise<Device | null> {
  const credentials = readCredentials(request, url);
  if (!credentials) return null;

  const device = config.devices.get(credentials.username);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(credentials.password));
  // Compare even for unknown devices, so that timing does not reveal which names exist.
  const matches = crypto.subtle.timingSafeEqual(hash, device?.passwordHash ?? UNKNOWN_DEVICE_HASH);
  return device && matches ? device : null;
}

/** Basic authentication takes priority. The query string is read only without it. */
function readCredentials(request: Request, url: URL): Credentials | null {
  const header = request.headers.get("Authorization");
  if (header !== null) return parseBasic(header);

  const username = url.searchParams.get("username");
  const password = url.searchParams.get("password");
  return username !== null && password !== null ? { username, password } : null;
}

function parseBasic(header: string): Credentials | null {
  const encoded = /^Basic +(\S+)$/i.exec(header.trim())?.[1];
  if (!encoded) return null;
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const colon = text.indexOf(":");
    return colon < 0 ? null : { username: text.slice(0, colon), password: text.slice(colon + 1) };
  } catch {
    return null;
  }
}
