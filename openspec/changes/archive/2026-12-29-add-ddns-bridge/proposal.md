# Proposal

## Why

Many routers and gateways, such as TP-Link Omada, can send DynDNS-style update requests but cannot call the Cloudflare DNS API. A small, generic Worker can translate between the two, without putting a Cloudflare API token that can edit a whole zone on the router.

## What Changes

- Add a Cloudflare Worker that accepts DynDNS-style `GET /nic/update` requests over HTTPS and answers with standard DynDNS return codes.
- Give each router its own login, limited to an exact list of hostnames. Anything not listed is denied.
- Update existing `A` and `AAAA` records through the Cloudflare API, preserving their other settings. Records are never created.
- Use the router's reported public IP address, falling back to the address it connected from.
- Accept logins through Basic auth or the query string, with Basic auth taking priority.
- Limit how many update requests each IP address can send per minute, with an optional setting.
- Add setup documentation, including an Omada guide.

## Capabilities

### New Capabilities

- `dyndns-update`: the DynDNS-compatible HTTP interface, covering request parameters, IP address selection and return codes.
- `device-access`: device logins, hostname scoping, configuration safety and credential handling.
- `dns-record-update`: how permitted updates are applied to existing Cloudflare DNS records.

### Modified Capabilities

None.

## Impact

- **Code**: a new TypeScript Worker project with no runtime dependencies. The repository currently has no code.
- **External API**: the Cloudflare DNS API, using a token with DNS edit and zone read permission on only the zones needed.
- **Configuration**: the `CLOUDFLARE_API_TOKEN` secret, the `DEVICES` variable and the optional `RATE_LIMIT` variable.
- **Operators**: must create DNS records in advance and set up each router's login.
