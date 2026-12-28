import { normalizeAddress, type Addresses } from "./address";
import type { CloudflareClient } from "./cloudflare";

export interface UpdateResult {
  /** The DynDNS reply line. */
  reply: string;
  /** Why the update was refused. For the log only. */
  reason?: string;
}

/**
 * Applies the addresses to a hostname's existing records.
 * Throws if a Cloudflare API call fails.
 */
export async function updateHostname(
  client: CloudflareClient,
  hostname: string,
  addresses: Addresses,
): Promise<UpdateResult> {
  const zone = await client.findZone(hostname);
  if (!zone) return { reply: "nohost", reason: "no zone visible to the API token" };

  const records = (await client.listAddressRecords(zone.id, hostname)).filter(({ type }) => addresses[type]);
  if (records.length === 0) return { reply: "nohost", reason: "no matching DNS record" };
  // Check before writing, so that an ambiguous hostname is left untouched.
  if (new Set(records.map(({ type }) => type)).size < records.length) {
    return { reply: "numhost", reason: "several records of one type" };
  }

  const outdated = records.filter(({ type, content }) => normalizeAddress(content) !== addresses[type]);
  const writes = await Promise.allSettled(
    outdated.map(({ id, type }) => client.updateRecordAddress(zone.id, id, addresses[type]!)),
  );
  const failure = writes.find((write) => write.status === "rejected");
  if (failure) throw failure.reason;

  const applied = (["A", "AAAA"] as const)
    .filter((type) => records.some((record) => record.type === type))
    .map((type) => addresses[type]);
  return { reply: `${outdated.length > 0 ? "good" : "nochg"} ${applied.join(",")}` };
}
