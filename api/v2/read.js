import { handleReadV2 } from '../../server/ai-router/index.mjs';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  return handleReadV2(req, res);
}
