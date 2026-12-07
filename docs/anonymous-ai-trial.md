# FormMitra anonymous AI trial configuration

The AI reader now requires a persistent Upstash Redis counter and an access-key allowlist.

Set these environment variables in the Vercel project for **Production, Preview, and Development**:

- `UPSTASH_REDIS_REST_URL`: Upstash Redis REST URL.
- `UPSTASH_REDIS_REST_TOKEN`: Upstash Redis REST token (server-side only).
- `FM_PRO_ACCESS_KEYS`: comma-separated Pro access keys issued by the operator.

Do not prefix secrets with `VITE_` and do not commit their values.

Each browser/extension installation automatically receives an anonymous UUID. The same UUID is sent to both AI document-reading endpoints. The shared Redis key allows 10 successful reservations total across those endpoints. Failed provider calls release their reservation. After the trial, the client asks for a Pro access key; a valid key bypasses the free-scan counter.

The website and extension use separate browser storage origins, so their anonymous IDs are independent unless the user manually uses the same browser origin. This avoids registration and does not claim cross-device identity.

If Redis is not configured, AI requests fail closed with HTTP 503 rather than exposing provider credits. Local/offline processing remains available.
