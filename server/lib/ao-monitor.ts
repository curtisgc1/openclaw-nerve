import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { openVikingHealth } from './openviking.js';

const execFileAsync = promisify(execFile);

const DEFAULT_AO_BASE_URL = process.env.AO_MONITOR_BASE_URL || 'http://127.0.0.1:8090';
const DEFAULT_TRADES_DB_PATH = process.env.AO_MONITOR_TRADES_DB
  || '/Users/Shared/curtis/curtis-stack/trader-curtis/data/trades.db';
const AO_V2_STAGE_IDS = new Set(['ao-scout', 'ao-research', 'ao-backtest', 'ao-judge']);

export interface AoMonitorRuntimeStatus {
  key: string;
  runner: string;
  status: string;
}

interface AoWorkerHealth {
  status?: string;
  detail?: string;
}

export interface AoWorkerStatus {
  active?: boolean;
  age_minutes?: number;
  detail?: string;
  error?: string;
  health?: AoWorkerHealth;
  last_run?: string;
  runtime_status?: string;
}

export interface AoRecentFile {
  modified_at?: string;
  name?: string;
  path?: string;
  relative_path?: string;
  size_bytes?: number;
}

export interface AoDirectorySummary {
  json_count?: number;
  label?: string;
  path?: string;
  recent_files?: AoRecentFile[];
  relative_path?: string;
  root?: string;
}

export interface AoBookmarkSource {
  exists?: boolean;
  external_urls?: number;
  modified_at?: string;
  path?: string;
  root?: string;
  status_urls?: number;
}

interface AoTmuxPane {
  current_command?: string;
  pane_active?: boolean;
  pane_dead?: boolean;
  pane_index?: number;
  pane_pid?: number;
  pane_size?: string;
  pane_title?: string;
  tail?: string[];
  target?: string;
}

interface AoTmuxWindow {
  panes?: AoTmuxPane[];
  session_name?: string;
  window_active?: boolean;
  window_index?: number;
  window_name?: string;
  window_panes?: number;
}

export interface AoTmuxSession {
  session_name?: string;
  windows?: AoTmuxWindow[];
}

export interface AoTmuxSummary {
  expected_workers?: Record<string, boolean>;
  pane_count?: number;
  session_count?: number;
  sessions?: AoTmuxSession[];
}

export interface StrategyResearchStatus {
  as_of_utc?: string;
  counts?: Record<string, number>;
  latest_promotion?: Record<string, string>;
  overall?: string;
  research_run?: {
    age_minutes?: number;
    detail?: string;
    last_run?: string;
    status?: string;
  };
  tracker_run?: {
    age_minutes?: number;
    detail?: string;
    last_run?: string;
    status?: string;
  };
}

interface AoDashboardResponse {
  as_of_utc?: string;
  bookmark_sources?: AoBookmarkSource[];
  directories?: AoDirectorySummary[];
  legacy_prompt?: {
    script_path?: string;
    summary?: string;
  };
  logs?: Record<string, { path?: string; tail?: string[] }>;
  source_config?: {
    analysis_enabled?: boolean;
    analysis_providers?: string[];
    arxiv_mcp_queries?: Array<Record<string, unknown>>;
    brave_queries?: Array<Record<string, unknown>>;
    github_mcp_queries?: Array<Record<string, unknown>>;
    x_accounts?: Array<Record<string, unknown>>;
    x_topics?: Array<Record<string, unknown>>;
  };
  strategy_research_status?: StrategyResearchStatus;
  tmux?: AoTmuxSummary;
  workers?: Record<string, AoWorkerStatus>;
}

interface JsonFetchResult<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return response.json() as Promise<T>;
}

