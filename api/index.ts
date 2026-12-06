// Vercel serverless entry: the Express app handles every /api/* request (see vercel.json).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/server/app.ts';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  // vercel.json rewrites /api/<path> to /api?path=<path>. Restore the original path if the
  // platform passes the rewritten URL, so Express routes such as /api/guides/:id match.
  const u = new URL(req.url || '/', 'http://localhost');
  if ((u.pathname === '/api' || u.pathname === '/api/') && u.searchParams.has('path')) {
    const p = u.searchParams.get('path') || '';
    u.searchParams.delete('path');
    const rest = u.searchParams.toString();
    req.url = `/api/${p}${rest ? `?${rest}` : ''}`;
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
