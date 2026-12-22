import type { CouncilOutput, CouncilParticipant, CouncilStage, CouncilTurn } from './council-types'

const timestamp = '2026-12-17T01:00:00Z'

export function participant(
  id: string,
  overrides: Partial<CouncilParticipant> = {}
): CouncilParticipant {
  return {
    id,
    handle: id,
    displayName: id,
    agent: id,
    enabled: true,
    workspace: { id: 'folder:desk', authority: { endpoint: { kind: 'self' }, at: 'local' } },
    workspaceKind: 'folder',
    role: { preset: 'architect', instruction: '' },
    ...overrides
  }
}

export function output(
  participantId: string,
  stage: CouncilStage = 'drafting',
  overrides: Partial<CouncilOutput> = {}
): CouncilOutput {
  const id = `${stage}-${participantId}`
  return {
    id,
    turnId: 'turn',
    participantId,
    stage,
    targetIds: [],
    content: 'Answer',
    durationMs: 100,
    operationId: `op-${id}`,
    status: 'completed',
    createdAt: timestamp,
    ...overrides
  }
}

export function turn(overrides: Partial<CouncilTurn> = {}): CouncilTurn {
  const ids = overrides.effectiveParticipantIds ?? ['one', 'two']
  return {
    id: 'turn',
    councilId: 'council',
    prompt: 'Question',
    status: 'running',
    currentStage: 'drafting',
    frozenParticipants: ids.map((id) => participant(id)),
    effectiveParticipantIds: ids,
    effectiveSynthesizerId: 'two',
    mentionedParticipantIds: [],
    references: [],
    anonymousReview: false,
    outputs: [],
    publicReviews: null,
    finalOutputId: null,
    fallbackOutputId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides
  }
}
