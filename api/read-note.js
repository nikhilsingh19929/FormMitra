// Vercel serverless endpoint: POST /api/read-note  { image: <base64 jpeg>, mime }
// Keys are read from this project's Vercel environment variables (see .env.example).
import { handleReadNote } from '../server/ai-rotation.mjs';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const out = await handleReadNote({ method: req.method, origin: req.headers.origin, ip, body: req.body });
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
  res.status(out.status);
  if (out.json == null) return res.end();
  return res.json(out.json);
}
