import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  FolderKanban,
  GitBranch,
  RefreshCw,
  ServerCog,
  ShieldCheck,
  SquareTerminal,
} from 'lucide-react';

type WorkerMap = Record<string, {
  active?: boolean;
  age_minutes?: number;
  detail?: string;
  error?: string;
  health?: { status?: string; detail?: string };
  last_run?: string;
  runtime_status?: string;
}>;

interface AOMonitorPayload {
  ok: boolean;
  asOfUtc?: string;
  agentId?: string;
  aoApi?: {
    baseUrl?: string;
    reachable?: boolean;
    error?: string | null;
  };
  bookmarkSources?: Array<{
    exists?: boolean;
    external_urls?: number;
    modified_at?: string;
    path?: string;
    root?: string;
    status_urls?: number;
  }>;
  directories?: Array<{
    json_count?: number;
    label?: string;
    path?: string;
    recent_files?: Array<{
      modified_at?: string;
      name?: string;
      relative_path?: string;
      size_bytes?: number;
    }>;
  }>;
  legacyPrompt?: {
    script_path?: string;
    summary?: string;
  } | null;
  logs?: Record<string, { path?: string; tail?: string[] }>;
  sourceConfig?: {
    analysis_enabled?: boolean;
    analysis_providers?: string[];
    arxiv_mcp_queries?: unknown[];
    brave_queries?: unknown[];
    github_mcp_queries?: unknown[];
    x_accounts?: unknown[];
    x_topics?: unknown[];
  } | null;
  workers?: WorkerMap;
  strategyResearchStatus?: {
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
  } | null;
  tmux?: {
    expected_workers?: Record<string, boolean>;
    missingExpectedWorkers?: string[];
    pane_count?: number;
    session_count?: number;
    sessions?: Array<{
      session_name?: string;
      windows?: Array<{
        window_name?: string;
        panes?: Array<{
          pane_title?: string;
          tail?: string[];
          target?: string;
        }>;
      }>;
    }>;
  };
  runtime?: {
    counts?: Record<string, number>;
    dbPath?: string;
    error?: string | null;
    statuses?: Array<{
      key: string;
      runner: string;
      status: string;
    }>;
  };
  openViking?: {
    configured?: boolean;
    baseUrl?: string | null;
    mode?: string | null;
    healthy?: boolean;
    error?: string | null;
  };
  summary?: {
    overall?: string;
    tmuxSessions?: number;
    tmuxPanes?: number;
    missingExpectedWorkers?: number;
    runtimeRed?: number;
    runtimeOk?: number;
    blockedStrategies?: number;
    promotedActive?: number;
  };
  error?: string;
}

interface AOMonitorTabProps {
  agentId: string;
  compact?: boolean;
}

function toneClass(state: string | undefined): string {
  switch ((state || '').toLowerCase()) {
    case 'green':
    case 'ok':
      return 'text-green-400 border-green-500/30 bg-green-500/10';
    case 'red':
    case 'error':
      return 'text-destructive border-destructive/30 bg-destructive/10';
    case 'yellow':
    case 'warning':
      return 'text-yellow-300 border-yellow-500/30 bg-yellow-500/10';
    default:
      return 'text-muted-foreground border-border/40 bg-background/30';
  }
}

function prettyWhen(value?: string): string {
  if (!value) return 'n/a';
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return value;
  return new Date(timestamp).toLocaleString();
}

