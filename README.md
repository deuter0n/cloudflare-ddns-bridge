# cloudflare-ddns-bridge

A small Cloudflare Worker that lets routers with only DynDNS support, such as TP-Link Omada and UniFi gateways, update DNS records hosted on Cloudflare.

```
router --(DynDNS request over HTTPS)--> Worker --(Cloudflare API)--> DNS record
```

- **Scoped:** each router has its own login and can update only the hostnames you list for it.
- **Safe by default:** the Cloudflare API token never leaves the Worker, plain HTTP is refused, and records are never created or deleted.
- **Lightweight:** one Worker, with no database and no runtime dependencies.

## Setup

You need a domain on Cloudflare and Node.js 22 or later.

### 1. Create the DNS records

In the Cloudflare dashboard, add an `A` record for each hostname you want to keep updated. Any IPv4 address works as a starting value. Add an `AAAA` record only if your router reports IPv6. The Worker changes only the address, so the proxy status, TTL and comments you choose are kept.

### 2. Create an API token

Create a custom Cloudflare API token with these permissions:

| Permission | Why |
|---|---|
| Zone → Zone → Read | Find the zone a hostname belongs to |
| Zone → DNS → Edit | Read and update its records |

In the token editor, both are under **DNS & Zones**: tick **Read** for **Zone**, and **Read** and **Edit** for **DNS**. **DNS Settings** and **Zone Settings** are different permissions and do not work here.

Include only the zones you need. Do not restrict the token by client IP address, because requests come from Cloudflare rather than your router.

### 3. Download and deploy

```bash
git clone https://github.com/deuter0n/cloudflare-ddns-bridge.git
cd cloudflare-ddns-bridge
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put CLOUDFLARE_API_TOKEN
```

If `npm install` fails with `Cannot read properties of null`, your npm is too old. Use `npx npm@11 install`.

The Worker rejects every update until the next step is done.

### 4. Add your routers

Generate a password for each router, and its hash:

```bash
PASSWORD=$(openssl rand -hex 16)
echo "Password: $PASSWORD"
echo "Hash:     sha256:$(printf '%s' "$PASSWORD" | sha256sum | cut -d' ' -f1)"
```

On macOS, replace `sha256sum` with `shasum -a 256`. Always generate the password. A password you make up could be guessed from its hash.

In the dashboard, open **Workers & Pages → cloudflare-ddns-bridge → Settings → Variables and Secrets**. Add a variable named `DEVICES` of type **JSON**, then deploy the change:

```json
{
  "home-router": {
    "passwordHash": "sha256:<hash from above>",
    "hostnames": ["home.example.com"]
  }
}
```

Hostnames must match exactly, and wildcards are not allowed. See [devices.example.json](devices.example.json) for several routers. If any entry is invalid, **all** updates are rejected until you fix it.

- **Revoke a router:** delete its entry and deploy the change.
- **Change a password:** replace its `passwordHash` and deploy the change.
- **Hide the list:** `DEVICES` holds hashes rather than passwords, but anyone with access to the Worker's settings can read it. To hide it, store the same JSON as a secret with `npx wrangler secret put DEVICES`. You cannot view a secret later, so keep your own copy.

### 5. Test it

Replace the address with your Worker's. `curl` asks for the router's password:

```bash
curl --user home-router "https://cloudflare-ddns-bridge.<your-subdomain>.workers.dev/nic/update?hostname=home.example.com"
```

The reply should be `good` or `nochg`, followed by your public IP address.

### 6. Configure the router

**TP-Link Omada:** add a Dynamic DNS entry, choose **Custom** as the service provider, and use this update URL. Keep the bracketed words as they are, because Omada fills them in:

```text
https://[USERNAME]:[PASSWORD]@cloudflare-ddns-bridge.<your-subdomain>.workers.dev/nic/update?hostname=[DOMAIN]&myip=[IP]
```

| Omada field | Value |
|---|---|
| Username | The device name, such as `home-router` |
| Password | The generated password, not its hash |
| Domain name | `home.example.com` |

**UniFi:** open **Settings → Internet**, select the WAN, and add a Dynamic DNS entry with these values. Tested on a UDM Pro:

| UniFi field | Value |
|---|---|
| Service | `custom` |
| Hostname | `home.example.com` |
| Username | The device name, such as `home-router` |
| Password | The generated password, not its hash |
| Server | See below |

```text
cloudflare-ddns-bridge.<your-subdomain>.workers.dev/nic/update?hostname=%h&myip=%i
```

Leave out `https://`, because UniFi adds it. Keep `%h` and `%i` as they are, because UniFi fills them in.

Newer UniFi versions can also update Cloudflare directly. This Worker is still useful if you want:

- one log of updates from all your routers, including why an update failed
- no Cloudflare API token stored on the router, and each router limited to its own hostnames

**Other routers:** use the Worker's address as the server, `/nic/update` as the path, and the same login.

Always use HTTPS. The Worker refuses `http://`, but by then the router has already sent its password unencrypted. If that happens, replace the password.

### 7. Use your own domain (optional)

In the Worker's **Settings → Domains & Routes**, add a **Custom domain** such as `ddns.example.com`. Choose a name that has no DNS record yet. Then use it in place of the `workers.dev` address.

