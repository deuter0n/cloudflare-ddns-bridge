export interface Addresses {
  A?: string;
  AAAA?: string;
}

type Range = [prefix: string, bits: number];

// Ranges that are not publicly routable.
const IPV4_RESERVED: Range[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4],
];

// Only 2000::/3 is public. These are the reserved ranges inside it.
const IPV6_PUBLIC: Range = ["2000::", 3];
const IPV6_RESERVED: Range[] = [
  ["2001::", 23],
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["3fff::", 20], // documentation
];

/** Picks the first public address of each kind from myip, else the connecting address. */
export function selectAddresses(myip: string | null, connectingIp: string | null): Addresses | null {
  return pickPublic((myip ?? "").split(",")) ?? pickPublic([connectingIp ?? ""]);
}

function pickPublic(candidates: string[]): Addresses | null {
  const picked: Addresses = {};
  for (const candidate of candidates) {
    const address = normalizeAddress(candidate);
    if (!address || !isPublic(address)) continue;
    picked[address.includes(":") ? "AAAA" : "A"] ??= address;
  }
  return picked.A || picked.AAAA ? picked : null;
}

/** Returns the canonical text form, so that equivalent addresses compare equal. */
export function normalizeAddress(input: string): string | null {
  const text = input.trim();
  if (text.includes(":")) return normalizeIPv6(text);

  const isIPv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(text);
  const valid = isIPv4 && text.split(".").every((part) => String(Number(part)) === part && Number(part) <= 255);
  return valid ? text : null;
}

function normalizeIPv6(text: string): string | null {
  if (!/^[0-9a-f:.]+$/i.test(text)) return null;
  try {
    // The URL parser validates IPv6 and writes it in its shortest form.
    return new URL(`http://[${text}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

/** Expects an address returned by normalizeAddress. */
export function isPublic(address: string): boolean {
  if (address.includes(":")) {
    return inRange(address, IPV6_PUBLIC) && !IPV6_RESERVED.some((range) => inRange(address, range));
  }
  return !IPV4_RESERVED.some((range) => inRange(address, range));
}

function inRange(address: string, [prefix, bits]: Range): boolean {
  return toBits(address).startsWith(toBits(prefix).slice(0, bits));
}

function toBits(address: string): string {
  if (!address.includes(":")) {
    return address.split(".").map((part) => Number(part).toString(2).padStart(8, "0")).join("");
  }
  const [head = "", tail] = address.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = Array<string>(8 - start.length - end.length).fill("0");
  return [...start, ...zeros, ...end].map((group) => parseInt(group, 16).toString(2).padStart(16, "0")).join("");
}