function prettyAge(minutes?: number): string {
  if (typeof minutes !== 'number' || Number.isNaN(minutes)) return 'n/a';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${minutes.toFixed(1)}m`;
  return `${(minutes / 60).toFixed(1)}h`;
}

function MetricCard({
  label,
  value,
  tone = 'default',
  sublabel,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  tone?: string;
  sublabel?: string;
  icon: typeof Bot;
}) {
  return (
    <div className={`rounded-lg border px-3 py-3 ${toneClass(tone)}`}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[0.68rem] uppercase tracking-[0.14em] opacity-75">{label}</div>
          <div className="mt-1 text-lg font-semibold text-foreground">{value}</div>
          {sublabel ? <div className="mt-1 text-[0.74rem] text-muted-foreground">{sublabel}</div> : null}
        </div>
        <Icon size={18} className="shrink-0 opacity-75" />
      </div>
    </div>
  );
}

export function AOMonitorTab({ agentId, compact = false }: AOMonitorTabProps) {
  const [payload, setPayload] = useState<AOMonitorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!signal) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ agentId });
      const response = await fetch(`/api/ao-monitor?${params.toString()}`, { signal });
      const json = await response.json() as AOMonitorPayload;
      if (!response.ok || !json.ok) {
        throw new Error(json.error || 'Failed to load AO monitor');
      }
      setPayload(json);
    } catch (nextError) {
      if (signal?.aborted) return;
      setError(nextError instanceof Error ? nextError.message : String(nextError));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [agentId]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const interval = window.setInterval(() => {
      void refresh();
    }, 30_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [refresh]);

  const sortedWorkers = useMemo(() => {
    return Object.entries(payload?.workers || {}).sort((a, b) => a[0].localeCompare(b[0]));
  }, [payload?.workers]);

  const sortedSessions = useMemo(() => {
    const expected = new Set(Object.keys(payload?.tmux?.expected_workers || {}));
    return [...(payload?.tmux?.sessions || [])].sort((a, b) => {
      const aExpected = expected.has(a.session_name || '');
      const bExpected = expected.has(b.session_name || '');
      if (aExpected !== bExpected) return aExpected ? -1 : 1;
      return (a.session_name || '').localeCompare(b.session_name || '');
    });
  }, [payload?.tmux]);

  const strategyCounts = payload?.strategyResearchStatus?.counts || {};
  const latestPromotion = payload?.strategyResearchStatus?.latest_promotion || {};

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="border-b border-border/40 px-3 py-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">AO Monitor</div>
            <div className="text-xs text-muted-foreground">
              {loading && !payload ? 'Loading AO telemetry…' : `Watching tmux, trader runtime, strategy research, and OpenViking for ${agentId}`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1 rounded-md border border-border/50 px-2 py-1 text-[0.7rem] text-muted-foreground hover:text-foreground"
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-[0.68rem] text-muted-foreground">
          <span className={`rounded-full border px-2 py-1 ${toneClass(payload?.summary?.overall)}`}>
            overall: {payload?.summary?.overall || 'unknown'}
          </span>
          <span className={`rounded-full border px-2 py-1 ${payload?.aoApi?.reachable ? toneClass('ok') : toneClass('error')}`}>
            AO API: {payload?.aoApi?.reachable ? 'reachable' : 'offline'}
          </span>
          <span className={`rounded-full border px-2 py-1 ${payload?.openViking?.healthy ? toneClass('ok') : toneClass('error')}`}>
            Viking: {payload?.openViking?.healthy ? 'healthy' : 'degraded'}
          </span>
          <span className="rounded-full border border-border/50 px-2 py-1">
            updated: {prettyWhen(payload?.asOfUtc)}
          </span>
        </div>
      </div>

      {error ? (
        <div className="m-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="space-y-4 p-3">
        <section className="space-y-2">
          <div className="text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">System Pulse</div>
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-2 xl:grid-cols-4'}`}>
            <MetricCard
              label="Tmux Fleet"
              value={payload?.summary?.tmuxSessions ?? 0}
              sublabel={`${payload?.summary?.tmuxPanes ?? 0} panes live`}
              tone={payload?.summary?.missingExpectedWorkers ? 'warning' : 'ok'}
              icon={SquareTerminal}
            />
            <MetricCard
              label="Blocked Strategies"
              value={payload?.summary?.blockedStrategies ?? 0}
              sublabel={`${payload?.summary?.promotedActive ?? 0} promoted active`}
              tone={strategyCounts.jobs_blocked ? 'warning' : 'ok'}
              icon={FolderKanban}
            />
            <MetricCard
              label="Runtime Red"
              value={payload?.summary?.runtimeRed ?? 0}
              sublabel={`${payload?.summary?.runtimeOk ?? 0} runtime OK`}
              tone={payload?.summary?.runtimeRed ? 'error' : 'ok'}
              icon={ServerCog}
            />
            <MetricCard
              label="Missing Workers"
              value={payload?.summary?.missingExpectedWorkers ?? 0}
              sublabel={`${Object.keys(payload?.tmux?.expected_workers || {}).length} expected`}
              tone={payload?.summary?.missingExpectedWorkers ? 'warning' : 'ok'}
              icon={Bot}
            />
          </div>
        </section>

        <section className="space-y-2">
          <div className="text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">Worker Health</div>
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-2 xl:grid-cols-3'}`}>
            {sortedWorkers.map(([name, worker]) => (
              <div key={name} className={`rounded-lg border px-3 py-3 ${toneClass(worker.health?.status || worker.runtime_status)}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-foreground">{name}</div>
                  <span className="text-[0.68rem] uppercase tracking-[0.14em]">
                    {worker.health?.status || worker.runtime_status || 'idle'}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[0.74rem] text-muted-foreground">
                  <div>last run: {prettyWhen(worker.last_run)}</div>
                  <div>age: {prettyAge(worker.age_minutes)}</div>
                </div>
                {worker.detail ? (
                  <pre className="mt-2 overflow-x-auto rounded-md bg-background/50 p-2 text-[0.7rem] leading-5 text-muted-foreground whitespace-pre-wrap">
                    {worker.detail}
                  </pre>
                ) : null}
                {worker.error ? (
                  <div className="mt-2 text-[0.72rem] text-destructive">{worker.error}</div>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <div className="rounded-lg border border-border/50 px-3 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <GitBranch size={16} />
              Strategy Promotion
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[0.74rem] text-muted-foreground">
              <div>jobs: {strategyCounts.jobs_total ?? 0}</div>
              <div>strategy jobs: {strategyCounts.jobs_strategy ?? 0}</div>
              <div>backtests: {strategyCounts.backtests_total ?? 0}</div>
              <div>passed: {strategyCounts.backtests_passed ?? 0}</div>
            </div>
            {latestPromotion.strategy_id ? (
              <div className="mt-3 rounded-md border border-border/50 bg-background/40 p-3">
                <div className="text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">Latest Blocker</div>
                <div className="mt-1 text-sm font-medium text-foreground">{latestPromotion.strategy_id}</div>
                <div className="mt-1 text-[0.74rem] text-muted-foreground">
                  {latestPromotion.status || 'status unknown'} • {latestPromotion.reason || 'no reason'}
                </div>
                <div className="mt-2 text-[0.72rem] text-muted-foreground">
                  source: {latestPromotion.source_tag || 'n/a'}<br />
                  backtest: {latestPromotion.backtest_run_id || 'n/a'}<br />
                  created: {prettyWhen(latestPromotion.created_at)}
                </div>
              </div>
            ) : (
              <div className="mt-3 text-sm text-muted-foreground">No recent promotion event yet.</div>
            )}
          </div>

          <div className="rounded-lg border border-border/50 px-3 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldCheck size={16} />
              Inputs And Memory Plane
            </div>
            <div className="mt-2 space-y-2 text-[0.74rem] text-muted-foreground">
              <div>AO API: {payload?.aoApi?.baseUrl || 'n/a'}</div>
              <div>OpenViking: {payload?.openViking?.baseUrl || 'n/a'} ({payload?.openViking?.mode || 'n/a'})</div>
              <div>analysis: {payload?.sourceConfig?.analysis_enabled ? 'enabled' : 'disabled'}</div>
              <div>providers: {(payload?.sourceConfig?.analysis_providers || []).join(', ') || 'none'}</div>
              <div>x topics: {payload?.sourceConfig?.x_topics?.length || 0}</div>
              <div>x accounts: {payload?.sourceConfig?.x_accounts?.length || 0}</div>
              <div>github MCP queries: {payload?.sourceConfig?.github_mcp_queries?.length || 0}</div>
              <div>arXiv MCP queries: {payload?.sourceConfig?.arxiv_mcp_queries?.length || 0}</div>
            </div>
            {payload?.legacyPrompt ? (
              <div className="mt-3 rounded-md border border-border/50 bg-background/40 p-3 text-[0.72rem] text-muted-foreground">
                <div className="text-[0.68rem] uppercase tracking-[0.14em]">Legacy AO Intent</div>
                <div className="mt-1">{payload.legacyPrompt.summary || 'No summary'}</div>
                <div className="mt-1 break-all">{payload.legacyPrompt.script_path}</div>
              </div>
            ) : null}
          </div>
        </section>

        <section className="space-y-2">
          <div className="text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">Tmux Fleet</div>
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'}`}>
            {sortedSessions.map((session) => {
              const expected = Boolean(payload?.tmux?.expected_workers?.[session.session_name || '']);
              const panes = session.windows?.flatMap((window) => window.panes || []) || [];
              return (
                <div key={session.session_name} className={`rounded-lg border px-3 py-3 ${expected ? 'border-purple/40 bg-purple/5' : 'border-border/50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-foreground">{session.session_name || 'unnamed-session'}</div>
                    <span className={`rounded-full border px-2 py-0.5 text-[0.68rem] uppercase tracking-[0.14em] ${expected ? toneClass('ok') : toneClass('default')}`}>
                      {expected ? 'expected' : 'observed'}
                    </span>
                  </div>
                  {panes.map((pane) => (
                    <div key={pane.target || pane.pane_title} className="mt-3 rounded-md border border-border/40 bg-background/35 p-2">
                      <div className="flex items-center justify-between gap-2 text-[0.7rem] uppercase tracking-[0.12em] text-muted-foreground">
                        <span>{pane.pane_title || pane.target || 'pane'}</span>
                        <span>{pane.target || ''}</span>
                      </div>
                      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[0.72rem] leading-5 text-muted-foreground">
                        {(pane.tail || []).join('\n') || 'No pane output captured.'}
                      </pre>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          {(payload?.tmux?.missingExpectedWorkers || []).length > 0 ? (
            <div className="rounded-md border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[0.74rem] text-yellow-200">
              Missing expected AO workers: {(payload?.tmux?.missingExpectedWorkers || []).join(', ')}
            </div>
          ) : null}
        </section>

        <section className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <div className="rounded-lg border border-border/50 px-3 py-3">
            <div className="text-sm font-semibold text-foreground">Artifact Directories</div>
            <div className="mt-3 space-y-3">
              {(payload?.directories || []).map((directory) => (
                <div key={`${directory.label}-${directory.path}`} className="rounded-md border border-border/40 bg-background/35 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-medium text-foreground">{directory.label || 'directory'}</div>
                    <div className="text-[0.72rem] text-muted-foreground">{directory.json_count ?? 0} json</div>
                  </div>
                  <div className="mt-1 break-all text-[0.72rem] text-muted-foreground">{directory.path}</div>
                  {(directory.recent_files || []).length > 0 ? (
                    <div className="mt-2 space-y-1 text-[0.72rem] text-muted-foreground">
                      {directory.recent_files?.slice(0, 3).map((file) => (
                        <div key={`${directory.label}-${file.relative_path || file.name}`}>
                          {file.relative_path || file.name} • {prettyWhen(file.modified_at)}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-border/50 px-3 py-3">
            <div className="text-sm font-semibold text-foreground">Bookmark And Runtime Sources</div>
            <div className="mt-3 space-y-3">
              {(payload?.bookmarkSources || []).map((source) => (
                <div key={source.path} className={`rounded-md border p-3 ${source.exists ? toneClass('ok') : toneClass('warning')}`}>
                  <div className="text-sm font-medium text-foreground">{source.root || 'bookmark source'}</div>
                  <div className="mt-1 break-all text-[0.72rem] text-muted-foreground">{source.path}</div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[0.72rem] text-muted-foreground">
                    <div>status urls: {source.status_urls ?? 0}</div>
                    <div>external urls: {source.external_urls ?? 0}</div>
                    <div>exists: {source.exists ? 'yes' : 'no'}</div>
                    <div>updated: {prettyWhen(source.modified_at)}</div>
                  </div>
                </div>
              ))}
              <div className="rounded-md border border-border/40 bg-background/35 p-3">
                <div className="text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">Runtime DB</div>
                <div className="mt-1 break-all text-[0.72rem] text-muted-foreground">{payload?.runtime?.dbPath}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {Object.entries(payload?.runtime?.counts || {}).map(([status, count]) => (
                    <span key={status} className={`rounded-full border px-2 py-1 text-[0.68rem] ${toneClass(status)}`}>
                      {status}: {count}
                    </span>
                  ))}
                </div>
                <div className="mt-2 space-y-1 text-[0.72rem] text-muted-foreground">
                  {(payload?.runtime?.statuses || []).slice(0, 8).map((item) => (
                    <div key={item.key}>
                      {item.runner} • {item.status}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
