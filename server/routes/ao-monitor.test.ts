import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

describe('ao monitor routes', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  async function buildApp() {
    vi.doMock('../middleware/rate-limit.js', () => ({
      rateLimitGeneral: vi.fn((_c: unknown, next: () => Promise<void>) => next()),
    }));

    const mod = await import('./ao-monitor.js');
    const app = new Hono();
    app.route('/', mod.default);
    return app;
  }

  it('returns AO monitor payload', async () => {
    vi.doMock('../lib/ao-monitor.js', () => ({
      getAoMonitor: vi.fn().mockResolvedValue({
        ok: true,
        asOfUtc: '2026-03-28T16:00:00Z',
        agentId: 'swarm-social',
        summary: { overall: 'good', tmuxSessions: 6 },
      }),
    }));

    const app = await buildApp();
    const res = await app.request('/api/ao-monitor?agentId=swarm-social');

    expect(res.status).toBe(200);
    const json = await res.json() as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(json.agentId).toBe('swarm-social');
    expect((json.summary as Record<string, unknown>).tmuxSessions).toBe(6);
  });

  it('rejects invalid agent ids', async () => {
    vi.doMock('../lib/ao-monitor.js', () => ({
      getAoMonitor: vi.fn(),
    }));

    const app = await buildApp();
    const res = await app.request(`/api/ao-monitor?agentId=${'a'.repeat(201)}`);

    expect(res.status).toBe(400);
    const json = await res.json() as Record<string, unknown>;
    expect(json.ok).toBe(false);
  });
});
