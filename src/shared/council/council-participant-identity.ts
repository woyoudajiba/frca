import type { CouncilParticipant } from './council-types'

export const COUNCIL_AGENT_ALIASES = [
  ['antigravity', 'agy', '反重力'],
  ['claude', 'claude-code'],
  ['codebuddy', 'workbuddy', 'wb'],
  ['codex'],
  ['deepseek', 'deepseek-flash', 'dsh'],
  ['gemini']
]

export function normalizeParticipantHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\p{Script=Han}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

export function ensureUniqueParticipantHandles(
  participants: readonly CouncilParticipant[]
): CouncilParticipant[] {
  const bases = participants.map(
    ({ handle, agent }) =>
      normalizeParticipantHandle(handle) || normalizeParticipantHandle(agent) || 'participant'
  )
  const reserved = new Set(bases)
  const next = new Map<string, number>()
  return participants.map((participant, index) => {
    const base = bases[index]
    let suffix = next.get(base) ?? 1
    let handle = base
    if (suffix > 1) {
      while (reserved.has(`${base}-${suffix}`)) {
        suffix++
      }
      handle = `${base}-${suffix}`
      reserved.add(handle)
    }
    next.set(base, suffix + 1)
    return { ...participant, handle }
  })
}
