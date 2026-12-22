import { randomUUID } from 'node:crypto'
import type {
  CouncilOutput,
  CouncilParticipant,
  CouncilStage,
  CouncilTurn
} from '../../../shared/council/council-types'
import type { CouncilParticipantResult } from '../../../shared/rpc-contract/council-params'
import {
  createBlindReviewAssignment,
  labelsForReviewer,
  type BlindReviewPacket
} from '../../../shared/council/council-blind-review'
import {
  buildDraftPrompt,
  buildDiscussionPrompt,
  buildBlindReviewPrompt,
  buildSynthesisPrompt
} from '../../../shared/council/council-prompts'
import { parseBlindReviewReply } from '../../../shared/council/council-review-schema'
import { aggregateBlindReviews, revealBlindReview } from '../../../shared/council/council-scoring'
import { councilTransaction, type CouncilDb } from '../orchestration/db/council/council-schema'
import {
  readBlindMapping,
  readCouncilReviews,
  saveBlindMapping,
  saveCouncilReview
} from '../orchestration/db/council/council-review-store'
import {
  planNextCouncilStage,
  selectFallbackOutput
} from '../../../shared/council/council-state-machine'
import {
  saveCouncilOutput,
  saveCouncilTurn,
  publicCouncilTurn
} from '../orchestration/db/council/council-turn-store'
import { COUNCIL_OWNER } from '../orchestration/db/council/council-operation-store'
import type { CouncilEventStream } from './council-event-stream'
import { councilFailure, type CouncilParticipantExecutor } from './council-participant-executor'

export type CouncilExecution = {
  db: CouncilDb
  events: CouncilEventStream
  executor: CouncilParticipantExecutor
}

export function settleCouncilOutput(
  db: CouncilDb,
  turn: CouncilTurn,
  o: CouncilOutput,
  result: CouncilParticipantResult
): void {
  if (result.status === 'running') {
    throw new Error('council_interrupted')
  }
  o.durationMs = Math.max(0, Date.now() - Date.parse(o.createdAt))
  o.status = result.status
  const raw = result.status === 'completed' ? result.content : ''
  if (result.status !== 'completed') {
    o.error = result.error
  }
  councilTransaction(db, () => {
    if (o.stage === 'reviewing') {
      const mapping = readBlindMapping(db, turn.id)
      const reply = raw
        ? parseBlindReviewReply(raw, labelsForReviewer(mapping, o.participantId))
        : null
      if (reply) {
        o.content = 'validated'
      } else if (o.status === 'completed') {
        o.status = 'failed'
        o.error = 'council_invalid_review'
      }
      saveCouncilReview(db, turn.councilId, o, raw, reply)
    } else {
      o.content = raw
    }
    saveCouncilOutput(db, turn.councilId, o)
  })
}

export function summarizeCouncilReviews(db: CouncilDb, turn: CouncilTurn): void {
  const ids = turn.outputs.filter((o) => o.stage === 'reviewing').map((o) => o.participantId)
  turn.publicReviews = aggregateBlindReviews(
    readCouncilReviews(db, turn.id),
    readBlindMapping(db, turn.id),
    ids
  ).publicReviews
  saveCouncilTurn(db, turn)
}

// A standalone retry replaces one slot. It never starts a downstream stage.
function updateFinishedTurn(db: CouncilDb, turn: CouncilTurn, output: CouncilOutput) {
  const synthesis = turn.outputs.find((o) => o.stage === 'synthesizing')
  if (synthesis) {
    const plan = planNextCouncilStage({ ...turn, status: 'running', currentStage: 'synthesizing' })
    if (plan.kind !== 'finish') {
      throw new Error('council_incomplete_stage')
    }
    turn.status = plan.status
    turn.finalOutputId = plan.finalOutputId
    turn.fallbackOutputId = plan.fallbackOutputId
    turn.synthesisError = plan.synthesisError
  } else if (output.stage === 'drafting') {
    const valid = turn.outputs.find((o) => o.id === turn.finalOutputId && o.status === 'completed')
    turn.finalOutputId = valid?.id ?? selectFallbackOutput(turn)?.id ?? null
    turn.status = !turn.finalOutputId
      ? 'failed'
      : turn.effectiveParticipantIds.length === 1
        ? 'completed'
        : 'partial'
  }
  if (turn.finalOutputId || turn.fallbackOutputId) {
    delete turn.error
  } else {
    turn.error = output.error ?? turn.error
  }
  turn.updatedAt = new Date().toISOString()
  db.prepare(`UPDATE council_turns SET status=?,final_output_id=?,fallback_output_id=?,synthesis_error=?,error=?,updated_at=?
    WHERE id=? AND council_id=? AND status NOT IN ('queued','running')`).run(
    turn.status,
    turn.finalOutputId,
    turn.fallbackOutputId,
    turn.synthesisError ?? null,
    turn.error ?? null,
    turn.updatedAt,
    turn.id,
    turn.councilId
  )
}

