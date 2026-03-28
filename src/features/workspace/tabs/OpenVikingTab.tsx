import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Search, ShieldCheck } from 'lucide-react';

type Scope = 'user' | 'agent' | 'both';

interface OpenVikingStatus {
  ok: boolean;
  configured?: boolean;
  mode?: string;
  baseUrl?: string;
  targetUri?: string;
  status?: Record<string, unknown>;
  error?: string;
}

interface OpenVikingMemory {
  uri: string;
  name?: string;
  modTime?: string;
  size?: number;
  group?: string;
  level?: number;
  abstract?: string;
  overview?: string;
  category?: string;
  score?: number;
  match_reason?: string;
  scope?: 'user' | 'agent';
}

interface SearchResponse {
  ok: boolean;
  memories?: OpenVikingMemory[];
  total?: number;
  userId?: string;
  error?: string;
}

interface ReadResponse {
  ok: boolean;
  content?: string;
  error?: string;
}

interface OpenVikingTabProps {
  agentId: string;
  compact?: boolean;
}

function scopeButtonClass(active: boolean): string {
  return active
    ? 'bg-purple/15 text-purple border-purple/30'
    : 'bg-background/40 text-muted-foreground border-border/50 hover:text-foreground';
}

export function OpenVikingTab({ agentId, compact = false }: OpenVikingTabProps) {
  const [status, setStatus] = useState<OpenVikingStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('both');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<OpenVikingMemory[]>([]);
  const [mode, setMode] = useState<'recent' | 'search'>('recent');

  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const [content, setContent] = useState<string>('');
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const params = new URLSearchParams({ agentId });
      const response = await fetch(`/api/openviking/status?${params.toString()}`);
      const payload = await response.json() as OpenVikingStatus;
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'Failed to load OpenViking status');
      }
      setStatus(payload);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setStatusLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const readMemory = useCallback(async (uri: string) => {
    setSelectedUri(uri);
    setContent('');
    setContentError(null);
    setContentLoading(true);
    try {
      const params = new URLSearchParams({ uri, agentId });
      const response = await fetch(`/api/openviking/read?${params.toString()}`);
      const payload = await response.json() as ReadResponse;
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'Failed to read OpenViking content');
      }
      setContent(payload.content || '');
    } catch (err) {
      setContentError(err instanceof Error ? err.message : String(err));
    } finally {
      setContentLoading(false);
    }
  }, [agentId]);

  const runSearch = useCallback(async (nextQuery?: string) => {
    const actualQuery = (nextQuery ?? query).trim();
    if (!actualQuery) return;
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({
        query: actualQuery,
        scope,
        limit: '8',
        agentId,
      });
      const response = await fetch(`/api/openviking/search?${params.toString()}`);
      const payload = await response.json() as SearchResponse;
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'Failed to search OpenViking');
      }
      const memories = payload.memories || [];
      setResults(memories);
      setMode('search');
      if (memories.length > 0) {
        void readMemory(memories[0].uri);
      } else {
        setSelectedUri(null);
        setContent('');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }, [agentId, query, readMemory, scope]);

  const loadRecent = useCallback(async () => {
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({
        scope,
        limit: '12',
        agentId,
      });
      const response = await fetch(`/api/openviking/recent?${params.toString()}`);
      const payload = await response.json() as SearchResponse;
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'Failed to load recent OpenViking memories');
      }
      const memories = payload.memories || [];
      setResults(memories);
      setMode('recent');
      if (memories.length > 0) {
        void readMemory(memories[0].uri);
      } else {
        setSelectedUri(null);
        setContent('');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }, [agentId, readMemory, scope]);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  const statusTone = useMemo(() => {
    if (statusError) return 'text-destructive';
    if (status?.ok) return 'text-green-400';
    return 'text-muted-foreground';
  }, [status, statusError]);

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="border-b border-border/40 px-3 py-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">OpenViking</div>
            <div className={`text-xs ${statusTone}`}>
              {statusLoading ? 'Checking local memory plane…' : statusError ? statusError : `Connected to ${status?.baseUrl || 'OpenViking'}`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="inline-flex items-center gap-1 rounded-md border border-border/50 px-2 py-1 text-[0.7rem] text-muted-foreground hover:text-foreground"
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>

        {status?.ok && (
          <div className="flex flex-wrap gap-2 text-[0.68rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border/50 px-2 py-1">
              <ShieldCheck size={11} />
              {String(status.status?.healthy ?? true) === 'true' ? 'Healthy' : 'Reachable'}
            </span>
            <span className="rounded-full border border-border/50 px-2 py-1">
              mode: {status.mode || 'remote'}
            </span>
            <span className="rounded-full border border-border/50 px-2 py-1">
              agent: {agentId}
            </span>
          </div>
        )}

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
        >
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border/50 bg-background/40 px-3 py-2">
              <Search size={14} className="text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search OpenViking memories, rules, decisions, preferences…"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-purple px-3 py-2 text-sm font-medium text-black disabled:cursor-not-allowed disabled:opacity-50"
            >
              {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              Search
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                void loadRecent();
              }}
              className={`rounded-full border px-2.5 py-1 text-[0.68rem] uppercase tracking-[0.12em] ${scopeButtonClass(mode === 'recent')}`}
            >
              Recent
            </button>
            {(['both', 'user', 'agent'] as const).map((nextScope) => (
              <button
                key={nextScope}
                type="button"
                onClick={() => setScope(nextScope)}
                className={`rounded-full border px-2.5 py-1 text-[0.68rem] uppercase tracking-[0.12em] ${scopeButtonClass(scope === nextScope)}`}
              >
                {nextScope}
              </button>
            ))}
          </div>
        </form>
      </div>

      <div className={`flex-1 min-h-0 ${compact ? 'grid grid-cols-1' : 'grid grid-cols-[minmax(280px,36%)_1fr]'} divide-x divide-border/40`}>
        <div className="min-h-0 overflow-y-auto">
          {searchError && (
            <div className="m-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{searchError}</span>
            </div>
          )}
          {!searchError && results.length === 0 && (
            <div className="p-4 text-sm text-muted-foreground">
              {searching ? 'Loading OpenViking…' : 'Use Recent to browse stored OpenViking memories or run a targeted search.'}
            </div>
          )}
          <div className="divide-y divide-border/30">
            {results.map((item) => {
              const isSelected = item.uri === selectedUri;
              return (
                <button
                  key={item.uri}
                  type="button"
                  onClick={() => void readMemory(item.uri)}
                  className={`w-full px-3 py-3 text-left transition-colors ${isSelected ? 'bg-purple/10' : 'hover:bg-background/30'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 text-xs font-medium text-foreground truncate">
                      {item.abstract || item.overview || item.name || item.uri}
                    </div>
                    {typeof item.score === 'number' ? (
                      <div className="shrink-0 text-[0.68rem] text-muted-foreground">
                        {(item.score * 100).toFixed(0)}%
                      </div>
                    ) : item.modTime ? (
                      <div className="shrink-0 text-[0.68rem] text-muted-foreground">
                        {new Date(item.modTime).toLocaleString()}
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[0.68rem] text-muted-foreground">
                    {item.scope && <span>{item.scope}</span>}
                    {item.group && <span>{item.group}</span>}
                    {item.category && <span>{item.category}</span>}
                    {typeof item.level === 'number' && <span>level {item.level}</span>}
                  </div>
                  <div className="mt-1 text-[0.72rem] text-muted-foreground line-clamp-2">
                    {item.match_reason || item.overview || item.uri}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto">
          <div className="border-b border-border/30 px-3 py-2 text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">
            {selectedUri ? selectedUri : 'Memory Preview'}
          </div>
          <div className="p-4">
            {contentLoading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 size={14} className="animate-spin" />
                Loading OpenViking content…
              </div>
            )}
            {!contentLoading && contentError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{contentError}</span>
              </div>
            )}
            {!contentLoading && !contentError && !selectedUri && (
              <div className="text-sm text-muted-foreground">
                Select a result to inspect the underlying OpenViking memory content.
              </div>
            )}
            {!contentLoading && !contentError && selectedUri && (
              <pre className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{content || 'No readable content returned.'}</pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default OpenVikingTab;
