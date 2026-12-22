import { decodeAgentSessionAgentsResult } from '../../../../shared/agent-session/agent-discovery/agent-session-registered-agents'
import { CODEBUDDY_SESSION_OPTION_CATALOG } from '../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-codebuddy'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RuntimeWorktreeListResult } from '../../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import { COUNCIL_RUNTIME_CAPABILITY } from '../../../../shared/council/council-runtime-capabilities'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { readModelMenuCatalog } from '../native-chat/model-catalogs/model-menu-catalog-read'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '../rpc/compatibility/runtime-capability-proof'

export type CouncilWorkspace = {
  id: string
  label: string
  kind: CouncilParticipant['workspaceKind']
}
export type CouncilHostCatalog = { workspaces: CouncilWorkspace[]; agents: string[] }

export function supportsCouncilDiscussion(agent: string): boolean {
  return agent === 'claude' || agent === 'codex'
}

export async function discoverCouncilHost(
  target: RuntimeClientTarget,
  signal: AbortSignal
): Promise<CouncilHostCatalog> {
  if (
    target.kind === 'environment' &&
    !(await runtimeEnvironmentSupportsCapability(
      target.environmentId,
      COUNCIL_RUNTIME_CAPABILITY,
      10000,
      signal
    ))
  ) {
    throw new Error('council_peer_unsupported')
  }
  const options = { signal, timeoutMs: 15000, abortableLocal: true }
  const [work, folders, registered] = await Promise.all([
    callRuntimeRpc<RuntimeWorktreeListResult>(target, 'worktree.list', { limit: 10000 }, options),
    callRuntimeRpc<{ folderWorkspaces: FolderWorkspace[] }>(
      target,
      'folderWorkspace.list',
      undefined,
      options
    ),
    callRuntimeRpc<unknown>(target, 'agentSession.agents', {}, options)
  ])
  const workspaces: CouncilWorkspace[] = []
  for (const item of work.worktrees) {
    if (
      item.isArchived ||
      (item.hostId && item.hostId !== 'local') ||
      item.id.startsWith('folder:')
    ) {
      continue
    }
    workspaces.push({ id: item.id, label: item.displayName || item.id, kind: 'git-worktree' })
  }
  for (const folder of folders.folderWorkspaces) {
    if (
      folder.isArchived ||
      folder.connectionId ||
      (folder.executionHostId && folder.executionHostId !== 'local')
    ) {
      continue
    }
    workspaces.push({ id: folderWorkspaceKey(folder.id), label: folder.name, kind: 'folder' })
  }
  const agents = (decodeAgentSessionAgentsResult(registered) ?? []).map((row) => row.agent)
  return {
    workspaces,
    agents: agents.sort(
      (a, b) => Number(supportsCouncilDiscussion(b)) - Number(supportsCouncilDiscussion(a))
    )
  }
}

// CodeBuddy retains every session, so its pre-session picker must work without a listing probe.
export function codeBuddyCouncilModels(
  listed: AgentSessionModelOption[]
): AgentSessionModelOption[] {
  const { models, unknownModelOptions } = CODEBUDDY_SESSION_OPTION_CATALOG
  const rows = listed.length
    ? listed
    : models.map(({ id, label, isDefault }) => ({
        id,
        label,
        isDefault: isDefault ?? id === 'default-model',
        efforts: []
      }))
  return rows.map((row: AgentSessionModelOption) => {
    if (row.chatEfforts || row.efforts.length) {
      return row
    }
    const controls = models.find((model) => model.id === row.id)?.options ?? unknownModelOptions
    const effort = controls?.find((option) => option.id === 'effort')?.kind
    return effort?.type === 'select'
      ? { ...row, efforts: effort.choices, defaultEffort: row.defaultEffort ?? effort.defaultValue }
      : row
  })
}

export async function councilAgentOptions(
  target: RuntimeClientTarget,
  workspaceId: string,
  agent: string,
  signal: AbortSignal
) {
  const worktree = `id:${workspaceId}`
  const support = await callRuntimeRpc<{ supported: boolean }>(
    target,
    'agentSession.createSupport',
    { agent, worktree },
    { signal, timeoutMs: 15000, abortableLocal: true }
  )
  if (!support.supported) {
    return null
  }
  const catalog = await readModelMenuCatalog({ target, agent, worktree }, true, signal).catch(
    (error) => {
      if (agent !== 'codebuddy' || signal.aborted) {
        throw error
      }
      return undefined
    }
  )
  if (signal.aborted || catalog?.unavailable) {
    return null
  }
  const models = catalog && catalog.origin !== 'unknown' ? catalog.models : []
  return agent === 'codebuddy' ? codeBuddyCouncilModels(models) : models
}
