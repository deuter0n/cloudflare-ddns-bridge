import { env as workerEnv } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { basic, FakeCloudflare, makeEnv, PASSWORD, PASSWORD_HASH, send, TOKEN, update } from "./helpers";

const QUERY = "hostname=home.example.com&myip=8.8.8.8";

let api: FakeCloudflare;
let logs: string[];
beforeEach(() => {
  logs = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(" ")));
  }
  api = new FakeCloudflare();
  api.add("home.example.com", "A", "1.1.1.1");
});
afterEach(() => vi.restoreAllMocks());

describe("requests", () => {
  it("answers in plain text that is not cached", async () => {
    const response = await update(QUERY);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^text\/plain/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("good 8.8.8.8");
  });

  it("refuses plain HTTP without redirecting", async () => {
    const response = await update(QUERY, { origin: "http://ddns.test" });
    expect(response.status).toBe(403);
    expect(response.headers.has("Location")).toBe(false);
    expect(api.calls).toEqual([]);
  });

  it.each(["/", "/nic/update/", "/v3/update"])("does not serve %s", async (path) => {
    expect((await send(`${path}?${QUERY}`)).status).toBe(404);
    expect(api.calls).toEqual([]);
  });

  it.each(["POST", "PUT", "HEAD"])("refuses %s", async (method) => {
    const response = await update(QUERY, { method });
    expect(response.status).toBe(405);
    expect(await response.text()).toBe("badagent");
    expect(api.calls).toEqual([]);
  });

  it("ignores extra parameters", async () => {
    expect(await (await update(`${QUERY}&wildcard=NOCHG&foo=bar`)).text()).toBe("good 8.8.8.8");
  });

  it("falls back to the connecting address", async () => {
    const response = await update("hostname=home.example.com&myip=192.168.1.1", { from: "9.9.9.9" });
    expect(await response.text()).toBe("good 9.9.9.9");
  });

  it("answers 911 when no address is public", async () => {
    const response = await update("hostname=home.example.com", { from: "127.0.0.1" });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("911");
    expect(api.calls).toEqual([]);
  });

  it.each([
    ["no API token", { CLOUDFLARE_API_TOKEN: undefined }],
    ["no device list", { DEVICES: undefined }],
    ["invalid JSON", { DEVICES: "{" }],
    ["a wildcard", { DEVICES: { "home-router": { passwordHash: PASSWORD_HASH, hostnames: ["*.example.com"] } } }],
  ])("rejects every update when configured with %s", async (_, overrides) => {
    for (const auth of [undefined, null]) {
      const response = await update(QUERY, { env: await makeEnv(overrides), auth });
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("911");
    }
    expect(api.calls).toEqual([]);
  });

  it("gives the same result for a plain variable and a secret", async () => {
    const env = await makeEnv();
    const secret = { ...env, DEVICES: JSON.stringify(env.DEVICES) };
    expect(await (await update(QUERY, { env })).text()).toBe("good 8.8.8.8");
    expect(await (await update(QUERY, { env: secret })).text()).toBe("nochg 8.8.8.8");
  });
});

describe("rate limit", () => {
  // The real limiter with the shipped configuration. Each test uses its own
  // addresses, because counts are kept between tests.
  const { RATE_LIMITER } = workerEnv as { RATE_LIMITER: RateLimit };
  const attempts = async (times: number, from: string, RATE_LIMIT?: unknown, auth?: string) => {
    const env = await makeEnv({ RATE_LIMITER, RATE_LIMIT });
    const statuses: number[] = [];
    for (let i = 0; i < times; i++) statuses.push((await update(QUERY, { env, from, auth })).status);
    return statuses;
  };
  const refusedAfter = (allowed: number) => [...Array(allowed).fill(200), 429];

  it("allows 10 requests per address by default", async () => {
    expect(await attempts(11, "1.1.1.1")).toEqual(refusedAfter(10));
    expect(logs.at(-1)).toBe("rate limited from 1.1.1.1");
    expect(await attempts(1, "1.1.1.2")).toEqual([200]);
  });

  it("counts failed logins, without affecting the router elsewhere", async () => {
    const wrong = basic("home-router", "wrong");
    expect(await attempts(11, "1.2.3.4", undefined, wrong)).toEqual([...Array(10).fill(401), 429]);
    expect(await attempts(1, "1.2.3.4")).toEqual([429]);
    expect(await attempts(1, "1.2.3.5")).toEqual([200]);
  });

  it("tells the client to try again later", async () => {
    const env = await makeEnv({ RATE_LIMITER: { limit: async () => ({ success: false }) } });
    const response = await update(QUERY, { env });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.text()).toBe("911");
    expect(api.calls).toEqual([]);
  });

  it.each([["2.0.0.1", "3", 3], ["2.0.0.2", 25, 25], ["2.0.0.3", "7", 7], ["2.0.0.4", "1", 1]])(
    "follows RATE_LIMIT (%s: %j)",
    async (from, setting, allowed) => {
      expect(await attempts(allowed + 1, from, setting)).toEqual(refusedAfter(allowed));
    },
  );

  it.each(["0", 0])("does not limit when RATE_LIMIT is %j", async (setting) => {
    expect(await attempts(30, "1.3.0.1", setting)).toEqual(Array(30).fill(200));
  });

  it.each([["4.0.0.1", "ten"], ["4.0.0.2", "-1"], ["4.0.0.3", "1.5"], ["4.0.0.4", "1001"], ["4.0.0.5", null], ["4.0.0.6", {}]])(
    "uses the default and logs a warning when RATE_LIMIT is invalid (%s: %j)",
    async (from, setting) => {
      expect(await attempts(11, from, setting)).toEqual(refusedAfter(10));
      expect(logs[0]).toBe("RATE_LIMIT is invalid, using 10 per minute");
    },
  );

  it("does not count other paths, methods or plain HTTP", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const env = await makeEnv({ RATE_LIMITER: { limit } });
    await send("/.env", { env });
    await update(QUERY, { env, method: "POST" });
    await update(QUERY, { env, origin: "http://ddns.test" });
    expect(limit).not.toHaveBeenCalled();
  });
});

