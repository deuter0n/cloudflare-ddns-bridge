import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeCloudflare, makeEnv, PASSWORD_HASH, update } from "./helpers";

const V4 = "8.8.8.8";
const V6 = "2606:4700:4700::1111";
const HOST = "home.example.com";

let api: FakeCloudflare;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  api = new FakeCloudflare();
});
afterEach(() => vi.restoreAllMocks());

const run = async (myip: string, hostname = HOST) =>
  (await update(`hostname=${hostname}&myip=${myip}`)).text();

describe("records", () => {
  it("changes an existing record, sending only the address", async () => {
    const record = api.add(HOST, "A", "1.1.1.1", { proxied: true, ttl: 1, comment: "keep me" });
    expect(await run(V4)).toBe(`good ${V4}`);
    expect(api.writes).toEqual([
      { method: "PATCH", path: `/zones/zone1/dns_records/${HOST}-A-1.1.1.1`, body: { content: V4 } },
    ]);
    expect(record).toMatchObject({ content: V4, proxied: true, ttl: 1, comment: "keep me" });
  });

  it("does not write an unchanged address", async () => {
    api.add(HOST, "A", V4);
    expect(await run(V4)).toBe(`nochg ${V4}`);
    expect(api.writes).toEqual([]);
  });

  it("treats equivalent IPv6 text as unchanged", async () => {
    api.add(HOST, "AAAA", V6);
    expect(await run("2606:4700:4700:0:0:0:0:1111")).toBe(`nochg ${V6}`);
    expect(api.writes).toEqual([]);
  });

  it("never creates a record", async () => {
    api.add(HOST, "TXT", "hello");
    expect(await run(V4)).toBe("nohost");
    api.add(HOST, "A", "1.1.1.1");
    expect(await run(V6)).toBe("nohost");
    expect(api.writes).toEqual([]);
  });

  it("refuses ambiguous records without changing any", async () => {
    api.add(HOST, "A", "1.1.1.1");
    api.add(HOST, "A", "1.0.0.1");
    api.add(HOST, "AAAA", "2a00::1");
    expect(await run(`${V4},${V6}`)).toBe("numhost");
    expect(api.writes).toEqual([]);
  });

  it("ignores duplicates of a type that was not supplied", async () => {
    api.add(HOST, "A", "1.1.1.1");
    api.add(HOST, "AAAA", "2a00::1");
    api.add(HOST, "AAAA", "2a00::2");
    expect(await run(V4)).toBe(`good ${V4}`);
  });
});

describe("dual-stack", () => {
  it("updates both records", async () => {
    api.add(HOST, "A", "1.1.1.1");
    api.add(HOST, "AAAA", "2a00::1");
    expect(await run(`${V4},${V6}`)).toBe(`good ${V4},${V6}`);
    expect(api.writes).toHaveLength(2);
  });

  it("writes only the record that differs", async () => {
    api.add(HOST, "A", V4);
    api.add(HOST, "AAAA", "2a00::1");
    expect(await run(`${V4},${V6}`)).toBe(`good ${V4},${V6}`);
    expect(api.writes.map(({ body }) => body)).toEqual([{ content: V6 }]);
  });

  it("skips a type that has no record", async () => {
    api.add(HOST, "A", "1.1.1.1");
    expect(await run(`${V4},${V6}`)).toBe(`good ${V4}`);
    expect(api.writes).toHaveLength(1);
  });
});

describe("zones", () => {
  it("prefers the most specific zone", async () => {
    api.zones = [
      { id: "zone1", name: "example.com" },
      { id: "zone2", name: "home.example.com" },
    ];
    api.add(HOST, "A", "1.1.1.1", {}, "zone2");
    expect(await run(V4)).toBe(`good ${V4}`);
    expect(api.writes[0]!.path).toContain("/zones/zone2/");
  });

  it("reads every page of zones", async () => {
    api.pageSize = 1;
    api.zones.unshift({ id: "a", name: "a.test" }, { id: "b", name: "b.test" });
    api.add(HOST, "A", "1.1.1.1");
    expect(await run(V4)).toBe(`good ${V4}`);
    expect(api.calls.filter(({ path }) => path === "/zones")).toHaveLength(3);
  });

  it("reports nohost when no accessible zone contains the hostname", async () => {
    api.zones = [{ id: "x", name: "ample.com" }];
    expect(await run(V4)).toBe("nohost");
    expect(api.calls).toHaveLength(1);
  });

  it("stays within 31 API calls for 10 dual-stack hostnames", async () => {
    const hostnames = Array.from({ length: 10 }, (_, index) => `h${index}.example.com`);
    for (const hostname of hostnames) {
      api.add(hostname, "A", "1.1.1.1");
      api.add(hostname, "AAAA", "2a00::1");
    }
    const env = await makeEnv({ DEVICES: { "home-router": { passwordHash: PASSWORD_HASH, hostnames } } });
    const body = await (await update(`hostname=${hostnames}&myip=${V4},${V6}`, { env })).text();
    expect(body.split("\n")).toEqual(Array(10).fill(`good ${V4},${V6}`));
    expect(api.calls).toHaveLength(31);
  });
});

describe("Cloudflare failures", () => {
  it("continues with the other hostnames", async () => {
    api.add(HOST, "A", "1.1.1.1");
    api.add("vpn.example.com", "A", "1.1.1.1");
    api.fail = (method, path) => method === "PATCH" && path.includes(HOST);
    expect(await run(V4, `${HOST},vpn.example.com`)).toBe(`dnserr\ngood ${V4}`);
  });

  it("reports a partial dual-stack failure", async () => {
    const a = api.add(HOST, "A", "1.1.1.1");
    api.add(HOST, "AAAA", "2a00::1");
    api.fail = (method, path) => method === "PATCH" && path.includes("AAAA");
    expect(await run(`${V4},${V6}`)).toBe("dnserr");
    expect(a.content).toBe(V4);
  });

  it.each(["/zones", "/zones/zone1/dns_records"])("reports an API error from %s", async (failing) => {
    api.fail = (_, path) => path === failing;
    expect(await run(V4)).toBe("dnserr");
  });

  it("reports a network failure or a reply that is not JSON", async () => {
    const fetchMock = vi.mocked(globalThis.fetch);
    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    expect(await run(V4)).toBe("dnserr");
    fetchMock.mockResolvedValueOnce(new Response("<html>"));
    expect(await run(V4)).toBe("dnserr");
  });
});
