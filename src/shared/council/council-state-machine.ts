import { isCompletedCouncilOutput } from './council-reference-resolution'
import type { CouncilOutput, CouncilStage, CouncilTurn } from './council-types'

export type CouncilStagePlan =
  | { kind: 'wait' }
  | { kind: 'start'; stage: CouncilStage; participantIds: string[]; missingReviewerIds?: string[] }
  | {
      kind: 'finish'
      status: 'completed' | 'partial' | 'failed' | 'cancelled'
      finalOutputId: string | null
      fallbackOutputId: string | null
      error?: string
      synthesisError?: string
    }

// Frozen order decides fallback even when providers finish out of order.
function stageOutputs(turn: CouncilTurn, stage: CouncilStage, ids: readonly string[]) {
  const latest = new Map<string, CouncilOutput>()
  for (const output of turn.outputs) {
    if (output.turnId === turn.id && output.stage === stage) {
      latest.set(output.participantId, output)
    }
  }
  return ids.map((id) => latest.get(id))
}

function successfulDrafts(turn: CouncilTurn): CouncilOutput[] {
  return stageOutputs(turn, 'drafting', turn.effectiveParticipantIds).filter(
    (o): o is CouncilOutput => o !== undefined && isCompletedCouncilOutput(o)
  )
}

function expectedIds(turn: CouncilTurn, stage: CouncilStage): string[] {
  switch (stage) {
    case 'drafting':
      return turn.effectiveParticipantIds
    case 'discussing':
    case 'reviewing':
      return successfulDrafts(turn).map((o) => o.participantId)
    case 'synthesizing':
      return [turn.effectiveSynthesizerId]
  }
}

export function canAdvanceStage(turn: CouncilTurn): boolean {
  if (turn.status !== 'running' || !turn.currentStage) {
    return false
  }
  const ids = expectedIds(turn, turn.currentStage)
  return stageOutputs(turn, turn.currentStage, ids).every(
    (output) => output && output.status !== 'pending' && output.status !== 'running'
  )
}

export function selectFallbackOutput(turn: CouncilTurn): CouncilOutput | null {
  const drafts = successfulDrafts(turn)
  return drafts.find((o) => o.participantId === turn.effectiveSynthesizerId) ?? drafts[0] ?? null
}

function earlierFailures(turn: CouncilTurn): boolean {
  const stages: CouncilStage[] = ['drafting', 'discussing']
  if (turn.anonymousReview) {
    stages.push('reviewing')
    if (turn.publicReviews?.missingReviewerCount) {
      return true
    }
  }
  return stages.some((stage) =>
    stageOutputs(turn, stage, expectedIds(turn, stage)).some(
      (o) => !o || !isCompletedCouncilOutput(o)
    )
  )
}

export function planNextCouncilStage(
  turn: CouncilTurn,
  { cancelRequested = false }: { cancelRequested?: boolean } = {}
): CouncilStagePlan {
  const finish = { kind: 'finish', finalOutputId: null, fallbackOutputId: null } as const
  if (turn.status !== 'running' && turn.status !== 'queued') {
    return {
      kind: 'finish',
      status: turn.status,
      finalOutputId: turn.finalOutputId,
      fallbackOutputId: turn.fallbackOutputId,
      ...(turn.synthesisError ? { synthesisError: turn.synthesisError } : {}),
      ...(turn.error ? { error: turn.error } : {})
    }
  }
  if (cancelRequested) {
    return { ...finish, status: 'cancelled' }
  }
  if (!turn.effectiveParticipantIds.length) {
    return { ...finish, status: 'failed', error: 'No Council participants selected' }
  }
  const start = (stage: CouncilStage): CouncilStagePlan => ({
    kind: 'start',
    stage,
    participantIds: [...expectedIds(turn, stage)]
  })
  if (turn.currentStage === null) {
    return start('drafting')
  }
  if (!canAdvanceStage(turn)) {
    return { kind: 'wait' }
  }
  const drafts = successfulDrafts(turn)
  switch (turn.currentStage) {
    case 'drafting':
      if (!drafts.length) {
        return { ...finish, status: 'failed', error: 'No valid Council drafts' }
      }
      if (drafts.length === 1) {
        return {
          ...finish,
          status: turn.effectiveParticipantIds.length > 1 ? 'partial' : 'completed',
          finalOutputId: drafts[0].id
        }
      }
      return start('discussing')
    case 'discussing':
      return start(turn.anonymousReview && drafts.length >= 2 ? 'reviewing' : 'synthesizing')
    case 'reviewing': {
      const ids = expectedIds(turn, 'reviewing')
      const reviews = stageOutputs(turn, 'reviewing', ids)
      const missingReviewerIds = ids.filter(
        (_, i) => !reviews[i] || !isCompletedCouncilOutput(reviews[i])
      )
      return {
        kind: 'start',
        stage: 'synthesizing',
        participantIds: [turn.effectiveSynthesizerId],
        ...(missingReviewerIds.length ? { missingReviewerIds } : {})
      }
    }
    case 'synthesizing': {
      const [synthesis] = stageOutputs(turn, 'synthesizing', [turn.effectiveSynthesizerId])
      if (synthesis && isCompletedCouncilOutput(synthesis)) {
        return {
          ...finish,
          status: earlierFailures(turn) ? 'partial' : 'completed',
          finalOutputId: synthesis.id
        }
      }
      const fallback = selectFallbackOutput(turn)
      return {
        ...finish,
        status: fallback ? 'partial' : 'failed',
        fallbackOutputId: fallback?.id ?? null,
        synthesisError: synthesis?.error || 'No valid synthesis'
      }
    }
  }
}