describe("hostnames", () => {
  it.each(["myip=8.8.8.8", "hostname=", "hostname=router", "hostname=1.2.3.4", "hostname=a..b", "hostname=-a.com"])(
    "answers notfqdn for %j",
    async (query) => {
      expect(await (await update(query)).text()).toBe("notfqdn");
    },
  );

  it("ignores letter case and a trailing dot", async () => {
    expect(await (await update("hostname=Home.Example.com.&myip=8.8.8.8")).text()).toBe("good 8.8.8.8");
  });

  it("answers one line per hostname, in order", async () => {
    const hostnames = "home.example.com,other.example.com,router,home.example.com";
    const response = await update(`hostname=${hostnames}&myip=8.8.8.8`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("good 8.8.8.8\nnohost\nnotfqdn\nnochg 8.8.8.8");
  });

  it("answers a single numhost for more than 10", async () => {
    const response = await update(`hostname=${Array(11).fill("home.example.com")}&myip=8.8.8.8`);
    expect(await response.text()).toBe("numhost");
    expect(api.calls).toEqual([]);
  });
});

describe("logs", () => {
  it("records each result", async () => {
    await update("hostname=home.example.com,other.example.com&myip=8.8.8.8");
    expect(logs).toEqual([
      "home-router home.example.com good 8.8.8.8 from 9.9.9.9",
      "home-router other.example.com nohost (not allowed for this device) from 9.9.9.9",
    ]);
  });

  it("records a failed login without the submitted name or password", async () => {
    await update(QUERY, { auth: basic("submitted-name", "submitted-password") });
    expect(logs).toEqual(["login failed from 9.9.9.9"]);
  });

  it("records invalid configuration without its values", async () => {
    await update(QUERY, { env: await makeEnv({ DEVICES: "private-value" }) });
    expect(logs).toEqual(["configuration error: check CLOUDFLARE_API_TOKEN and DEVICES"]);
  });

  it("records why a permitted hostname was refused", async () => {
    await update("hostname=vpn.example.com&myip=8.8.8.8");
    api.add("home.example.com", "A", "1.0.0.1");
    await update(QUERY);
    api.zones = [];
    await update(QUERY);
    expect(logs).toEqual([
      "home-router vpn.example.com nohost (no matching DNS record) from 9.9.9.9",
      "home-router home.example.com numhost (several records of one type) from 9.9.9.9",
      "home-router home.example.com nohost (no zone visible to the API token) from 9.9.9.9",
    ]);
  });

  it("records why Cloudflare failed", async () => {
    api.fail = () => true;
    await update(QUERY);
    expect(logs).toEqual(["home-router home.example.com dnserr (Cloudflare API status 500) from 9.9.9.9"]);
  });

  it("never exposes credentials or request URLs in logs or replies", async () => {
    const login = `username=home-router&password=${PASSWORD}`;
    const output: string[] = [];
    const record = async (response: Response) =>
      output.push(await response.text(), JSON.stringify([...response.headers]));

    await record(await update(QUERY));
    await record(await update(`${QUERY}&${login}`, { auth: null }));
    await record(await update(`${QUERY}&username=x&password=${PASSWORD}`, { auth: null }));
    await record(await update(`hostname=${PASSWORD}`));
    await record(await update(QUERY, { env: await makeEnv({ DEVICES: PASSWORD_HASH }) }));
    api.fail = () => true;
    await record(await update(QUERY));
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error(`${TOKEN} https://ddns.test/nic/update`));
    await record(await update(QUERY));

    const all = [...output, ...logs].join("\n");
    const secrets = [PASSWORD, PASSWORD_HASH, PASSWORD_HASH.slice(7), TOKEN, basic("home-router", PASSWORD).slice(6)];
    for (const secret of [...secrets, "/nic/update", "ddns.test"]) expect(all).not.toContain(secret);
    expect(logs.length).toBeGreaterThan(5);
  });
});
