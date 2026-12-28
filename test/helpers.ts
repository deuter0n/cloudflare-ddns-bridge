import { vi } from "vitest";
import worker from "../src/index";
import type { AddressRecord, Zone } from "../src/cloudflare";
import type { Env } from "../src/config";

export const TOKEN = "test-api-token";
export const PASSWORD = "0123456789abcdef0123456789abcdef";
// Output of the README command: printf '%s' "$PASSWORD" | sha256sum
export const PASSWORD_HASH = "sha256:3eb1bd439947eb762998e566ccc2e099c791118b2f40579cc4f7da2b5061b7f9";
export const OFFICE_PASSWORD = "fedcba9876543210fedcba9876543210";

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function makeEnv(overrides: Env = {}): Promise<Env> {
  return {
    CLOUDFLARE_API_TOKEN: TOKEN,
    DEVICES: {
      "home-router": {
        passwordHash: PASSWORD_HASH,
        hostnames: ["home.example.com", "vpn.example.com"],
      },
      "office-gateway": { passwordHash: await sha256(OFFICE_PASSWORD), hostnames: ["office.example.com"] },
    },
    ...overrides,
  };
}

export const basic = (username: string, password: string) => `Basic ${btoa(`${username}:${password}`)}`;

interface SendOptions {
  env?: Env;
  auth?: string | null;
  from?: string;
  method?: string;
  origin?: string;
}

export async function send(path: string, options: SendOptions = {}): Promise<Response> {
  const { auth = basic("home-router", PASSWORD), from = "9.9.9.9", method = "GET" } = options;
  const headers = new Headers({ "CF-Connecting-IP": from });
  if (auth !== null) headers.set("Authorization", auth);
  const request = new Request((options.origin ?? "https://ddns.test") + path, { method, headers });
  return worker.fetch(request, options.env ?? (await makeEnv()));
}

export const update = (query: string, options?: SendOptions) => send(`/nic/update?${query}`, options);

export type FakeRecord = Omit<AddressRecord, "type"> & { type: string } & Record<string, unknown>;

/** An in-memory Cloudflare API that replaces the global fetch. */
export class FakeCloudflare {
  zones: Zone[] = [{ id: "zone1", name: "example.com" }];
  records: Record<string, FakeRecord[]> = {};
  pageSize = 50;
  calls: { method: string; path: string; body?: unknown }[] = [];
  fail?: (method: string, path: string) => boolean;

  constructor() {
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => this.#handle(new Request(input, init)));
  }

  get writes() {
    return this.calls.filter(({ method }) => method !== "GET");
  }

  add(name: string, type: string, content: string, extra: Record<string, unknown> = {}, zoneId = "zone1") {
    const record: FakeRecord = { id: `${name}-${type}-${content}`, name, type, content, ...extra };
    (this.records[zoneId] ??= []).push(record);
    return record;
  }

  async #handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace("/client/v4", "");
    const text = await request.text();
    const body = text ? JSON.parse(text) : undefined;
    this.calls.push({ method: request.method, path, ...(text ? { body } : {}) });

    if (url.host !== "api.cloudflare.com" || request.headers.get("Authorization") !== `Bearer ${TOKEN}`) {
      return Response.json({ success: false }, { status: 403 });
    }
    if (this.fail?.(request.method, path)) {
      return Response.json({ success: false, errors: [{ message: TOKEN }] }, { status: 500 });
    }
    if (path === "/zones") {
      const start = (Number(url.searchParams.get("page")) - 1) * this.pageSize;
      return Response.json({
        success: true,
        result: this.zones.slice(start, start + this.pageSize),
        result_info: { total_pages: Math.ceil(this.zones.length / this.pageSize) },
      });
    }
    const [, zoneId = "", recordId] = /^\/zones\/([^/]+)\/dns_records(?:\/(.+))?$/.exec(path) ?? [];
    const records = this.records[zoneId] ?? [];
    if (request.method === "GET" && !recordId) {
      const name = url.searchParams.get("name.exact");
      return Response.json({ success: true, result: records.filter((record) => record.name === name) });
    }
    const record = records.find(({ id }) => id === decodeURIComponent(recordId ?? ""));
    if (request.method !== "PATCH" || !record) return Response.json({ success: false }, { status: 404 });
    Object.assign(record, body);
    return Response.json({ success: true, result: record });
  }
}
