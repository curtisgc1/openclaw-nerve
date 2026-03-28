/**
 * OpenViking API Routes
 *
 * GET /api/openviking/status                — Probe OpenViking health and expose active config
 * GET /api/openviking/search?query=...      — Search OpenViking memories
 * GET /api/openviking/read?uri=...          — Read one OpenViking memory/resource by URI
 */

import { Hono } from 'hono';
import { z } from 'zod';
import { rateLimitGeneral } from '../middleware/rate-limit.js';
import { openVikingHealth, openVikingRead, openVikingRecent, openVikingSearch } from '../lib/openviking.js';

const app = new Hono();

const searchSchema = z.object({
  query: z.string().trim().min(1, 'query is required').max(500, 'query too long'),
  limit: z.coerce.number().int().min(1).max(20).optional().default(8),
  scope: z.enum(['user', 'agent', 'both']).optional().default('both'),
  agentId: z.string().trim().max(200).optional(),
});

const readSchema = z.object({
  uri: z.string().trim().min(1, 'uri is required').max(1000, 'uri too long'),
  agentId: z.string().trim().max(200).optional(),
});

app.get('/api/openviking/status', rateLimitGeneral, async (c) => {
  try {
    const agentId = c.req.query('agentId')?.trim() || undefined;
    const { resolved, result } = await openVikingHealth(agentId);
    return c.json({
      ok: true,
      configured: resolved.enabled,
      mode: resolved.mode,
      baseUrl: resolved.baseUrl,
      targetUri: resolved.targetUri,
      status: result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 502);
  }
});

app.get('/api/openviking/search', rateLimitGeneral, async (c) => {
  const parsed = searchSchema.safeParse({
    query: c.req.query('query'),
    limit: c.req.query('limit'),
    scope: c.req.query('scope'),
    agentId: c.req.query('agentId'),
  });
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message || 'invalid search params' }, 400);
  }

  try {
    const { resolved, memories, total, sources } = await openVikingSearch(parsed.data.query, parsed.data);
    return c.json({
      ok: true,
      baseUrl: resolved.baseUrl,
      targetUri: resolved.targetUri,
      memories,
      total,
      sources,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 502);
  }
});

app.get('/api/openviking/recent', rateLimitGeneral, async (c) => {
  const parsed = searchSchema.safeParse({
    query: c.req.query('query') || 'recent',
    limit: c.req.query('limit'),
    scope: c.req.query('scope'),
    agentId: c.req.query('agentId'),
  });
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message || 'invalid recent params' }, 400);
  }

  try {
    const { resolved, memories, total, userId } = await openVikingRecent(parsed.data);
    return c.json({
      ok: true,
      baseUrl: resolved.baseUrl,
      targetUri: resolved.targetUri,
      userId,
      memories,
      total,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 502);
  }
});

app.get('/api/openviking/read', rateLimitGeneral, async (c) => {
  const parsed = readSchema.safeParse({
    uri: c.req.query('uri'),
    agentId: c.req.query('agentId'),
  });
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message || 'invalid read params' }, 400);
  }

  try {
    const { content, resolved } = await openVikingRead(parsed.data.uri, parsed.data.agentId);
    return c.json({
      ok: true,
      baseUrl: resolved.baseUrl,
      uri: parsed.data.uri,
      content,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 502);
  }
});

export default app;
