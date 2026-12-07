# FormMitra anonymous AI trial configuration

The AI reader now requires a persistent Upstash Redis counter and an access-key allowlist.

Set these environment variables in the Vercel project for **Production, Preview, and Development**:

- `UPSTASH_REDIS_REST_URL`: Upstash Redis REST URL.
- `UPSTASH_REDIS_REST_TOKEN`: Upstash Redis REST token (server-side only).
- `FM_PRO_ACCESS_KEYS`: comma-separated Pro access keys issued by the operator.

Do not prefix secrets with `VITE_` and do not commit their values.

Each browser/extension installation automatically receives an anonymous UUID. The same UUID is sent to both AI document-reading endpoints. The shared Redis key allows 10 successful reservations total across those endpoints. Failed provider calls release their reservation. After the trial, the client asks for a Pro access key; a valid key bypasses the free-scan counter.

The website and extension use separate browser storage origins, so their anonymous IDs are independent unless the user manually uses the same browser origin. This avoids registration and does not claim cross-device identity.

Until Redis is configured, the existing AI request flow remains available and the legacy in-memory rate limits continue to apply; the 10-scan trial is not enforced yet. Add both Redis values to Vercel to activate persistent trial enforcement. Local/offline processing remains available either way.
