import { Hono } from 'hono';
import { z } from 'zod';

import { rateLimitGeneral } from '../middleware/rate-limit.js';
import { getAoMonitor } from '../lib/ao-monitor.js';

const app = new Hono();

const querySchema = z.object({
  agentId: z.string().trim().max(200).optional(),
});

app.get('/api/ao-monitor', rateLimitGeneral, async (c) => {
  const parsed = querySchema.safeParse({
    agentId: c.req.query('agentId'),
  });
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message || 'invalid query' }, 400);
  }

  try {
    const payload = await getAoMonitor(parsed.data.agentId);
    return c.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ ok: false, error: message }, 502);
  }
});

export default app;
