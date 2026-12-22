import { setTimeout as delay } from 'node:timers/promises'
import { COUNCIL_RUNTIME_CAPABILITY } from '../../../shared/council/council-runtime-capabilities'
import {
  CouncilParticipantResultSchema,
  type CouncilParticipantRequest
} from '../../../shared/rpc-contract/council-params'
import type { OrcaRuntimeService } from '../orca-runtime'
import {
  bindCouncilPeer,
  type CouncilOperation,
  type CouncilPeer,
  type SettledParticipant
} from '../orchestration/db/council/council-operation-store'
import type { CouncilDb } from '../orchestration/db/council/council-schema'

export async function checkedCouncilPeer(
  runtime: OrcaRuntimeService,
  environmentId: string,
  required: readonly string[],
  signal?: AbortSignal
): Promise<CouncilPeer> {
  if (!(await runtime.isOrchestrationEnvironmentPaired(environmentId))) {
    throw new Error('council_unpaired')
  }
  const server = await runtime.resolveOrchestrationWorkerServer(environmentId)
  if (
    server.sharedHost ||
    server.environmentId !== environmentId ||
    server.pairingRevision === undefined
  ) {
    throw new Error('council_unverified_peer')
  }
  const peer = {
    environmentId,
    peerFingerprint: server.peerFingerprint,
    pairingRevision: server.pairingRevision
  }
  const status = await callCouncilPeer(runtime, peer, 'status.get', undefined, signal)
  if (!status || typeof status !== 'object' || !('capabilities' in status)) {
    throw new Error('council_peer_unsupported')
  }
  const capabilities = status.capabilities
  if (!Array.isArray(capabilities) || required.some((c) => !capabilities.includes(c))) {
    throw new Error('council_peer_unsupported')
  }
  return peer
}

export function callCouncilPeer(
  runtime: OrcaRuntimeService,
  peer: CouncilPeer,
  method: string,
  params: unknown,
  signal?: AbortSignal
) {
  return runtime.callOrchestrationWorkerServer(
    peer.environmentId,
    method,
    params,
    15000,
    undefined,
    { expectedEnvironmentPairingRevision: peer.pairingRevision, signal }
  )
}

export async function remoteOperation(
  runtime: OrcaRuntimeService,
  peer: CouncilPeer,
  operationId: string,
  action: 'get' | 'cancel',
  signal?: AbortSignal
) {
  const answer = await callCouncilPeer(
    runtime,
    peer,
    `council.participant.${action}`,
    { operationId },
    signal
  )
  return CouncilParticipantResultSchema.parse(answer)
}

export function assertCouncilPeerForTurn(
  db: CouncilDb,
  councilId: string,
  turnId: string,
  peer: CouncilPeer
): void {
  const previous = db
    .prepare(`SELECT peer_fingerprint,pairing_revision FROM council_operations
    WHERE council_id=? AND host_id=? AND turn_id=? AND peer_fingerprint IS NOT NULL LIMIT 1`)
    .get(councilId, `runtime:${peer.environmentId}`, turnId)
  if (
    previous &&
    (previous.peer_fingerprint !== peer.peerFingerprint ||
      previous.pairing_revision !== peer.pairingRevision)
  ) {
    throw new Error('council_peer_changed')
  }
}

export async function executeRemoteParticipant(
  runtime: OrcaRuntimeService,
  db: CouncilDb,
  op: CouncilOperation,
  request: CouncilParticipantRequest,
  signal: AbortSignal
): Promise<SettledParticipant> {
  const environmentId = op.hostId.slice('runtime:'.length)
  const peer = await checkedCouncilPeer(
    runtime,
    environmentId,
    [COUNCIL_RUNTIME_CAPABILITY],
    signal
  )
  signal.throwIfAborted()
  assertCouncilPeerForTurn(db, request.councilId, request.turnId, peer)
  bindCouncilPeer(db, op.operationId, peer)
  try {
    let result = CouncilParticipantResultSchema.parse(
      await callCouncilPeer(runtime, peer, 'council.participant.start', request, signal)
    )
    const deadline = Date.now() + 630000
    while (result.status === 'running') {
      if (Date.now() >= deadline) {
        throw new Error('council_remote_timeout')
      }
      await delay(1200, undefined, { signal })
      result = await remoteOperation(runtime, peer, op.operationId, 'get', signal)
    }
    return result
  } catch (error) {
    await remoteOperation(runtime, peer, op.operationId, 'cancel').catch(() => undefined)
    throw error
  }
}
