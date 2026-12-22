import { randomUUID } from 'node:crypto'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  parseCouncilMentions,
  resolveTurnRouting
} from '../../../../../shared/council/council-mentions'
import { resolveCouncilReferences } from '../../../../../shared/council/council-reference-resolution'
import type { CouncilOutput, CouncilTurn } from '../../../../../shared/council/council-types'
import {
  CouncilParticipantSchema,
  type CouncilSubmit,
  type CouncilRetry
} from '../../../../../shared/rpc-contract/council-params'
import { councilTransaction, type CouncilDb } from './council-schema'
import { readCouncilSession } from './council-session-store'

const stage = lazyZodSchema(() => z.enum(['drafting', 'discussing', 'reviewing', 'synthesizing']))
const turnStatus = lazyZodSchema(() =>
  z.enum(['queued', 'running', 'completed', 'partial', 'cancelled', 'failed'])
)
const outputStatus = lazyZodSchema(() =>
  z.enum(['pending', 'running', 'completed', 'cancelled', 'failed'])
)

export function publicCouncilTurn(turn: CouncilTurn): CouncilTurn {
  // A reviewer's omitted label identifies their proposal even without the private map.
  return { ...turn, outputs: turn.outputs.filter((o) => o.stage !== 'reviewing') }
}

export function readCouncilTurn(db: CouncilDb, councilId: string, id: string): CouncilTurn {
  const row = db
    .prepare('SELECT * FROM council_turns WHERE council_id=? AND id=?')
    .get(councilId, id)
  if (!row) {
    throw new Error('council_turn_not_found')
  }
  const outputs = db
    .prepare('SELECT * FROM council_outputs WHERE turn_id=? ORDER BY rowid')
    .all(id)
    .map((o) => ({
      id: String(o.id),
      turnId: id,
      participantId: String(o.participant_id),
      stage: stage.parse(o.stage),
      targetIds: JSON.parse(String(o.target_ids_json)),
      content: String(o.content),
      durationMs: Number(o.duration_ms),
      operationId: String(o.operation_id),
      status: outputStatus.parse(o.status),
      ...(o.error ? { error: String(o.error) } : {}),
      createdAt: String(o.created_at)
    }))
  return {
    id,
    councilId,
    prompt: String(row.prompt),
    status: turnStatus.parse(row.status),
    currentStage: row.current_stage ? stage.parse(row.current_stage) : null,
    frozenParticipants: CouncilParticipantSchema.array().parse(
      JSON.parse(String(row.frozen_participants_json))
    ),
    effectiveParticipantIds: JSON.parse(String(row.effective_participant_ids_json)),
    effectiveSynthesizerId: String(row.effective_synthesizer_id),
    mentionedParticipantIds: JSON.parse(String(row.mentioned_participant_ids_json)),
    references: JSON.parse(String(row.references_json)),
    anonymousReview: !!row.anonymous_review,
    outputs,
    publicReviews: row.public_reviews_json ? JSON.parse(String(row.public_reviews_json)) : null,
    finalOutputId: row.final_output_id ? String(row.final_output_id) : null,
    fallbackOutputId: row.fallback_output_id ? String(row.fallback_output_id) : null,
    ...(row.synthesis_error ? { synthesisError: String(row.synthesis_error) } : {}),
    ...(row.error ? { error: String(row.error) } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

export function councilHistory(db: CouncilDb, councilId: string): CouncilTurn[] {
  return db
    .prepare('SELECT id FROM council_turns WHERE council_id=? ORDER BY rowid')
    .all(councilId)
    .map((row) => publicCouncilTurn(readCouncilTurn(db, councilId, String(row.id))))
}

export function admitCouncilTurn(db: CouncilDb, input: CouncilSubmit | CouncilRetry) {
  const { councilId, idempotencyKey } = input
  const retryOf = 'turnId' in input ? input.turnId : null
  return councilTransaction(db, () => {
    const existing = db
      .prepare(
        'SELECT id,prompt,retry_of FROM council_turns WHERE council_id=? AND idempotency_key=?'
      )
      .get(councilId, idempotencyKey)
    if (existing) {
      if (
        retryOf !== existing.retry_of ||
        ('prompt' in input && input.prompt !== existing.prompt)
      ) {
        throw new Error('council_idempotency_conflict')
      }
      return { created: false, turn: readCouncilTurn(db, councilId, String(existing.id)) }
    }
    const session = readCouncilSession(db, councilId)
    if (
      'revision' in input &&
      input.revision !== undefined &&
      session.revision !== input.revision
    ) {
      throw new Error('council_stale_revision')
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM council_turns WHERE council_id=? AND status IN ('queued','running')"
        )
        .get(councilId)
    ) {
      throw new Error('council_busy')
    }
    const prior = retryOf ? readCouncilTurn(db, councilId, retryOf) : null
    if (prior && !['partial', 'failed', 'cancelled'].includes(prior.status)) {
      throw new Error('council_retry_ineligible')
    }
    const participants = prior?.frozenParticipants ?? session.participants
    const prompt = 'prompt' in input ? input.prompt : (prior?.prompt ?? '')
    const parsed = parseCouncilMentions(prompt, participants)
    const routing =
      prior ??
      resolveTurnRouting({ participants, configuredSynthesizerId: session.synthesizerId, parsed })
    const refs =
      prior?.references ??
      resolveCouncilReferences(
        parsed.referenceParticipantIds,
        parsed.referenceParticipantIds.length ? councilHistory(db, councilId) : [],
        participants
      )
    const id = randomUUID()
    const now = new Date().toISOString()
    db.prepare(`INSERT INTO council_turns(id,council_id,idempotency_key,retry_of,prompt,status,frozen_participants_json,
      effective_participant_ids_json,effective_synthesizer_id,mentioned_participant_ids_json,references_json,anonymous_review,created_at,updated_at)
      VALUES(?,?,?,?,?,'queued',?,?,?,?,?,?,?,?)`).run(
      id,
      councilId,
      idempotencyKey,
      retryOf,
      prompt,
      JSON.stringify(participants),
      JSON.stringify(routing.effectiveParticipantIds),
      routing.effectiveSynthesizerId,
      JSON.stringify(prior?.mentionedParticipantIds ?? parsed.mentionedParticipantIds),
      JSON.stringify(refs),
      Number(prior?.anonymousReview ?? session.anonymousReview),
      now,
      now
    )
    db.prepare('UPDATE council_sessions SET updated_at=? WHERE id=?').run(now, councilId)
    return { created: true, turn: readCouncilTurn(db, councilId, id) }
  })
}

export function saveCouncilTurn(db: CouncilDb, turn: CouncilTurn): void {
  turn.updatedAt = new Date().toISOString()
  const result = db
    .prepare(`UPDATE council_turns SET status=?,current_stage=?,public_reviews_json=?,
    final_output_id=?,fallback_output_id=?,synthesis_error=?,error=?,updated_at=?
    WHERE id=? AND council_id=? AND status IN ('queued','running')`)
    .run(
      turn.status,
      turn.currentStage,
      turn.publicReviews ? JSON.stringify(turn.publicReviews) : null,
      turn.finalOutputId,
      turn.fallbackOutputId,
      turn.synthesisError ?? null,
      turn.error ?? null,
      turn.updatedAt,
      turn.id,
      turn.councilId
    )
  if (!result.changes) {
    throw new Error('council_turn_already_settled')
  }
}

export function saveCouncilOutput(db: CouncilDb, councilId: string, o: CouncilOutput): void {
  const result = db
    .prepare(`INSERT INTO council_outputs(id,council_id,turn_id,participant_id,stage,target_ids_json,
    content,duration_ms,operation_id,status,error,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET status=excluded.status,content=excluded.content,duration_ms=excluded.duration_ms,
      error=excluded.error,created_at=excluded.created_at
    WHERE operation_id=excluded.operation_id AND status IN ('pending','running')`)
    .run(
      o.id,
      councilId,
      o.turnId,
      o.participantId,
      o.stage,
      JSON.stringify(o.targetIds),
      o.content,
      o.durationMs,
      o.operationId,
      o.status,
      o.error ?? null,
      o.createdAt
    )
  if (!result.changes) {
    throw new Error('council_output_already_settled')
  }
}
