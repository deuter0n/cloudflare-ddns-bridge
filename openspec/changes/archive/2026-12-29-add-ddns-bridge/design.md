# Design

## Context

See proposal.md for motivation. The repository has no code yet. The operator has confirmed that their Omada gateway can reach a Worker over HTTPS and sends Basic auth, so no connectivity prototype is needed.

Constraints:

- Cloudflare DNS permissions appear to apply to whole zones, with no documented per-record limit. The Worker must enforce hostname scope.
- Workers limit CPU time and outgoing requests per invocation, most tightly on the free plan.
- Router clients are simple. They read a short text reply and may stop retrying after an error.

```
router --HTTPS GET--> [transport] -> [rate limit] -> [config] -> [auth] -> [scope] -> [records] --> Cloudflare API
       <--text code--------------------------------------------------------------------+
```

## Goals / Non-Goals

**Goals:**

- One Worker with no database and no runtime dependencies.
- Limit a leaked router login to that router's hostnames.
- Work with any standard DynDNS client, not only Omada.

**Non-Goals:**

- Creating or deleting DNS records, or updating types other than `A` and `AAAA`.
- Wildcard hostname permissions, an admin interface or a device-management API.
- Blocking unwanted traffic before it reaches the Worker. Operators can add Cloudflare security rules for that.
- Making hosts behind CGNAT reachable.

## Decisions

### Keep the Cloudflare token in the Worker

`CLOUDFLARE_API_TOKEN` is always a Worker secret. It needs DNS edit and zone read permission, limited to the zones in use.

*Alternative:* using the token as the router password needs no device configuration, but a leaked router would expose every record in the zone.

### Store devices in one `DEVICES` setting

```json
{
  "home-router": {
    "passwordHash": "sha256:<64 hex characters>",
    "hostnames": ["home.example.com"]
  }
}
```

By default this is a plain variable edited in the dashboard, so the operator can read it. `keep_vars: true` in `wrangler.jsonc` stops deployments from removing it. The Worker accepts a JSON object or JSON text, so a secret also works.

*Alternative:* Workers KV supports more devices and changes without a new deployment, but adds infrastructure and delayed revocation. A secret by default would hide the list from its own operator.

### Hash generated passwords with SHA-256

Passwords must be randomly generated with at least 128 bits of entropy, which makes a fast hash suitable. The setup guide generates 32 hexadecimal characters, avoiding symbols that can break inside a URL. Hashes are compared in constant time, and an unknown device is compared against a dummy hash.

*Alternative:* a slow password hash protects weak passwords, but uses scarce CPU time and is unnecessary for random ones.

### Accept both login styles, with Basic auth first

The Worker always accepts a login from the `Authorization` header or from the `username` and `password` query parameters, so any router works without extra configuration. If the header is present, the query string is ignored. An invalid header is refused rather than falling back, so each request makes only one login attempt and the result is predictable.

*Alternative:* a setting to enable query-string logins was considered and dropped. It added a step for operators, and a router set up that way sends its password in the URL whether or not the Worker accepts it.

### Validate everything before contacting Cloudflare

Checks run in this order: transport, path, method, rate limit, configuration, login, hostname count, address, then per-hostname format and scope. The whole device list is validated, so a mistake in one entry stops all updates and is noticed quickly. An empty or missing hostname list is valid and grants nothing.

### Limit requests per IP address

Workers' built-in rate limiter needs no database. It counts requests to `/nic/update` from each connecting address, 10 per minute by default. The check runs before the login, so that password guesses are slowed too.

`RATE_LIMIT` changes the limit from the dashboard. The limiter's own limit is fixed when deploying, so the Worker configures a large capacity and has each request use up a share of it. An invalid value falls back to the default with a warning. Failing closed, as for `DEVICES`, would stop updates without making anything safer.

Counts are approximate and kept per Cloudflare location, so short bursts can exceed the limit. On the live Worker at the default of 10, an address retrying about once a second for 85 seconds had 28 requests accepted, spread throughout, and the rest refused. Refusals are not a lockout, and retrying does not extend them. That is enough for a safety net behind random passwords.

