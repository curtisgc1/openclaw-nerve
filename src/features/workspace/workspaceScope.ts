import { getRootAgentId, getRootAgentSessionKey } from '@/features/sessions/sessionKeys';

const DEFAULT_WORKSPACE_AGENT_ID = 'main';
const DEFAULT_WORKSPACE_ROOT_SESSION_KEY = 'agent:main:main';
const AO_AGENT_IDS = new Set([
  'swarm-cortex',
  'swarm-social',
  'swarm-research',
  'swarm-promptwars',
  'swarm-microfish',
  'backtest-builder',
  'strategy-skeptic',
  'final-judge',
  'strategy-research',
  'pipeline_d_bookmarks',
  'ao-scout',
  'ao-research',
  'ao-backtest',
  'ao-judge',
]);

export function getWorkspaceAgentId(sessionKey: string): string {
  return getRootAgentId(sessionKey) ?? DEFAULT_WORKSPACE_AGENT_ID;
}

export function getWorkspaceRootSessionKey(sessionKey: string): string {
  return getRootAgentSessionKey(sessionKey) ?? DEFAULT_WORKSPACE_ROOT_SESSION_KEY;
}

export function getWorkspaceStorageKey(kind: string, agentId: string): string {
  const scopedAgentId = agentId.trim() || DEFAULT_WORKSPACE_AGENT_ID;
  return `nerve:workspace:${scopedAgentId}:${kind}`;
}

export function isAoAgent(agentId: string): boolean {
  const scopedAgentId = agentId.trim();
  return AO_AGENT_IDS.has(scopedAgentId);
}
