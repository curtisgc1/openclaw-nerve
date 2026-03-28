import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export type OpenVikingScope = 'user' | 'agent' | 'both';

export interface OpenVikingResolvedConfig {
  enabled: boolean;
  mode: string;
  baseUrl: string;
  apiKey: string;
  targetUri: string;
}

export interface OpenVikingSearchItem {
  uri: string;
  level?: number;
  abstract?: string;
  overview?: string;
  category?: string;
  score?: number;
  match_reason?: string;
  scope?: 'user' | 'agent';
}

export interface OpenVikingRecentItem {
  uri: string;
  name: string;
  modTime?: string;
  size?: number;
  scope: 'user' | 'agent';
  group: string;
}

interface OpenClawConfigShape {
  plugins?: {
    entries?: {
      openviking?: {
        enabled?: boolean;
        config?: {
          mode?: string;
          baseUrl?: string;
          apiKey?: string;
          targetUri?: string;
        };
      };
    };
  };
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:1933';
const DEFAULT_TARGET_URI = 'viking://user/memories';

function getOpenClawConfigPath(): string {
  return process.env.OPENCLAW_CONFIG_PATH
    || path.join(process.env.HOME || os.homedir(), '.openclaw', 'openclaw.json');
}

function md5Short(input: string): string {
  return crypto.createHash('md5').update(input).digest('hex').slice(0, 12);
}

export async function resolveOpenVikingConfig(): Promise<OpenVikingResolvedConfig> {
  const baseConfig: OpenVikingResolvedConfig = {
    enabled: false,
    mode: 'remote',
    baseUrl: process.env.OPENVIKING_BASE_URL || process.env.OPENVIKING_URL || DEFAULT_BASE_URL,
    apiKey: process.env.OPENVIKING_API_KEY || '',
    targetUri: process.env.OPENVIKING_TARGET_URI || DEFAULT_TARGET_URI,
  };

  try {
    const raw = await fs.readFile(getOpenClawConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as OpenClawConfigShape;
    const plugin = parsed.plugins?.entries?.openviking;
    const pluginCfg = plugin?.config;
    return {
      enabled: plugin?.enabled !== false,
      mode: pluginCfg?.mode || baseConfig.mode,
      baseUrl: pluginCfg?.baseUrl || baseConfig.baseUrl,
      apiKey: pluginCfg?.apiKey || baseConfig.apiKey,
      targetUri: pluginCfg?.targetUri || baseConfig.targetUri,
    };
  } catch {
    return baseConfig;
  }
}

async function openVikingRequest<T>(
  resolved: OpenVikingResolvedConfig,
  requestPath: string,
  init: RequestInit = {},
  agentId?: string,
): Promise<T> {
  const headers = new Headers(init.headers ?? {});
  if (resolved.apiKey) headers.set('X-API-Key', resolved.apiKey);
  if (agentId) headers.set('X-OpenViking-Agent', agentId);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${resolved.baseUrl}${requestPath}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(10_000),
  });

  const payload = await response.json().catch(() => ({})) as {
    status?: string;
    result?: T;
    error?: { code?: string; message?: string };
  };

  if (!response.ok || payload.status === 'error') {
    const code = payload.error?.code ? ` [${payload.error.code}]` : '';
    const message = payload.error?.message || `HTTP ${response.status}`;
    throw new Error(`OpenViking request failed${code}: ${message}`);
  }

  return (payload.result ?? payload) as T;
}

interface OpenVikingFsEntry {
  isDir?: boolean;
  modTime?: string;
  mode?: number;
  name?: string;
  size?: number;
  uri?: string;
}

function buildTargetUri(scope: Exclude<OpenVikingScope, 'both'>): string {
  return scope === 'agent' ? 'viking://agent/memories' : 'viking://user/memories';
}

export async function openVikingHealth(agentId?: string) {
  const resolved = await resolveOpenVikingConfig();
  const result = await openVikingRequest<Record<string, unknown>>(resolved, '/health', {}, agentId);
  return { resolved, result };
}

async function openVikingLs(
  resolved: OpenVikingResolvedConfig,
  uri: string,
  agentId?: string,
): Promise<OpenVikingFsEntry[]> {
  return openVikingRequest<OpenVikingFsEntry[]>(
    resolved,
    `/api/v1/fs/ls?uri=${encodeURIComponent(uri)}&output=original`,
    {},
    agentId,
  );
}

