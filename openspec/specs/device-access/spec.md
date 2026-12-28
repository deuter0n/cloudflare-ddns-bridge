# device-access Specification

## Purpose

Controls which devices may use the bridge and which hostnames each may update, so that a leaked router login has a limited effect.

## Requirements

### Requirement: Encrypted transport only
The system SHALL refuse requests made over plain HTTP, without redirecting them or processing their credentials.

#### Scenario: Plain HTTP request
- **WHEN** a request with valid credentials arrives over `http://`
- **THEN** the system responds with HTTP status 403, sends no redirect and changes no DNS record

### Requirement: Device authentication
The system SHALL require each update request to carry the name and password of a configured device. It SHALL accept them through HTTP Basic authentication. Failures SHALL NOT reveal whether the device name exists.

#### Scenario: Valid login
- **WHEN** a request carries the correct name and password of a configured device
- **THEN** the system continues to process the update as that device

#### Scenario: Missing login
- **WHEN** a request carries no credentials
- **THEN** the response has HTTP status 401, body `badauth` and a Basic authentication challenge

#### Scenario: Unknown device or wrong password
- **WHEN** a request carries an unknown device name, or a known name with a wrong password
- **THEN** both cases produce the same HTTP status 401 response with body `badauth`

### Requirement: Query-string login
The system SHALL also accept the device name and password as `username` and `password` query parameters. Basic credentials SHALL take priority: when a request carries them, the query-string login SHALL be ignored.

#### Scenario: Only a query-string login
- **WHEN** a request carries valid credentials only in the query string
- **THEN** the system continues to process the update as that device

#### Scenario: Valid Basic login and invalid query-string login
- **WHEN** a request has valid Basic credentials and invalid query-string credentials
- **THEN** the system continues to process the update as the device in the Basic credentials

#### Scenario: Invalid Basic login and valid query-string login
- **WHEN** a request has invalid Basic credentials and valid query-string credentials
- **THEN** the response is `badauth` with HTTP status 401

### Requirement: Address rate limit
The system SHALL limit update requests from each connecting address to approximately the configured number per minute, counted before the login is checked. It SHALL answer requests over the limit with `911` and HTTP status 429.

#### Scenario: Repeated failed logins
- **WHEN** an address continues well past the limit with failed logins
- **THEN** further requests from it receive `911` with HTTP status 429, even with a valid login

#### Scenario: Another address
- **WHEN** one address is over the limit through failed logins for `home-router`, and `home-router` sends a valid update from a different address
- **THEN** the update is processed normally

### Requirement: Configurable rate limit
The operator SHALL be able to set the limit to between 1 and 1000 requests per minute, or to 0 for no limit. The default SHALL be 10. An invalid value SHALL result in the default and a log message.

#### Scenario: Not configured
- **WHEN** no limit is configured
- **THEN** the limit is 10 requests per minute

#### Scenario: Turned off
- **WHEN** the limit is set to 0
- **THEN** requests are not limited

#### Scenario: Invalid value
- **WHEN** the limit is set to `ten`
- **THEN** the limit is 10 requests per minute, updates continue to work and a log message reports the invalid setting

### Requirement: Hostname scope
The system SHALL let a device update only hostnames that exactly match an entry in its own list. A hostname outside the list SHALL be reported as `nohost`, the same as one with no DNS record.

#### Scenario: Hostname belongs to another device
- **WHEN** `home-router` requests a hostname listed only for `office-gateway`
- **THEN** the result is `nohost` and no DNS record is changed

#### Scenario: Subdomain of a permitted hostname
- **WHEN** a device allowed only `home.example.com` requests `vpn.home.example.com`
- **THEN** the result is `nohost` and no DNS record is changed

#### Scenario: Device without hostnames
- **WHEN** a device whose hostname list is missing or empty requests any hostname
- **THEN** the result is `nohost` and no DNS record is changed

### Requirement: Readable device configuration
The system SHALL behave identically whether the device list is supplied as a plain variable or a secret, and as a JSON value or JSON text. The list SHALL hold password hashes, not passwords.

#### Scenario: Plain variable or secret
- **WHEN** the same device list is supplied once as a plain JSON variable and once as a secret containing JSON text
- **THEN** the same requests produce the same results

### Requirement: Fail closed on invalid configuration
The system SHALL reject every update when the device list or Cloudflare API token is missing, or when any part of the device list is invalid. Wildcard hostnames SHALL be invalid.

#### Scenario: Invalid device list
- **WHEN** the device list is not valid JSON, or one device has a malformed password hash
- **THEN** every update request receives `911` with HTTP status 500 and no DNS record is changed

#### Scenario: Wildcard hostname configured
- **WHEN** a device's list contains `*.example.com`
- **THEN** every update request receives `911` with HTTP status 500 and no DNS record is changed

#### Scenario: Missing API token
- **WHEN** no Cloudflare API token is configured
- **THEN** every update request receives `911` with HTTP status 500

### Requirement: Credential confidentiality
The system SHALL NOT include passwords, password hashes, authorization headers, the Cloudflare API token or full request URLs in its responses or in log messages it writes.

#### Scenario: Failed login
- **WHEN** a login fails
- **THEN** neither the response nor any log message written by the system contains the submitted password or the request URL

#### Scenario: Cloudflare API failure
- **WHEN** a Cloudflare API call fails
- **THEN** neither the response nor any log message written by the system contains the API token

### Requirement: Operational log messages
The system SHALL write a short log message for each hostname result, containing the device name, hostname and return code. It SHALL also write a message for each failed login, each rate-limited request and each request rejected because of invalid configuration.

#### Scenario: Successful update
- **WHEN** `home-router` updates `home.example.com` with result `good`
- **THEN** a log message contains `home-router`, `home.example.com`, `good` and the address the request came from

#### Scenario: Failed login
- **WHEN** a login fails
- **THEN** a log message reports a failed login and the address it came from, without the submitted device name or password

#### Scenario: Rate-limited request
- **WHEN** a request is refused because its address is over the rate limit
- **THEN** a log message reports the rate limit and the address

#### Scenario: Invalid configuration
- **WHEN** an update is rejected because the configuration is invalid
- **THEN** a log message reports a configuration error without any configured value
