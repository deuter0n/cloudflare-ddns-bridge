import { selectAddresses, type Addresses } from "./address";
import { authenticate } from "./auth";
import { CloudflareClient, CloudflareError } from "./cloudflare";
import { loadConfig, type Device, type Env } from "./config";
import { normalizeHostname } from "./hostname";
import { withinRateLimit } from "./ratelimit";
import { updateHostname, type UpdateResult } from "./update";

// Each hostname needs up to 3 API calls, and the free plan allows 50 per request.
const MAX_HOSTNAMES = 10;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol !== "https:") return respond("HTTPS required", 403);
    if (url.pathname !== "/nic/update") return respond("Not found", 404);
    if (request.method !== "GET") return respond("badagent", 405, { Allow: "GET" });

    // Limit before checking the login, so that password guesses are slowed too.
    const source = request.headers.get("CF-Connecting-IP") ?? "unknown";
    if (!(await withinRateLimit(env, source))) {
      console.warn(`rate limited from ${source}`);
      // 911 means "try again later". Some routers stop for good on "abuse".
      return respond("911", 429, { "Retry-After": "60" });
    }

    const config = loadConfig(env);
    if (!config) {
      console.error("configuration error: check CLOUDFLARE_API_TOKEN and DEVICES");
      return respond("911", 500);
    }

    const device = await authenticate(request, url, config);
    if (!device) {
      console.warn(`login failed from ${source}`);
      return respond("badauth", 401, { "WWW-Authenticate": 'Basic realm="DDNS", charset="UTF-8"' });
    }

    const hostnames = (url.searchParams.get("hostname") ?? "").split(",");
    if (hostnames.length > MAX_HOSTNAMES) {
      console.warn(`${device.name} numhost (too many hostnames) from ${source}`);
      return respond("numhost");
    }

    const addresses = selectAddresses(url.searchParams.get("myip"), source);
    if (!addresses) {
      console.error(`${device.name} 911 (no public address) from ${source}`);
      return respond("911", 500);
    }

    const client = new CloudflareClient(config.apiToken);
    const lines: string[] = [];
    for (const input of hostnames) {
      const hostname = normalizeHostname(input);
      const result: UpdateResult = hostname
        ? await updateIfAllowed(client, device, hostname, addresses)
        : { reply: "notfqdn" };
      // Do not log an invalid hostname: a badly built URL could put anything there.
      const name = hostname ?? "(invalid hostname)";
      const reason = result.reason ? ` (${result.reason})` : "";
      console.log(`${device.name} ${name} ${result.reply}${reason} from ${source}`);
      lines.push(result.reply);
    }
    return respond(lines.join("\n"));
  },
};

async function updateIfAllowed(
  client: CloudflareClient,
  device: Device,
  hostname: string,
  addresses: Addresses,
): Promise<UpdateResult> {
  if (!device.hostnames.has(hostname)) return { reply: "nohost", reason: "not allowed for this device" };
  try {
    return await updateHostname(client, hostname, addresses);
  } catch (error) {
    return { reply: "dnserr", reason: error instanceof CloudflareError ? error.message : "unexpected error" };
  }
}

function respond(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
