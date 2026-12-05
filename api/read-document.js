// Vercel serverless endpoint: POST /api/read-document  { images: [dataUrl, ...] }
// Uses the same rotating provider keys as /api/read-note (Vercel environment variables).
import { handleReadDocument } from '../server/ai-rotation.mjs';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const out = await handleReadDocument({ method: req.method, origin: req.headers.origin, ip, body: req.body });
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
  res.status(out.status);
  if (out.json == null) return res.end();
  return res.json(out.json);
}