- To use only your own domain, turn off the `workers.dev` address there and add `"workers_dev": false` to `wrangler.jsonc`. Otherwise, the next deployment can turn it back on.
- Your domain's security settings apply to the router too. If it is blocked, look under **Security → Events**.
- Expect bots to scan a new address within seconds. The Worker answers them with `Not found`.

## Requests

`GET /nic/update` with a login. See [Login methods](#login-methods).

| Parameter | Meaning |
|---|---|
| `hostname` | Required. Up to 10 hostnames, separated by commas |
| `myip` | Optional. An IPv4 address, an IPv6 address, or both separated by a comma |
| `username`, `password` | The login, for routers that cannot send Basic authentication |

If `myip` holds no public address, the Worker uses the address the request came from.

### Replies

There is one line per hostname, in the order requested.

| Reply | Meaning | What to do |
|---|---|---|
| `good <ip>` | Updated | Nothing |
| `nochg <ip>` | Already correct | Nothing |
| `badauth` | Wrong login | Check the device name and password |
| `nohost` | Not allowed for this router, or it has no matching DNS record | The log says which. If it says `no zone visible to the API token`, check the token's permissions and zones |
| `notfqdn` | Hostname missing or incomplete | Use a full name such as `home.example.com` |
| `numhost` | More than 10 hostnames, or several `A` or `AAAA` records for one name | Send fewer, or delete the duplicate records |
| `dnserr` | A Cloudflare API call failed | Check the logs and the API token |
| `911` | The Worker's configuration is invalid, or there is no public address to use | Check the logs, `DEVICES` and `CLOUDFLARE_API_TOKEN` |
| `911` with status 429 | Too many requests | Wait a minute, and check for a router or script that updates too often |
| `badagent` | The request was not a `GET` | Check the router's settings |

Some routers stop trying after an error. Once you fix the cause, save the router's DDNS entry again to trigger an update.

## Logs

Open the Worker in the dashboard and select **Logs**, or run `npx wrangler tail`. Each result is a short message:

```text
home-router home.example.com good 8.8.8.8 from 8.8.8.8
home-router other.example.com nohost (not allowed for this device) from 8.8.8.8
login failed from 1.1.1.1
rate limited from 1.1.1.1
```

The address after `from` is where the request came from. The one after `good` or `nochg` is the address in the DNS record.

These messages are saved for a few days, and Cloudflare attaches the request URL to each one. With Basic authentication the URL holds the hostname and IP address, but not the password. **If a router sends its login in the URL, the password is saved too**, so turn saved logs off.

The settings are in `wrangler.jsonc`. Change them there, because a deployment can replace changes made in the dashboard:

| Setting | Default | Effect |
|---|---|---|
| `observability.enabled` | `true` | Saves log history, including request URLs. Set to `false` if a router sends its login in the URL |
| `observability.logs.invocation_logs` | `false` | Also saves an entry for every request, including a wrong path or plain HTTP. Useful when a new router does not seem to connect, but bots scanning your address will appear too |

Live logs always show full request details, including the URL.

## Login methods

The Worker accepts a router's login in two ways, with nothing to turn on:

1. **Basic authentication.** Use this whenever the router supports it.
2. **In the URL**, for routers that cannot send Basic authentication:

```text
https://<worker address>/nic/update?username=[USERNAME]&password=[PASSWORD]&hostname=[DOMAIN]&myip=[IP]
```

If a request has both, only Basic authentication is used. If that login is wrong, the request is refused, even if the one in the URL is correct.

Cloudflare saves the URL with every log message. Before using a login in the URL, set `observability.enabled` to `false` in `wrangler.jsonc` and run `npx wrangler deploy`. Live logs still show the URL, so do not share them.

## Rate limit

To change the limit, add a variable named `RATE_LIMIT` in the dashboard, next to `DEVICES`:

| `RATE_LIMIT` | Effect |
|---|---|
| Not set | 10 requests per minute |
| `1` to `1000` | That many requests per minute |
| `0` | No limit |

The limit applies separately to each IP address, so someone guessing passwords from another connection cannot lock your router out. If the value is invalid, the Worker uses 10 and logs a warning.

Cloudflare updates the counts in the background and keeps them per location, so the limit is loose: a quick burst can go well past it before requests are refused.

There is no fixed lockout. After stopping for about a minute, an address can send normally again. If it keeps retrying, most requests are refused, but one gets through every few seconds.

## Limits

- If your internet provider uses shared addresses (CGNAT), the DNS record will update but incoming connections still cannot reach you.
- Each IP address can make about 10 requests to `/nic/update` per minute. See [Rate limit](#rate-limit).
- Refused requests still count toward your daily Workers requests. With a custom domain, you can add Cloudflare security rules to block them earlier.

## Development

```bash
npm run check
```

This runs type checking, the tests and a deployment dry run. To try the Worker locally, put `CLOUDFLARE_API_TOKEN` and `DEVICES` in a `.dev.vars` file, which Git ignores, and serve it over HTTPS:

```bash
npm run dev
```

Then use `curl --insecure` with `https://localhost:8787`. Include a public `myip`, because your local address is not public.

## License

[MIT](LICENSE)
