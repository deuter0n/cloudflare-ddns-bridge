# dyndns-update Specification

## Purpose

Provides a DynDNS-compatible HTTP interface so that routers without Cloudflare support can report address changes using a protocol they already speak.

## Requirements

### Requirement: Update endpoint
The system SHALL accept DynDNS update requests as HTTP `GET` requests to `/nic/update`. Unrecognized query parameters SHALL be ignored.

#### Scenario: Valid update request
- **WHEN** an authenticated device sends `GET /nic/update?hostname=home.example.com&myip=8.8.8.8`
- **THEN** the system processes an update of `home.example.com` to `8.8.8.8`

#### Scenario: Unknown path
- **WHEN** a request is sent to any other path
- **THEN** the system responds with HTTP status 404 and changes no DNS record

#### Scenario: Unsupported method
- **WHEN** a request to `/nic/update` uses a method other than `GET`
- **THEN** the system responds with HTTP status 405 and body `badagent`, and changes no DNS record

#### Scenario: Extra parameters
- **WHEN** an otherwise valid request includes `wildcard=NOCHG`
- **THEN** the system processes the update as if that parameter were absent

### Requirement: Return code format
The system SHALL answer update requests in plain text using DynDNS return codes, with one line per requested hostname in request order. Per-hostname results SHALL use HTTP status 200. The `good` and `nochg` codes SHALL be followed by a space and the applied address or comma-separated addresses.

#### Scenario: Address changed
- **WHEN** a record is changed to `8.8.8.8`
- **THEN** the response has HTTP status 200 and body `good 8.8.8.8`

#### Scenario: Address unchanged
- **WHEN** the record already contains `8.8.8.8`
- **THEN** the response has HTTP status 200 and body `nochg 8.8.8.8`

#### Scenario: Mixed results
- **WHEN** a device requests `hostname=home.example.com,other.example.com` and only `home.example.com` can be updated
- **THEN** the first line reports `good` with the address and the second line reports `nohost`

### Requirement: Hostname validation
The system SHALL treat hostnames as case-insensitive and ignore one trailing dot. It SHALL report `notfqdn` for a hostname that is missing or is not a fully qualified domain name.

#### Scenario: Missing hostname
- **WHEN** an authenticated request has no `hostname` parameter
- **THEN** the response body is `notfqdn`

#### Scenario: Incomplete hostname
- **WHEN** an authenticated request has `hostname=router`
- **THEN** the response body is `notfqdn`

#### Scenario: Different letter case
- **WHEN** a device allowed to update `home.example.com` requests `Home.Example.com.`
- **THEN** the system processes an update of `home.example.com`

### Requirement: Hostname count limit
The system SHALL accept at most 10 comma-separated hostnames per request. It SHALL reject a larger request as a whole with a single `numhost`.

#### Scenario: Too many hostnames
- **WHEN** an authenticated request lists 11 hostnames
- **THEN** the response body is `numhost` and no DNS record is changed

### Requirement: Reported address selection
The system SHALL use the publicly routable addresses in `myip`, which may hold a comma-separated list. It SHALL use at most one IPv4 and one IPv6 address, taking the first usable address of each kind.

#### Scenario: IPv4 and IPv6 reported
- **WHEN** a request has `myip=8.8.8.8,2606:4700:4700::1111`
- **THEN** the system uses both addresses for the update

#### Scenario: One usable address among several
- **WHEN** a request has `myip=192.168.1.1,8.8.8.8`
- **THEN** the system uses only `8.8.8.8`

### Requirement: Connecting address fallback
The system SHALL use the address the request came from when `myip` contains no publicly routable address.

#### Scenario: Address omitted
- **WHEN** a request without `myip` arrives from `8.8.8.8`
- **THEN** the system uses `8.8.8.8`

#### Scenario: Private address reported
- **WHEN** a request with `myip=192.168.1.1` arrives from `8.8.8.8`
- **THEN** the system uses `8.8.8.8`

#### Scenario: Malformed address reported
- **WHEN** a request with `myip=not-an-ip` arrives from `8.8.8.8`
- **THEN** the system uses `8.8.8.8`

#### Scenario: No usable address
- **WHEN** neither `myip` nor the connecting address is publicly routable
- **THEN** the response is `911` with HTTP status 500 and no DNS record is changed
