import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { PASSWORD_HASH } from "./helpers";
import example from "../devices.example.json";

const load = (DEVICES: unknown) => loadConfig({ CLOUDFLARE_API_TOKEN: "token", DEVICES });
const device = (overrides: object = {}) => ({
  router: { passwordHash: PASSWORD_HASH, hostnames: ["home.example.com"], ...overrides },
});

describe("loadConfig", () => {
  it("accepts a JSON value and JSON text identically", () => {
    expect(load(device())).not.toBeNull();
    expect(load(JSON.stringify(device()))).toEqual(load(device()));
  });

  it("accepts the example file", () => {
    expect([...load(example)!.devices.keys()]).toEqual(["home-router", "office-gateway"]);
  });

  it("normalizes configured hostnames", () => {
    const config = load(device({ hostnames: ["Home.Example.com."] }));
    expect([...config!.devices.get("router")!.hostnames]).toEqual(["home.example.com"]);
  });

  it("accepts a missing or empty hostname list, which grants nothing", () => {
    expect(load(device({ hostnames: [] }))!.devices.get("router")!.hostnames.size).toBe(0);
    expect(load(device({ hostnames: undefined }))!.devices.get("router")!.hostnames.size).toBe(0);
  });

  it.each([
    ["missing", undefined],
    ["invalid JSON text", "{"],
    ["an array", []],
    ["empty", {}],
    ["null", null],
    ["a device that is not an object", { router: "x" }],
    ["a name with a colon", { "a:b": device().router }],
    ["an empty name", { "": device().router }],
    ["a missing hash", device({ passwordHash: undefined })],
    ["a short hash", device({ passwordHash: "sha256:abc" })],
    ["a hash without its prefix", device({ passwordHash: PASSWORD_HASH.slice(7) })],
    ["a wildcard hostname", device({ hostnames: ["*.example.com"] })],
    ["an incomplete hostname", device({ hostnames: ["router"] })],
    ["hostnames that are not a list", device({ hostnames: "home.example.com" })],
    ["one bad device among good ones", { ...device(), other: { passwordHash: "bad" } }],
  ])("rejects DEVICES that is %s", (_, value) => {
    expect(load(value)).toBeNull();
  });

  it.each([undefined, "", "  "])("rejects a missing API token (%j)", (CLOUDFLARE_API_TOKEN) => {
    expect(loadConfig({ CLOUDFLARE_API_TOKEN, DEVICES: device() })).toBeNull();
  });
});
