const API = "https://api.cloudflare.com/client/v4";
const TIMEOUT_MS = 10_000;

export interface Zone {
  id: string;
  name: string;
}

export interface AddressRecord {
  id: string;
  type: "A" | "AAAA";
  name: string;
  content: string;
}

interface ApiResponse<T> {
  success: boolean;
  result: T;
  result_info?: { total_pages?: number };
}

/** The message is safe to log: it never contains the token or a URL. */
export class CloudflareError extends Error {}

export class CloudflareClient {
  #token: string;
  #zones?: Promise<Zone[]>;

  constructor(token: string) {
    this.#token = token;
  }

  /** Finds the most specific accessible zone that contains the hostname. */
  async findZone(hostname: string): Promise<Zone | null> {
    this.#zones ??= this.#listZones();
    const matches = (await this.#zones).filter(({ name }) => hostname === name || hostname.endsWith(`.${name}`));
    return matches.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
  }

  async listAddressRecords(zoneId: string, hostname: string): Promise<AddressRecord[]> {
    const query = new URLSearchParams({ "name.exact": hostname, per_page: "100" });
    const { result } = await this.#call<AddressRecord[]>("GET", `/zones/${zoneId}/dns_records?${query}`);
    return result.filter(
      ({ type, name }) => (type === "A" || type === "AAAA") && name.toLowerCase() === hostname,
    );
  }

  /** Sends only the address, so that Cloudflare keeps every other setting. */
  async updateRecordAddress(zoneId: string, recordId: string, content: string): Promise<void> {
    await this.#call("PATCH", `/zones/${zoneId}/dns_records/${recordId}`, { content });
  }

  async #listZones(): Promise<Zone[]> {
    const zones: Zone[] = [];
    let totalPages = 1;
    for (let page = 1; page <= totalPages; page++) {
      const response = await this.#call<Zone[]>("GET", `/zones?per_page=50&page=${page}`);
      zones.push(...response.result);
      totalPages = response.result_info?.total_pages ?? 1;
    }
    return zones;
  }

  async #call<T>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
    let response: Response;
    try {
      response = await fetch(API + path, {
        method,
        headers: { Authorization: `Bearer ${this.#token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new CloudflareError("Cloudflare API unreachable");
    }

    const data = await response.json<ApiResponse<T>>().catch(() => null);
    if (!response.ok || !data?.success) {
      throw new CloudflareError(`Cloudflare API status ${response.status}`);
    }
    return data;
  }
}