async function safeFetchJson<T>(url: string): Promise<JsonFetchResult<T>> {
  try {
    const data = await fetchJson<T>(url);
    return { ok: true, data, error: null };
  } catch (error) {
    return {
      ok: false,
      data: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function parseStatusRunner(key: string): string {
  const match = /^run:(.+):status$/.exec(key.trim());
  return match?.[1] || key;
}

async function loadRuntimeStatuses(limit = 24) {
  const sql = [
    "select key, value",
    'from pipeline_runtime_state',
    "where key like 'run:%:status'",
    'order by updated_at desc',
    `limit ${Math.max(1, Math.min(limit, 100))};`,
  ].join(' ');

  try {
    const { stdout } = await execFileAsync(
      'sqlite3',
      [DEFAULT_TRADES_DB_PATH, sql],
      { timeout: 5_000, maxBuffer: 256 * 1024 },
    );

    const statuses: AoMonitorRuntimeStatus[] = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [key, status] = line.split('|', 2);
        return {
          key,
          runner: parseStatusRunner(key),
          status: status || 'unknown',
        };
      });

    const counts = statuses.reduce<Record<string, number>>((acc, item) => {
      const key = item.status || 'unknown';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    return {
      dbPath: DEFAULT_TRADES_DB_PATH,
      statuses,
      counts,
      error: null as string | null,
    };
  } catch (error) {
    return {
      dbPath: DEFAULT_TRADES_DB_PATH,
      statuses: [] as AoMonitorRuntimeStatus[],
      counts: {} as Record<string, number>,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function loadFallbackTmux() {
  try {
    const { stdout } = await execFileAsync(
      'tmux',
      ['list-sessions', '-F', '#{session_name}\t#{session_windows}\t#{session_attached}'],
      { timeout: 4_000, maxBuffer: 256 * 1024 },
    );

    const names = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name] = line.split('\t', 3);
        return name;
      });

    const sessions: AoTmuxSession[] = [];
    for (const name of names) {
      let tail: string[] = [];
      try {
        const pane = await execFileAsync(
          'tmux',
          ['capture-pane', '-p', '-t', `${name}:0.0`],
          { timeout: 4_000, maxBuffer: 256 * 1024 },
        );
        tail = pane.stdout.split('\n').slice(-20).filter(Boolean);
      } catch {
        // Best-effort fallback.
      }

      sessions.push({
        session_name: name,
        windows: [{
          session_name: name,
          window_index: 0,
          window_name: 'fallback',
          window_panes: 1,
          panes: [{
            pane_index: 0,
            pane_title: name,
            tail,
            target: `${name}:0.0`,
          }],
        }],
      });
    }

    return {
      expected_workers: {},
      pane_count: sessions.length,
      session_count: sessions.length,
      sessions,
    } satisfies AoTmuxSummary;
  } catch {
    return {
      expected_workers: {},
      pane_count: 0,
      session_count: 0,
      sessions: [],
    } satisfies AoTmuxSummary;
  }
}

export async function getAoMonitor(agentId?: string) {
  const [dashboardResult, strategyResult, runtime, fallbackTmux, vikingResult] = await Promise.all([
    safeFetchJson<AoDashboardResponse>(`${DEFAULT_AO_BASE_URL}/api/ao-dashboard`),
    safeFetchJson<StrategyResearchStatus>(`${DEFAULT_AO_BASE_URL}/api/strategy-research-status`),
    loadRuntimeStatuses(),
    loadFallbackTmux(),
    openVikingHealth(agentId)
      .then(({ resolved, result }) => ({ ok: true, resolved, result, error: null as string | null }))
      .catch((error) => ({
        ok: false,
        resolved: null,
        result: null,
        error: error instanceof Error ? error.message : String(error),
      })),
  ]);

  const dashboard = dashboardResult.data;
  const strategyResearchStatus = strategyResult.data || dashboard?.strategy_research_status || null;
  const tmux = dashboard?.tmux || fallbackTmux;
  const expectedWorkers = AO_V2_STAGE_IDS.has(agentId || '')
    ? []
    : Object.keys(tmux.expected_workers || {});
  const sessionNames = new Set((tmux.sessions || []).map((session) => session.session_name).filter(Boolean));
  const missingExpectedWorkers = expectedWorkers.filter((name) => !sessionNames.has(name));

  return {
    ok: true,
    asOfUtc: new Date().toISOString(),
    agentId: agentId || 'main',
    aoApi: {
      baseUrl: DEFAULT_AO_BASE_URL,
      reachable: dashboardResult.ok,
      error: dashboardResult.error,
    },
    bookmarkSources: dashboard?.bookmark_sources || [],
    directories: dashboard?.directories || [],
    legacyPrompt: dashboard?.legacy_prompt || null,
    logs: dashboard?.logs || {},
    sourceConfig: dashboard?.source_config || null,
    workers: dashboard?.workers || {},
    strategyResearchStatus,
    tmux: {
      ...tmux,
      missingExpectedWorkers,
    },
    runtime,
    openViking: {
      configured: Boolean(vikingResult.ok && vikingResult.resolved?.enabled),
      baseUrl: vikingResult.resolved?.baseUrl || null,
      mode: vikingResult.resolved?.mode || null,
      healthy: Boolean(vikingResult.ok),
      error: vikingResult.error,
      status: vikingResult.result,
    },
    summary: {
      overall: strategyResearchStatus?.overall || (dashboardResult.ok ? 'good' : 'degraded'),
      tmuxSessions: tmux.session_count || 0,
      tmuxPanes: tmux.pane_count || 0,
      missingExpectedWorkers: missingExpectedWorkers.length,
      runtimeRed: runtime.counts.red || 0,
      runtimeOk: runtime.counts.ok || 0,
      blockedStrategies: strategyResearchStatus?.counts?.jobs_blocked || 0,
      promotedActive: strategyResearchStatus?.counts?.promoted_active || 0,
    },
  };
}