export function completeParticipant(
  execution: Pick<CouncilExecution, 'db' | 'events'>,
  turn: CouncilTurn,
  output: CouncilOutput,
  result: CouncilParticipantResult
) {
  if (output.status !== 'pending' && output.status !== 'running') {
    return
  }
  const { db, events } = execution
  const { stage, participantId, turnId } = output
  const { councilId } = turn
  const standalone = turn.status !== 'running' && turn.status !== 'queued'
  councilTransaction(db, () => {
    settleCouncilOutput(db, turn, output, result)
    if (standalone) {
      updateFinishedTurn(db, turn, output)
    }
  })
  if (output.error && (stage === 'reviewing' || result.status !== 'cancelled')) {
    events.publish(councilId, turnId, {
      type: 'participant-failed',
      participantId,
      stage,
      error: output.error
    })
  } else if (stage !== 'reviewing') {
    events.publish(councilId, turnId, { type: 'output-ready', output: { ...output } })
  }
  if (standalone) {
    events.publish(councilId, turnId, { type: 'turn-completed', turn: publicCouncilTurn(turn) })
  }
}

export async function runCouncilStage(
  execution: CouncilExecution,
  turn: CouncilTurn,
  stage: CouncilStage,
  ids: string[],
  history: CouncilTurn[],
  signal: AbortSignal,
  retry?: CouncilOutput
): Promise<void> {
  const { db, events, executor } = execution
  const { councilId, id: turnId, frozenParticipants: participants } = turn
  const drafts = turn.outputs.filter((o) => o.stage === 'drafting' && o.status === 'completed')
  const discussions = turn.outputs.filter(
    (o) => o.stage === 'discussing' && o.status === 'completed'
  )
  const assignment =
    stage === 'reviewing' ? createBlindReviewAssignment(drafts, participants) : null
  const outputs = retry
    ? [retry]
    : ids.map((participantId): CouncilOutput => ({
        id: randomUUID(),
        turnId,
        participantId,
        stage,
        status: 'pending',
        operationId: randomUUID(),
        targetIds:
          stage === 'discussing'
            ? drafts.filter((d) => d.participantId !== participantId).map((d) => d.participantId)
            : [],
        content: '',
        durationMs: 0,
        createdAt: new Date().toISOString()
      }))
  if (!retry) {
    turn.status = 'running'
    turn.currentStage = stage
    turn.outputs.push(...outputs)
    councilTransaction(db, () => {
      saveCouncilTurn(db, turn)
      if (assignment) {
        saveBlindMapping(db, councilId, turnId, assignment.privateMapping)
      }
      for (const o of outputs) {
        saveCouncilOutput(db, councilId, o)
      }
    })
    events.publish(councilId, turnId, { type: 'stage-started', stage })
  }

  function promptFor(participant: CouncilParticipant, packet?: BlindReviewPacket) {
    const input = {
      participant,
      participants,
      prompt: turn.prompt,
      history,
      references: turn.references,
      drafts
    }
    switch (stage) {
      case 'drafting':
        return buildDraftPrompt(input)
      case 'discussing':
        return buildDiscussionPrompt(input)
      case 'reviewing':
        if (!packet) {
          throw new Error('council_review_packet_missing')
        }
        return buildBlindReviewPrompt({ ...input, history: [], packet })
      case 'synthesizing':
        return buildSynthesisPrompt({
          ...input,
          discussions,
          publicReviews: turn.publicReviews,
          revealedProposals: turn.publicReviews
            ? revealBlindReview(turn.publicReviews, readBlindMapping(db, turnId))
            : undefined
        })
    }
  }

  const queue = outputs.values()
  async function worker() {
    for (const o of queue) {
      signal.throwIfAborted()
      if (o.status !== 'pending') {
        continue
      }
      const participantId = o.participantId
      const participant = participants.find((p) => p.id === participantId)
      if (!participant) {
        throw new Error('council_missing_participant')
      }
      const { workspace, workspaceKind, agent, model, effort } = participant
      const { endpoint, at } = workspace.authority
      const hostId = endpoint.kind === 'self' ? 'local' : `runtime:${endpoint.environmentId}`
      o.status = 'running'
      o.createdAt = new Date().toISOString()
      saveCouncilOutput(db, councilId, o)
      let result: CouncilParticipantResult
      try {
        if (at !== 'local') {
          throw new Error('council_ssh_unsupported')
        }
        const prompt = promptFor(participant, assignment?.packetsByReviewerId[participantId])
        const { completion } = executor.start(
          {
            operationId: o.operationId,
            councilId,
            turnId,
            participantId,
            stage,
            prompt,
            workspaceId: workspace.id,
            workspaceKind,
            agent,
            model,
            effort
          },
          COUNCIL_OWNER,
          hostId
        )
        events.publish(councilId, turnId, { type: 'participant-started', participantId, stage })
        result = await completion
      } catch (error) {
        result = councilFailure(error)
      }
      signal.throwIfAborted()
      completeParticipant(execution, turn, o, result)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker))
  signal.throwIfAborted()
  if (stage === 'reviewing') {
    summarizeCouncilReviews(db, turn)
    if (turn.publicReviews) {
      events.publish(councilId, turnId, { type: 'review-completed', summary: turn.publicReviews })
    }
  }
}
