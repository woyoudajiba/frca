import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  discoverCouncilHost,
  type CouncilWorkspace
} from '@/runtime/council/council-host-discovery'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import { councilAgentHandle } from './council-participant-label'
import { councilProviderName, councilProviders } from './council-setup'
import { ensureUniqueParticipantHandles } from '../../../../shared/council/council-participant-identity'

export async function readCouncilInventory(
  target: RuntimeClientTarget,
  workspaceId: string | null,
  initial: boolean,
  signal: AbortSignal
) {
  const { workspaces, agents } = await discoverCouncilHost(target, signal)
  const workspace =
    workspaces.find((w) => w.id === workspaceId) ?? (initial ? workspaces[0] : undefined)
  if (!workspace && !initial) {
    throw new Error('council_workspace_missing')
  }
  const options = { signal, timeoutMs: 15000, abortableLocal: true }
  const installed = await callRuntimeRpc<{
    agents: string[]
    settings: { disabledTuiAgents?: string[] }
  }>(
    target,
    'preflight.installedAgents',
    workspace
      ? { worktreeId: workspace.id, worktreeHostId: 'local' }
      : { configuredWindowsRuntime: true },
    options
  )
  const available = agents.filter((id) => !installed.settings.disabledTuiAgents?.includes(id))
  const candidates = [...new Set([...councilProviders, ...(initial ? agents : [])])].filter(
    (id) => available.includes(id) && installed.agents.includes(id)
  )
  const supported = await Promise.all(
    candidates.map(
      async (agent) =>
        !workspace ||
        callRuntimeRpc<{ supported: boolean }>(
          target,
          'agentSession.createSupport',
          { agent, worktree: `id:${workspace.id}` },
          options
        ).then(
          (result) => result.supported,
          () => false
        )
    )
  )
  return {
    workspace,
    available,
    installed: installed.agents,
    usable: candidates.filter((_, index) => supported[index])
  }
}

export type CouncilInventory = Awaited<ReturnType<typeof readCouncilInventory>>

export function quickParticipant(
  agent: string,
  workspace: CouncilWorkspace,
  enabled: boolean
): CouncilParticipant {
  return {
    id: createNonSecureContextUuid(),
    handle: agent === 'dsh' ? 'deepseek' : councilAgentHandle(agent),
    displayName: councilProviderName(agent),
    workspace: { id: workspace.id, authority: { at: 'local', endpoint: { kind: 'self' } } },
    workspaceKind: workspace.kind,
    workspaceLabel: workspace.label,
    agent,
    role: { preset: 'custom', instruction: '' },
    enabled
  }
}

export function quickMeeting({ workspace, usable }: CouncilInventory): CouncilConfiguration | null {
  if (!workspace || !usable.length) {
    return null
  }
  const participants = usable
    .slice(0, 32)
    .map((agent, index) => quickParticipant(agent, workspace, index < 2))
  return {
    title: '',
    mode: 'discussion',
    participants: ensureUniqueParticipantHandles(participants),
    synthesizerId: participants[0].id,
    anonymousReview: false
  }
}
