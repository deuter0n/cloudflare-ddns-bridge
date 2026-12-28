# AGENTS.md

Rules for changing this project. See `README.md` for what it does and how to set it up.

## Checks

Use Node 22 or later. Run `npm run check` before every commit: it runs type checking, the tests and a deployment dry run.

## Rules

- Never log passwords, password hashes, API tokens, `Authorization` headers or request URLs.
- Never create or delete DNS records. Only update the address of an existing one, and keep its other settings.
- Reject every update if `CLOUDFLARE_API_TOKEN` or `DEVICES` is missing or invalid.
- Check the login and the hostname list before calling the Cloudflare API.
- Add no runtime dependencies, databases or other storage.
- Use only example names and addresses, such as `home.example.com`, in code, tests and documents.

## Easy mistakes

- The rate limit capacity in `wrangler.jsonc` (`60000`) must match `CAPACITY` in `src/ratelimit.ts`.
- Keep `keep_vars` on. Without it, a deployment removes `DEVICES` set in the dashboard.
- Changing `name` in `wrangler.jsonc` creates a second Worker without the existing settings.
- Do not deploy unless asked. Routers depend on the live Worker.

## Specs

`openspec/specs` describes the intended behavior. When behavior changes, update the specs, the tests and `README.md` with it. Leave `openspec/changes/archive` as it is, because it is a historical record.
