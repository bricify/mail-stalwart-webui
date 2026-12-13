# Bricify mail operations UI

This is an independent AGPL-3.0-only implementation. No proprietary server schema,
SEL module or enterprise component is imported. New components use the existing
application surface, typography and theme variables. The trend chart is native
SVG with an accessible data table and adds no dependency.

## Navigation

- Management → Dashboard
- Management → Emails → All mail, Inbound history, Outbound history, Archive,
  followed by the existing queue and delivery tests
- Management → Observability → Logs, Alerts, Audit
- Settings → History & archive retention, Alert rules, Branding

The existing `CustomComponent/AllMail` URL is retained. The old `x:Branding`
singleton URL also renders the independent branding page.

## API and access

Requests use the existing authenticated `apiFetch` client with OAuth refresh and
cancellation. Operations reads require `impersonate` and `sysAccountQuery`, and
both are checked for navigation, direct routes and page queries. Config writes
and alert acknowledgement additionally require `sysSecurityUpdate`; branding
writes require `sysBrandingUpdate`. The server remains authoritative.

`/api/operations` is the API base. Collection pages consume
`{items,total,page,limit,coverageStart,truncated,collectionWarnings}`. Times are
Unix seconds. Local date controls are sent as RFC3339 instants; the before bound
is exclusive. Dashboard daily buckets are explicitly labelled UTC. Missing
resource metrics render as unavailable, not zero. Detailed trace coverage and
collection bounds are shown rather than hidden.

PUT configuration and branding return `{ok:true}`. The UI reads back canonical
configuration after successful PUT, instead of treating the acknowledgement as
configuration. The archive preview is plain text and escaped metadata. EML
exports use authenticated fetch, Blob and an attachment filename; they are not
unauthenticated browser links. Archive reads and exports are audited by the
server. Delivery history can be filtered to a queue or session's related events.

Retention changes apply to new records; existing records retain their original
expiry. Disabled capture is prominently shown on Archive. Alerts are in-app;
there is no external notification destination in this release. Relay acceptance
is not labelled final recipient delivery.

Brand images allow PNG/JPEG/WebP data URLs only, up to 256 KiB each. The server
validates decoding and dimensions (up to 4096 pixels each side). Footer/cookie
notices are bounded by UTF-8 bytes and rendered as plain text. Saving clears the
old local brand cache and refreshes public branding. The existing Logo, favicon,
theme and document-title consumers are reused, and the first WebUI sign-in page
also displays public footer/cookie notices. The colour preview reuses central
`.light` / `.dark` theme variables, so it remains correct when the application
itself uses the opposite theme.

## Validation

`npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` cover the UI.
Tests include encoded/cancellable API calls, authenticated downloads, canonical
readback after saves, permission gates, menu migration and idempotence, input
bounds and raster-image restrictions, and server rendering with actual response
shapes (disabled archive, incomplete metrics, safe text, read-only settings).
These checks do not replace browser integration against the running server.
