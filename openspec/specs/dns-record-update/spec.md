# dns-record-update Specification

## Purpose

Applies permitted address updates to existing Cloudflare DNS records without creating records or disturbing their other settings.

## Requirements

### Requirement: Update existing records only
The system SHALL write IPv4 addresses to existing `A` records and IPv6 addresses to existing `AAAA` records. It SHALL NOT create or delete records.

#### Scenario: Existing record
- **WHEN** a permitted hostname has an `A` record and a different IPv4 address is supplied
- **THEN** the `A` record is changed to that address and the result is `good`

#### Scenario: No matching record
- **WHEN** a permitted hostname has no record for any supplied address type
- **THEN** the result is `nohost` and no record is created

#### Scenario: Hostname outside accessible zones
- **WHEN** a permitted hostname belongs to no zone that the API token can access
- **THEN** the result is `nohost`

### Requirement: Dual-stack updates
When both address types are supplied, the system SHALL update each type that has a record and skip a type that has none. The result SHALL list only the addresses that apply, and SHALL be `good` if any record changed.

#### Scenario: Both records exist
- **WHEN** a hostname has `A` and `AAAA` records and only the IPv6 address differs
- **THEN** only the `AAAA` record is written and the result is `good` with both addresses

#### Scenario: Only an A record exists
- **WHEN** both address types are supplied for a hostname with only an `A` record
- **THEN** the `A` record is updated, no `AAAA` record is created and the result lists only the IPv4 address

### Requirement: Avoid unnecessary writes
The system SHALL NOT write to a record that already contains the supplied address, including when an IPv6 address is written in a different but equivalent form.

#### Scenario: Same address
- **WHEN** every matching record already contains the supplied address
- **THEN** no record is written and the result is `nochg`

#### Scenario: Equivalent IPv6 text
- **WHEN** a record contains `2606:4700:4700::1111` and the supplied address is `2606:4700:4700:0:0:0:0:1111`
- **THEN** no record is written and the result is `nochg`

### Requirement: Preserve record settings
The system SHALL change only a record's address, leaving its proxy status, TTL, comment and tags unchanged.

#### Scenario: Proxied record
- **WHEN** the address of a proxied record with a comment is updated
- **THEN** the record remains proxied and keeps its TTL and comment

### Requirement: Refuse ambiguous records
The system SHALL refuse to update a hostname that has more than one record of a supplied address type, and SHALL report `numhost`.

#### Scenario: Multiple A records
- **WHEN** an IPv4 address is supplied for a hostname with two `A` records
- **THEN** the result is `numhost` and none of that hostname's records are changed

### Requirement: Cloudflare failures
The system SHALL report `dnserr` for a hostname when a Cloudflare API call needed for it fails, and SHALL continue with other hostnames in the request.

#### Scenario: API error for one hostname
- **WHEN** updating the first of two hostnames fails and the second succeeds
- **THEN** the first line is `dnserr` and the second line is `good` with the address

#### Scenario: Partial dual-stack failure
- **WHEN** a hostname's `A` record is updated but its `AAAA` update fails
- **THEN** the result for that hostname is `dnserr`