async function getRuntimeUserId(resolved: OpenVikingResolvedConfig, agentId?: string): Promise<string> {
  try {
    const status = await openVikingRequest<{ user?: unknown }>(
      resolved,
      '/api/v1/system/status',
      {},
      agentId,
    );
    return typeof status.user === 'string' && status.user.trim() ? status.user.trim() : 'default';
  } catch {
    return 'default';
  }
}

export async function openVikingSearch(
  query: string,
  options: { limit: number; scope: OpenVikingScope; agentId?: string },
) {
  const resolved = await resolveOpenVikingConfig();
  const limit = Math.max(1, Math.min(options.limit, 20));
  const scopes: Array<'user' | 'agent'> = options.scope === 'both' ? ['user', 'agent'] : [options.scope];

  const settled = await Promise.allSettled(
    scopes.map(async (scope) => {
      const body = {
        query,
        target_uri: buildTargetUri(scope),
        limit,
      };
      const result = await openVikingRequest<{ memories?: OpenVikingSearchItem[]; total?: number }>(
        resolved,
        '/api/v1/search/find',
        { method: 'POST', body: JSON.stringify(body) },
        options.agentId,
      );
      return {
        scope,
        memories: (result.memories || []).map((item) => ({ ...item, scope })),
        total: result.total || 0,
      };
    }),
  );

  const memories = settled.flatMap((entry) => (
    entry.status === 'fulfilled' ? entry.value.memories : []
  ));

  const deduped = memories.filter((item, index, all) => (
    all.findIndex((other) => other.uri === item.uri) === index
  ));

  deduped.sort((a, b) => (b.score || 0) - (a.score || 0));

  return {
    resolved,
    memories: deduped,
    total: deduped.length,
    sources: settled.map((entry, index) => ({
      scope: scopes[index],
      ok: entry.status === 'fulfilled',
      error: entry.status === 'rejected' ? String(entry.reason) : null,
    })),
  };
}

export async function openVikingRead(uri: string, agentId?: string) {
  const resolved = await resolveOpenVikingConfig();
  const content = await openVikingRequest<string>(
    resolved,
    `/api/v1/content/read?uri=${encodeURIComponent(uri)}`,
    {},
    agentId,
  );
  return { resolved, content };
}

export async function openVikingRecent(
  options: { limit: number; scope: OpenVikingScope; agentId?: string },
) {
  const resolved = await resolveOpenVikingConfig();
  const userId = await getRuntimeUserId(resolved, options.agentId);
  const limit = Math.max(1, Math.min(options.limit, 30));
  const scopes: Array<'user' | 'agent'> = options.scope === 'both' ? ['user', 'agent'] : [options.scope];
  const collected: OpenVikingRecentItem[] = [];

  for (const scope of scopes) {
    const rootUri = scope === 'user'
      ? `viking://user/${userId}/memories`
      : options.agentId
        ? `viking://agent/${md5Short(`${userId}:${options.agentId}`)}/memories`
        : null;
    if (!rootUri) continue;

    try {
      const rootEntries = await openVikingLs(resolved, rootUri, options.agentId);
      for (const entry of rootEntries) {
        const name = entry.name?.trim();
        const uri = entry.uri?.trim();
        if (!name || !uri) continue;
        if (entry.isDir) {
          const childEntries = await openVikingLs(resolved, uri, options.agentId);
          for (const child of childEntries) {
            if (child.isDir || !child.uri || !child.name) continue;
            collected.push({
              uri: child.uri,
              name: child.name,
              modTime: child.modTime,
              size: child.size,
              scope,
              group: name,
            });
          }
        } else {
          collected.push({
            uri,
            name,
            modTime: entry.modTime,
            size: entry.size,
            scope,
            group: 'root',
          });
        }
      }
    } catch {
      // best-effort browse; leave sparse/empty scopes silent
    }
  }

  collected.sort((a, b) => {
    const aTs = a.modTime ? Date.parse(a.modTime) : 0;
    const bTs = b.modTime ? Date.parse(b.modTime) : 0;
    return bTs - aTs;
  });

  return {
    resolved,
    memories: collected.slice(0, limit),
    total: collected.length,
    userId,
  };
}
