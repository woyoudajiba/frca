import type { PrivateBlindReviewMapping } from '../../../../../shared/council/council-blind-review'
import type { BlindReviewReply } from '../../../../../shared/council/council-review-schema'
import type { CouncilReviewVote } from '../../../../../shared/council/council-scoring'
import type { CouncilOutput } from '../../../../../shared/council/council-types'
import type { CouncilDb } from './council-schema'

export function saveBlindMapping(
  db: CouncilDb,
  councilId: string,
  turnId: string,
  mapping: PrivateBlindReviewMapping
): void {
  db.prepare(
    'INSERT INTO council_blind_mappings(council_id,turn_id,mapping_json,created_at) VALUES(?,?,?,?)'
  ).run(councilId, turnId, JSON.stringify(mapping), new Date().toISOString())
}

export function readBlindMapping(db: CouncilDb, turnId: string): PrivateBlindReviewMapping {
  const row = db
    .prepare('SELECT mapping_json FROM council_blind_mappings WHERE turn_id=?')
    .get(turnId)
  if (!row) {
    throw new Error('council_missing_review_mapping')
  }
  return JSON.parse(String(row.mapping_json))
}

export function saveCouncilReview(
  db: CouncilDb,
  councilId: string,
  output: CouncilOutput,
  raw: string,
  reply: BlindReviewReply | null
): void {
  db.prepare(`INSERT INTO council_reviews(id,council_id,turn_id,reviewer_participant_id,raw_json,parsed_json,status,error,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(
    output.id,
    councilId,
    output.turnId,
    output.participantId,
    JSON.stringify(raw),
    reply ? JSON.stringify(reply) : null,
    output.status,
    output.error ?? null,
    output.createdAt
  )
}

export function readCouncilReviews(db: CouncilDb, turnId: string): CouncilReviewVote[] {
  return db
    .prepare(
      'SELECT reviewer_participant_id,parsed_json FROM council_reviews WHERE turn_id=? AND parsed_json IS NOT NULL ORDER BY rowid'
    )
    .all(turnId)
    .map((row) => ({
      reviewerParticipantId: String(row.reviewer_participant_id),
      reply: JSON.parse(String(row.parsed_json))
    }))
}
