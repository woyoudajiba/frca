import type {
  CouncilOutput,
  CouncilParticipant,
  CouncilResolvedReference,
  CouncilTurn
} from './council-types'

export function isCompletedCouncilOutput(output: CouncilOutput): boolean {
  return output.status === 'completed' && output.content.trim().length > 0
}

function latestOutput(
  participantId: string,
  turns: readonly CouncilTurn[]
): CouncilOutput | undefined {
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i]
    if (turn.status !== 'completed' && turn.status !== 'partial') {
      continue
    }
    for (const stage of ['synthesizing', 'discussing', 'drafting']) {
      const output = turn.outputs.findLast(
        (item) =>
          item.turnId === turn.id &&
          item.participantId === participantId &&
          item.stage === stage &&
          isCompletedCouncilOutput(item)
      )
      if (output) {
        return output
      }
    }
  }
  return undefined
}

export function resolveCouncilReferences(
  referenceParticipantIds: readonly string[],
  priorTurns: readonly CouncilTurn[],
  participants: readonly CouncilParticipant[]
): CouncilResolvedReference[] {
  const roster = new Map(participants.map((p) => [p.id, p]))
  const references = [...new Set(referenceParticipantIds)].map((participantId) => {
    const participant = roster.get(participantId)
    if (!participant) {
      throw new Error('Unknown Council reference participant')
    }
    const output = latestOutput(participantId, priorTurns)
    return Object.freeze({
      participantId,
      handle: participant.handle,
      displayName: participant.displayName,
      outputId: output?.id ?? null,
      stage: output?.stage ?? null,
      content: output?.content ?? null,
      missing: !output
    })
  })
  Object.freeze(references)
  return references
}