The reply is `911` with HTTP status 429, because `911` means a temporary problem. The `abuse` code was rejected, since some clients stop permanently when they receive it.

*Alternatives:* a second count per router was dropped, because routers normally have their own address and it added little. A Cloudflare rate limiting rule stops requests before they reach the Worker, but needs a custom domain and manual setup.

### Find zones automatically

The Worker lists the zones available to the token once per request and picks the longest zone name that matches each hostname. This avoids configuring zone IDs.

*Alternative:* configured zone IDs would remove the zone read permission but add setup work and another source of mistakes.

### Limit requests to 10 hostnames

Each hostname needs one record lookup and up to two writes. Ten hostnames use about 31 API calls, which stays below the free plan's limit of 50 external requests. DynDNS permits 20, which could exceed it.

### Change only the record address

The Worker looks up `A` and `AAAA` records together, checks for ambiguity before writing, then sends a `PATCH` containing only the address. Omitted settings stay unchanged.

### Use the reported address first

`myip` is preferred because a gateway with several internet connections may send the request over a different one. The fallback uses `CF-Connecting-IP`, which Cloudflare sets. Private, CGNAT, loopback, link-local, multicast, documentation and other reserved ranges are not accepted as public.

### Save short log messages, not invocation logs

The Worker writes one short message per hostname result, containing the device name, hostname and return code, with a brief reason for some failures such as the Cloudflare API status. It also writes one for a failed login, without the submitted name or password, one for a rate-limited request and one for invalid configuration. Messages about a request end with the connecting address, so that operators can tell their own routers from strangers. These addresses are personal data in some countries, and are kept only as long as Cloudflare keeps the logs.

The shipped `wrangler.jsonc` sets `observability.enabled` to `true` and `observability.logs.invocation_logs` to `false`. Invocation logs add an entry for every request. On a public address these are mostly bot scans, which bury the useful messages. Operators can turn them on while troubleshooting, or use live logs. These settings belong in the file because a deployment can replace dashboard changes to them, and `keep_vars` protects only variables.

Checked on the live Worker: Cloudflare attaches the request URL to the Worker's own saved messages, even with invocation logs off. They are therefore off to reduce noise, not to protect passwords. The URL holds no password with Basic auth. The guide tells operators to turn saved history off before using query-string logins.

*Alternatives:* no saved history leaves past failures unexplained. Saving invocation logs shows misdirected requests, but was too noisy in use.

### Project layout and tests

TypeScript, with small modules for configuration, authentication, rate limiting, hostnames, addresses, the Cloudflare client, record updates and request handling. Tests run in the Workers runtime through Vitest, with the Cloudflare API mocked. Tooling is a development dependency only.

## Risks / Trade-offs

- [Plain-variable device list is visible to anyone with access to the Worker's settings] → It holds hashes, not passwords. The secret option is documented.
- [Weak hand-chosen passwords could be guessed from their hashes] → The guide provides a generation command and warns against choosing passwords by hand.
- [A router configured with `http://` sends its password unencrypted before being refused] → The guide requires `https://` and says to replace a password sent this way.
- [One configuration mistake stops all devices] → Intentional. Updates resume when the setting is corrected, and existing DNS records are unaffected.
- [A client may stop retrying after an error] → The guide explains each return code and how to trigger another update.
- [Query-string passwords may be logged] → The guide recommends Basic auth and says to turn saved logs off before using a login in the URL. Passwords are limited to that device's hostnames, and the guide warns that live logs show URLs.
- [A stolen login can point its hostnames at any public address] → Hostname scope limits the effect. Revoke by removing the device.

## Migration Plan

1. Create the DNS records and a Cloudflare API token limited to the required zones.
2. Deploy the Worker, which rejects updates until configured.
3. Add the `CLOUDFLARE_API_TOKEN` secret and the `DEVICES` variable.
4. Test with `curl`, then configure the router.

To roll back, disable the router's DDNS entry and delete the Worker or its API token. DNS records keep their last address.
