import { escapeRegex } from '../text/regex-escaping'
import { COUNCIL_AGENT_ALIASES, normalizeParticipantHandle } from './council-participant-identity'
import type { CouncilParticipant } from './council-types'

export type ParsedCouncilMentions = {
  mentionedParticipantIds: string[]
  referenceParticipantIds: string[]
  ambiguous: { token: string; kind: '@' | '@@'; candidateIds: string[] }[]
}

// Unclosed fences protect the rest of a draft while the user is typing.
const CODE = /(`{3,}|~{3,})[\s\S]*?(?:\1|(?![\s\S]))|(`{1,2})(?!`)[\s\S]*?(?<!`)\2(?!`)/g

export function parseCouncilMentions(
  prompt: string,
  participants: readonly CouncilParticipant[]
): ParsedCouncilMentions {
  const handles = Map.groupBy(participants, (p) => normalizeParticipantHandle(p.handle))
  const aliases = new Map<string, CouncilParticipant[]>()
  for (const names of COUNCIL_AGENT_ALIASES) {
    const matches = participants.filter((p) => names.includes(p.agent.toLowerCase()))
    for (const name of names) {
      aliases.set(name, matches)
    }
  }
  const names = [...new Set([...handles.keys(), ...aliases.keys()])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
  const matcher = new RegExp(`(?<![a-z0-9_.+@/\\\\-])(@@?)(${names.join('|')})(?![a-z0-9_-])`, 'gi')
  const mentioned = new Set<string>()
  const referenced = new Set<string>()
  const ambiguous: ParsedCouncilMentions['ambiguous'] = []
  const reported = new Set<string>()
  for (const [token, prefix, raw] of prompt.replace(CODE, ' ').matchAll(matcher)) {
    const name = raw.toLowerCase()
    const candidates = handles.get(name) ?? aliases.get(name) ?? []
    const kind = prefix === '@' ? '@' : '@@'
    if (candidates.length === 1) {
      const group = kind === '@' ? mentioned : referenced
      group.add(candidates[0].id)
    } else if (candidates.length > 1 && !reported.has(token.toLowerCase())) {
      reported.add(token.toLowerCase())
      ambiguous.push({ token, kind, candidateIds: candidates.map((p) => p.id) })
    }
  }
  return {
    mentionedParticipantIds: [...mentioned],
    referenceParticipantIds: [...referenced],
    ambiguous
  }
}

export function resolveTurnRouting({
  participants,
  configuredSynthesizerId,
  parsed
}: {
  participants: readonly CouncilParticipant[]
  configuredSynthesizerId: string
  parsed: ParsedCouncilMentions
}): { effectiveParticipantIds: string[]; effectiveSynthesizerId: string } {
  if (parsed.ambiguous.length) {
    throw new Error('Ambiguous Council mention')
  }
  const enabled = participants.filter((p) => p.enabled).map((p) => p.id)
  const references = new Set(parsed.referenceParticipantIds)
  const targets = [...new Set(parsed.mentionedParticipantIds)]
  const others = enabled.filter((id) => !references.has(id))
  const effectiveParticipantIds = targets.length ? targets : others.length ? others : enabled
  if (!effectiveParticipantIds.length) {
    throw new Error('No Council participants selected')
  }
  const changed = targets.length > 0 || references.size > 0
  const effectiveSynthesizerId =
    changed && !effectiveParticipantIds.includes(configuredSynthesizerId)
      ? effectiveParticipantIds[0]
      : configuredSynthesizerId
  return { effectiveParticipantIds, effectiveSynthesizerId }
}
