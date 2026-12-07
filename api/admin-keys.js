// Vercel serverless endpoint: POST /api/admin-keys (protected by FM_ADMIN_SECRET).
import { handleAdminKeys } from '../server/ai-access.mjs';
import { allowedOrigins } from '../server/ai-rotation.mjs';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const out = await handleAdminKeys(
    { method: req.method, origin: req.headers.origin, ip, headers: req.headers, body: req.body },
    process.env,
    fetch,
    allowedOrigins
  );
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
  res.status(out.status);
  if (out.json == null) return res.end();
  return res.json(out.json);
}
