# Local synthetic mail optimization preview

This optional fixture serves the unchanged production `dist/` with synthetic local
OAuth, account, schema and operations responses. It is not a Stalwart server or
production acceptance. It never proxies a production API, reads a production token,
reads browser storage, sends email, looks up real DNS, or changes settings.

```sh
# Use a normal build without VITE_API_BASE_URL / VITE_ACCESS_TOKEN overrides.
npm run build
python3 -u tools/preview_mail_optimization.py --port 4179
```

Open `http://127.0.0.1:4179/`, enter a synthetic username such as
`operator@example.test`, choose Continue, and click **Open synthetic workspace** on
the clearly labelled local fixture authorization page. No password is needed.
The ordinary UI creates and consumes its own PKCE/state data through its normal
OAuth flow; no browser storage manipulation or production credential is involved.

The server binds only `127.0.0.1` and accepts its printed Host header. Local fake
OAuth authorization codes and tokens are ephemeral and valid only against this
fixture. The server never sends CORS headers and does not provide a proxy route.
Configuration writes, message sending and other unimplemented operations return
405/404. A restart invalidates synthetic tokens; sign in again normally.

Covered pages:

- Dashboard with 24-hour, 7-day and 30-day synthetic series and resource metrics.
- Outbound messages, per-recipient timeline, technical events and retained archives.
- Domain health with clearly synthetic key/policy examples, no real DNS check.
- In-app alert, audit and read-only settings examples.

The data uses `example.test` and documentation IPs. The public brand and footer
say **Synthetic preview** so screenshots cannot be confused with production.
`tools/` is not imported by Vite and is not included in the WebUI ZIP. No production
runtime flags, authentication bypass, fixture routes or dependencies are added.
Stop the Python process with Ctrl-C after local UI verification.
