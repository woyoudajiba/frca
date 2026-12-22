import type { CouncilParticipant } from '../../../../shared/council/council-types'
import {
  COUNCIL_AGENT_ALIASES,
  ensureUniqueParticipantHandles,
  normalizeParticipantHandle
} from '../../../../shared/council/council-participant-identity'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { authorityKey } from '../../../../shared/execution-host/host-authority'

export function multiModelProvider(agent: string) {
  if (agent === 'antigravity') {
    return { label: 'Antigravity', prefix: 'agy' }
  }
  if (agent === 'codebuddy') {
    return { label: 'WorkBuddy', prefix: 'workbuddy' }
  }
  return null
}

export function councilModelIdentity(
  base: CouncilParticipant,
  model: Pick<AgentSessionModelOption, 'id' | 'label'>,
  preserveHandle: boolean
) {
  const provider = multiModelProvider(base.agent)
  if (!provider) {
    throw new Error('Unsupported multi-model provider')
  }
  const label = model.label.trim() || model.id
  const slug = normalizeParticipantHandle(label) || normalizeParticipantHandle(model.id)
  const alias = COUNCIL_AGENT_ALIASES.some(
    (names) => names.includes(base.agent) && names.includes(base.handle)
  )
  return {
    handle: preserveHandle && !alias ? base.handle : `${provider.prefix}-${slug}`.slice(0, 100),
    displayName: (base.agent === 'codebuddy' ? `${provider.label} · ${label}` : label)
      .slice(0, 256)
      .trimEnd()
  }
}

export function councilModelGroups(participants: CouncilParticipant[]) {
  const groups = new Map<string, CouncilParticipant[]>()
  for (const p of participants) {
    const key = multiModelProvider(p.agent)
      ? JSON.stringify([
          p.agent,
          authorityKey(p.workspace.authority),
          p.workspace.id,
          p.role.preset,
          p.role.instruction
        ])
      : p.id
    const group = groups.get(key)
    if (group) {
      group.push(p)
    } else {
      groups.set(key, [p])
    }
  }
  return [...groups.values()]
}

export function withCouncilParticipants(
  config: CouncilConfiguration,
  participants: CouncilParticipant[]
): CouncilConfiguration {
  const enabled = participants.filter((p) => p.enabled)
  if (!enabled.length || participants.length > 32) {
    return config
  }
  const synthesizerId = enabled.find((p) => p.id === config.synthesizerId)?.id ?? enabled[0].id
  return { ...config, participants, synthesizerId }
}

export function toggleCouncilModel(
  config: CouncilConfiguration,
  group: CouncilParticipant[],
  model: AgentSessionModelOption,
  createId: () => string
) {
  const existing = group.find((p) => p.model === model.id)
  if (existing) {
    return withCouncilParticipants(
      config,
      config.participants.map((p) => (p.id === existing.id ? { ...p, enabled: !p.enabled } : p))
    )
  }
  const implicit = group.find((p) => !p.model)
  const base = implicit ?? group[0]
  const next: CouncilParticipant = {
    ...base,
    id: implicit ? base.id : createId(),
    ...councilModelIdentity(base, model, !!implicit),
    model: model.id,
    effort: undefined,
    enabled: true
  }
  const others = config.participants.filter((p) => p.id !== next.id)
  const unique = ensureUniqueParticipantHandles([...others, next])[others.length]
  return withCouncilParticipants(
    config,
    implicit ? config.participants.map((p) => (p.id === base.id ? unique : p)) : [...others, unique]
  )
}

export function councilEfforts(model: AgentSessionModelOption | undefined, antigravity: boolean) {
  if (!model) {
    return []
  }
  const levels = model.chatEfforts ?? model.efforts
  if (levels.length || model.chatEfforts || !antigravity || model.effortsKnown !== false) {
    return levels.map(({ value, label }) => ({ id: value, label }))
  }
  return ['low', 'medium', 'high', 'xhigh'].map((id) => ({ id, label: id }))
}
