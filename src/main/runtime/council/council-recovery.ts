import { COUNCIL_RUNTIME_CAPABILITY } from '../../../shared/council/council-runtime-capabilities'
import { planNextCouncilStage } from '../../../shared/council/council-state-machine'
import { requireStructuredHostUnlessShuttingDown } from '../../bots/bot-structured-host'
import type { OrcaRuntimeService } from '../orca-runtime'
import {
  COUNCIL_OWNER,
  finishCouncilOperation,
  pendingCouncilOperations,
  readOperation,
  type CouncilOperation,
  type SettledParticipant
} from '../orchestration/db/council/council-operation-store'
import { readCouncilTurn } from '../orchestration/db/council/council-turn-store'
import { checkedCouncilPeer, remoteOperation } from './council-remote-executor'
import { cancelLocalParticipant } from './council-local-executor'
import { observeCouncilReply } from './council-turn-observation'
import {
  settleCouncilOutput,
  summarizeCouncilReviews,
  type CouncilExecution
} from './council-stage-runner'
import { finishTurn } from './council-turn-runner'

const interrupted = { status: 'failed', error: 'council_interrupted_unproven' } as const

// Recovery has no dispatch path. A missing receipt can never authorize a second send.
export async function reconcileCouncilOperation(
  runtime: OrcaRuntimeService,
  op: CouncilOperation
): Promise<SettledParticipant> {
  if (op.peer) {
    const peer = await checkedCouncilPeer(runtime, op.peer.environmentId, [
      COUNCIL_RUNTIME_CAPABILITY
    ])
    if (
      peer.peerFingerprint !== op.peer.peerFingerprint ||
      peer.pairingRevision !== op.peer.pairingRevision
    ) {
      return interrupted
    }
    const result = await remoteOperation(runtime, peer, op.operationId, 'get')
    if (result.status !== 'running') {
      return result
    }
    await remoteOperation(runtime, peer, op.operationId, 'cancel')
  } else if (op.evidence && op.hostId === 'local') {
    const host = await requireStructuredHostUnlessShuttingDown(runtime)
    try {
      return { status: 'completed', content: await observeCouncilReply(host, op.evidence) }
    } catch {
      await cancelLocalParticipant(runtime, op).catch(() => undefined)
    }
  }
  return interrupted
}

export async function recoverCouncil(
  execution: Pick<CouncilExecution, 'db' | 'events'>,
  reconcile: (op: CouncilOperation) => Promise<SettledParticipant>
): Promise<void> {
  const { db } = execution
  for (const op of pendingCouncilOperations(db)) {
    const result = await reconcile(op).catch(() => interrupted)
    finishCouncilOperation(db, op, result)
  }
  const active = db
    .prepare("SELECT id,council_id FROM council_turns WHERE status IN ('queued','running')")
    .all()
  for (const row of active) {
    const turn = readCouncilTurn(db, String(row.council_id), String(row.id))
    for (const output of turn.outputs) {
      if (output.status !== 'running' && output.status !== 'pending') {
        continue
      }
      const exists = db
        .prepare(
          'SELECT 1 FROM council_operations WHERE operation_id=? AND owner_key=? AND turn_id=? AND participant_id=? AND stage=?'
        )
        .get(output.operationId, COUNCIL_OWNER, turn.id, output.participantId, output.stage)
      const result = exists
        ? readOperation(db, output.operationId, COUNCIL_OWNER).result
        : interrupted
      settleCouncilOutput(db, turn, output, result)
    }
    if (turn.currentStage === 'reviewing' && !turn.publicReviews) {
      summarizeCouncilReviews(db, turn)
    }
    const plan = planNextCouncilStage(turn)
    finishTurn(
      execution,
      turn,
      plan.kind === 'finish' && plan.status !== 'failed'
        ? plan
        : {
            kind: 'finish',
            status: 'failed',
            error: 'council_interrupted',
            finalOutputId: null,
            fallbackOutputId: null
          }
    )
  }
}
