# Tasks

## 1. Project setup

- [x] 1.1 Create the TypeScript Worker project with development-only dependencies, and verify that type checking and a placeholder test pass
- [x] 1.2 Add `wrangler.jsonc` with `keep_vars` on, saved Workers Logs on and invocation logs off, and verify that `wrangler deploy --dry-run` succeeds
- [x] 1.3 Add `devices.example.json` with fake values and a `.gitignore` covering `devices.json`, `.dev.vars*`, `.env*`, `node_modules` and `.wrangler`, and verify with `git check-ignore --no-index` in a temporary repository

## 2. Device access

- [x] 2.1 Implement `DEVICES` parsing and validation, and verify that tests cover object and text input, empty hostname lists, wildcards, malformed hashes and missing settings
- [x] 2.2 Implement Basic authentication with constant-time hash comparison, and verify that tests cover valid, missing, malformed, unknown-device and wrong-password logins
- [x] 2.3 Implement query-string logins, and verify that tests cover valid and invalid logins and Basic auth taking priority
- [x] 2.4 Implement exact hostname scope, and verify that tests cover another device's hostname, subdomains and empty lists
- [x] 2.5 Document password and hash generation, `DEVICES` as a variable or secret, and device revocation in `README.md`, and verify that a login using the documented commands is accepted in a test

## 3. Address handling

- [x] 3.1 Implement IPv4 and IPv6 parsing, normalization and public-range checks, and verify that tests cover each reserved range named in the design and equivalent IPv6 forms
- [x] 3.2 Implement `myip` selection with the connecting-address fallback, and verify that tests cover every address scenario in the `dyndns-update` spec

## 4. Cloudflare record updates

- [x] 4.1 Implement zone discovery with pagination and longest-name matching, and verify that tests cover nested zones and hostnames outside accessible zones
- [x] 4.2 Implement record lookup and address-only updates, and verify that tests cover `good`, `nochg`, `nohost`, `numhost`, dual-stack updates and the exact `PATCH` body
- [x] 4.3 Map API and network failures to `dnserr`, and verify that tests cover per-hostname and partial dual-stack failures
- [x] 4.4 Document creating the DNS records and a zone-limited API token in `README.md`, and verify that the listed permissions match the API calls the Worker makes

## 5. DynDNS endpoint

- [x] 5.1 Implement the `/nic/update` handler with the check order in the design, and verify that tests cover plain HTTP, wrong path, wrong method and invalid configuration
- [x] 5.2 Implement hostname parsing, the 10-hostname limit and ordered text replies, and verify that tests cover `notfqdn`, `numhost` and mixed results
- [x] 5.3 Add the short log messages in the `device-access` spec, and verify that tests cover results, failed logins and invalid configuration, and find no password, hash, token, authorization header or request URL in logs or responses
- [x] 5.4 Document deployment, a `curl` test, return codes, Omada setup, query-string login risks, viewing and changing log settings, and the CGNAT limit in `README.md`, and verify that the `curl` example works against `wrangler dev` or the deployed Worker
- [x] 5.5 Add the per-address rate limit, and verify that tests cover the reply, the order of checks and the shipped limit
- [x] 5.6 Document the limit in `README.md`, deploy, and verify that the live Worker answers 429 after repeated requests
- [x] 5.7 Add `RATE_LIMIT` with a default of 10, and verify that tests cover separate addresses and valid, zero and invalid settings
- [x] 5.8 Document `RATE_LIMIT` in `README.md`, deploy, and measure on the live Worker how long a refusal lasts
- [x] 5.9 Add the connecting address to log messages about requests, and verify with tests and a live log message

## 6. Integration checks

- [x] 6.1 Run type checking, the full test suite and a deployment dry run together, and verify that all pass and there are no runtime dependencies
- [x] 6.2 With the operator's approval, deploy the Worker and verify with `curl` that a test record changes, a repeat returns `nochg` and an unlisted hostname returns `nohost`
- [x] 6.3 Verify in the dashboard that saved history shows the Worker's messages, check whether those messages carry the request URL, and record the finding in `README.md`
- [x] 6.4 Have the operator configure the Omada gateway, and verify that it updates the intended record
