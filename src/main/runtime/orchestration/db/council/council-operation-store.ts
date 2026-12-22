import { createHash, randomUUID } from 'node:crypto'
import {
  CouncilParticipantResultSchema,
  type CouncilParticipantRequest,
  type CouncilParticipantResult
} from '../../../../../shared/rpc-contract/council-params'
import type { CouncilDb } from './council-schema'

export const COUNCIL_OWNER = 'owner'

export type CouncilSendEvidence = {
  sessionId: string
  clientMessageId: string
  fingerprint: string
  epoch: string
  fence: number
}

export type CouncilPeer = {
  environmentId: string
  peerFingerprint: string
  pairingRevision: number
}

export type CouncilOperation = {
  operationId: string
  ownerKey: string
  hostId: string
  sessionId: string | null
  evidence: CouncilSendEvidence | null
  peer: CouncilPeer | null
  result: CouncilParticipantResult
}

export function readOperation(
  db: CouncilDb,
  operationId: string,
  ownerKey: string
): CouncilOperation {
  const r = db
    .prepare('SELECT * FROM council_operations WHERE operation_id=? AND owner_key=?')
    .get(operationId, ownerKey)
  if (!r) {
    throw new Error('council_operation_unavailable')
  }
  const sessionId = r.session_id ? String(r.session_id) : null
  const hostId = String(r.host_id)
  const result = CouncilParticipantResultSchema.parse(
    r.status === 'completed'
      ? { status: 'completed', content: r.result_text }
      : r.status === 'pending' || r.status === 'running'
        ? { status: 'running' }
        : { status: r.status, error: r.error }
  )
  return {
    operationId,
    ownerKey,
    hostId,
    sessionId,
    result,
    evidence:
      sessionId && r.client_message_id && r.fingerprint && r.epoch && r.fence !== null
        ? {
            sessionId,
            clientMessageId: String(r.client_message_id),
            fingerprint: String(r.fingerprint),
            epoch: String(r.epoch),
            fence: Number(r.fence)
          }
        : null,
    peer:
      r.peer_fingerprint && r.pairing_revision !== null
        ? {
            environmentId: hostId.slice('runtime:'.length),
            peerFingerprint: String(r.peer_fingerprint),
            pairingRevision: Number(r.pairing_revision)
          }
        : null
  }
}

export function reserveCouncilOperation(
  db: CouncilDb,
  request: CouncilParticipantRequest,
  ownerKey: string,
  hostId: string
) {
  const { operationId, councilId, turnId, participantId, stage } = request
  const hash = createHash('sha256')
    .update(
      JSON.stringify(
        [hostId, request],
        [
          'operationId',
          'councilId',
          'turnId',
          'participantId',
          'stage',
          'agent',
          'workspaceId',
          'workspaceKind',
          'model',
          'effort',
          'prompt'
        ]
      )
    )
    .digest('hex')
  const sessionId = hostId === 'local' ? `council-${randomUUID()}` : null
  const now = new Date().toISOString()
  const result = db
    .prepare(`INSERT INTO council_operations(operation_id,council_id,turn_id,participant_id,stage,
    host_id,owner_key,request_hash,session_id,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT(operation_id) DO NOTHING`)
    .run(
      operationId,
      councilId,
      turnId,
      participantId,
      stage,
      hostId,
      ownerKey,
      hash,
      sessionId,
      now,
      now
    )
  if (
    !result.changes &&
    !db
      .prepare(
        'SELECT 1 FROM council_operations WHERE operation_id=? AND owner_key=? AND request_hash=?'
      )
      .get(operationId, ownerKey, hash)
  ) {
    throw new Error('council_operation_conflict')
  }
  return { created: !!result.changes, operation: readOperation(db, operationId, ownerKey) }
}

export function bindCouncilSend(
  db: CouncilDb,
  operationId: string,
  proof: CouncilSendEvidence
): void {
  const result = db
    .prepare(`UPDATE council_operations SET client_message_id=?,fingerprint=?,epoch=?,fence=?,
    status='running',updated_at=? WHERE operation_id=? AND session_id=? AND status='pending'`)
    .run(
      proof.clientMessageId,
      proof.fingerprint,
      proof.epoch,
      proof.fence,
      new Date().toISOString(),
      operationId,
      proof.sessionId
    )
  if (!result.changes) {
    throw new Error('council_dispatch_already_claimed')
  }
}

export function bindCouncilPeer(db: CouncilDb, operationId: string, peer: CouncilPeer): void {
  const result = db
    .prepare(`UPDATE council_operations SET peer_fingerprint=?,pairing_revision=?,status='running',updated_at=?
    WHERE operation_id=? AND host_id=? AND status='pending'`)
    .run(
      peer.peerFingerprint,
      peer.pairingRevision,
      new Date().toISOString(),
      operationId,
      `runtime:${peer.environmentId}`
    )
  if (!result.changes) {
    throw new Error('council_dispatch_already_claimed')
  }
}

export type SettledParticipant = Exclude<CouncilParticipantResult, { status: 'running' }>

export function finishCouncilOperation(
  db: CouncilDb,
  op: CouncilOperation,
  result: SettledParticipant
): CouncilParticipantResult {
  db.prepare(`UPDATE council_operations SET status=?,result_text=?,error=?,updated_at=?
    WHERE operation_id=? AND owner_key=? AND status IN ('pending','running')`).run(
    result.status,
    result.status === 'completed' ? result.content : null,
    result.status === 'completed' ? null : result.error,
    new Date().toISOString(),
    op.operationId,
    op.ownerKey
  )
  return readOperation(db, op.operationId, op.ownerKey).result
}

export function pendingCouncilOperations(db: CouncilDb, turnId?: string): CouncilOperation[] {
  return db
    .prepare(
      "SELECT operation_id,owner_key FROM council_operations WHERE status IN ('pending','running') AND (? IS NULL OR turn_id=?)"
    )
    .all(turnId ?? null, turnId ?? null)
    .map((row) => readOperation(db, String(row.operation_id), String(row.owner_key)))
}
