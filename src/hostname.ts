const LABEL = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/;

/** Returns the lowercase name without a trailing dot, or null if it is not fully qualified. */
export function normalizeHostname(input: string): string | null {
  const hostname = input.trim().toLowerCase().replace(/\.$/, "");
  const labels = hostname.split(".");
  if (hostname.length > 253 || labels.length < 2) return null;
  if (!labels.every((label) => LABEL.test(label))) return null;
  // An all-numeric last label means this is an IP address, not a hostname.
  if (/^\d+$/.test(labels[labels.length - 1]!)) return null;
  return hostname;
}
