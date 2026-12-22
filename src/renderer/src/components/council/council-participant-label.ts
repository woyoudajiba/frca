import { tuiAgentDisplayName } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import type { CouncilParticipant } from '../../../../shared/council/council-types'

export function councilAgentName(agent: string) {
  return agent === 'codebuddy' ? 'WorkBuddy' : (tuiAgentDisplayName(agent) ?? agent)
}

export function councilAgentHandle(agent: string) {
  return agent === 'codebuddy' ? 'workbuddy' : agent
}

export function participantLabel(participants: readonly CouncilParticipant[], id: string): string {
  const participant = participants.find((p) => p.id === id)
  if (!participant) {
    return id
  }
  const { displayName, handle } = participant
  return participants.some((p) => p.id !== id && p.displayName === displayName)
    ? `${displayName} @${handle}`
    : displayName
}

export function formatCouncilNames(names: string[], locale: string): string {
  return names.join(locale.startsWith('zh') ? '、' : ', ')
}
