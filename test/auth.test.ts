import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { basic, FakeCloudflare, makeEnv, OFFICE_PASSWORD, PASSWORD, PASSWORD_HASH, sha256, update } from "./helpers";

let api: FakeCloudflare;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  api = new FakeCloudflare();
  for (const name of ["home", "office", "vpn.home", "other"]) api.add(`${name}.example.com`, "A", "1.1.1.1");
});
afterEach(() => vi.restoreAllMocks());

const QUERY = "hostname=home.example.com&myip=8.8.8.8";
const QUERY_LOGIN = `${QUERY}&username=home-router&password=${PASSWORD}`;

async function expectBadauth(response: Response) {
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toMatch(/^Basic /);
  expect(await response.text()).toBe("badauth");
  expect(api.calls).toEqual([]);
}

describe("Basic login", () => {
  it("accepts a valid login", async () => {
    expect(await (await update(QUERY)).text()).toBe("good 8.8.8.8");
  });

  it("accepts a hash made with the documented command", async () => {
    expect(await sha256(PASSWORD)).toBe(PASSWORD_HASH);
  });

  it("accepts a password containing colons and non-ASCII text", async () => {
    const password = "a:b:é";
    const env = await makeEnv({
      DEVICES: { r: { passwordHash: await sha256(password), hostnames: ["home.example.com"] } },
    });
    const bytes = new TextEncoder().encode(`r:${password}`);
    const auth = `Basic ${btoa(String.fromCharCode(...bytes))}`;
    expect((await update(QUERY, { env, auth })).status).toBe(200);
  });

  it.each([
    ["missing", null],
    ["another scheme", "Bearer abc"],
    ["not base64", "Basic %%%"],
    ["without a colon", `Basic ${btoa("home-router")}`],
    ["not UTF-8", `Basic ${btoa("home-router:\xff")}`],
    ["for an unknown device", basic("nobody", PASSWORD)],
    ["for an object property name", basic("constructor", PASSWORD)],
    ["with a wrong password", basic("home-router", "wrong")],
    ["with an empty password", basic("home-router", "")],
    ["with another device's password", basic("home-router", OFFICE_PASSWORD)],
    ["with the hash as the password", basic("home-router", PASSWORD_HASH)],
  ])("rejects a login that is %s", async (_, auth) => {
    await expectBadauth(await update(QUERY, { auth }));
  });
});

describe("query-string login", () => {
  it("works without a Basic login", async () => {
    expect(await (await update(QUERY_LOGIN, { auth: null })).text()).toBe("good 8.8.8.8");
  });

  it.each([
    ["a wrong password", "username=home-router&password=wrong"],
    ["an unknown device", `username=nobody&password=${PASSWORD}`],
    ["no password", "username=home-router"],
    ["no username", `password=${PASSWORD}`],
  ])("rejects %s", async (_, login) => {
    await expectBadauth(await update(`${QUERY}&${login}`, { auth: null }));
  });

  it("is ignored when a valid Basic login is present", async () => {
    const response = await update(`${QUERY}&username=office-gateway&password=wrong`);
    expect(await response.text()).toBe("good 8.8.8.8");
  });

  it("does not replace an invalid Basic login", async () => {
    await expectBadauth(await update(QUERY_LOGIN, { auth: basic("home-router", "wrong") }));
  });
});

describe("hostname scope", () => {
  it.each(["office.example.com", "vpn.home.example.com", "example.com", "other.example.com"])(
    "refuses %s without contacting Cloudflare",
    async (hostname) => {
      const response = await update(`hostname=${hostname}&myip=8.8.8.8`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("nohost");
      expect(api.calls).toEqual([]);
    },
  );

  it.each([[[]], [undefined]])("grants nothing for a hostname list of %j", async (hostnames) => {
    const env = await makeEnv({ DEVICES: { "home-router": { passwordHash: PASSWORD_HASH, hostnames } } });
    expect(await (await update(QUERY, { env })).text()).toBe("nohost");
    expect(api.calls).toEqual([]);
  });
});
