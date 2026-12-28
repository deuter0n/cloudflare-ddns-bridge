import { describe, expect, it } from "vitest";
import { isPublic, normalizeAddress, selectAddresses } from "../src/address";

describe("normalizeAddress", () => {
  it.each([
    ["8.8.8.8", "8.8.8.8"],
    [" 8.8.8.8 ", "8.8.8.8"],
    ["2606:4700:4700:0:0:0:0:1111", "2606:4700:4700::1111"],
    ["2606:4700:4700:0000::1111", "2606:4700:4700::1111"],
    ["2606:4700:ABCD::1", "2606:4700:abcd::1"],
  ])("writes %j as %s", (input, expected) => {
    expect(normalizeAddress(input)).toBe(expected);
  });

  it.each([
    "", "not-an-ip", "8.8.8", "8.8.8.256", "08.8.8.8", "8.8.8.8.8", "0x8.8.8.8", "8.8.8.8/32",
    ":", ":::", "1:2:3", "2606::1::2", "2606:4700::1%eth0", "[2606:4700::1]", "2606:4700::1]/x",
  ])("rejects %j", (input) => {
    expect(normalizeAddress(input)).toBeNull();
  });
});

describe("isPublic", () => {
  const check = (address: string) => isPublic(normalizeAddress(address)!);

  it.each([
    "0.0.0.0", "10.0.0.1", "100.64.0.1", "100.127.255.255", "127.0.0.1", "169.254.1.1", "172.16.0.1",
    "172.31.255.255", "192.0.0.1", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "198.19.255.255",
    "198.51.100.1", "203.0.113.7", "224.0.0.1", "239.1.1.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:8.8.8.8", "64:ff9b::808:808", "fc00::1", "fd12::1", "fe80::1", "ff02::1",
    "2001::1", "2001:db8::1", "2002::1", "3fff::1", "4000::1",
  ])("rejects %s", (address) => {
    expect(check(address)).toBe(false);
  });

  it.each([
    "1.1.1.1", "8.8.8.8", "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0", "172.15.255.255",
    "172.32.0.0", "192.167.255.255", "192.169.0.0", "223.255.255.255",
    "2606:4700:4700::1111", "2001:4860:4860::8888", "2a00::1", "3ffe::1",
  ])("accepts %s", (address) => {
    expect(check(address)).toBe(true);
  });
});

describe("selectAddresses", () => {
  const V6 = "2606:4700:4700::1111";

  it.each([
    ["one address", "8.8.8.8", { A: "8.8.8.8" }],
    ["IPv4 and IPv6", `8.8.8.8,${V6}`, { A: "8.8.8.8", AAAA: V6 }],
    ["the first of each kind", `${V6}, 8.8.8.8, 1.1.1.1`, { A: "8.8.8.8", AAAA: V6 }],
    ["only usable addresses", "192.168.1.1,8.8.8.8", { A: "8.8.8.8" }],
  ])("uses %s from myip", (_, myip, expected) => {
    expect(selectAddresses(myip, "9.9.9.9")).toEqual(expected);
  });

  it.each([null, "", "192.168.1.1", "100.64.0.1", "not-an-ip"])("falls back when myip is %j", (myip) => {
    expect(selectAddresses(myip, "9.9.9.9")).toEqual({ A: "9.9.9.9" });
    expect(selectAddresses(myip, V6)).toEqual({ AAAA: V6 });
  });

  it("returns null when nothing is public", () => {
    expect(selectAddresses("192.168.1.1", "127.0.0.1")).toBeNull();
    expect(selectAddresses(null, null)).toBeNull();
  });
});
