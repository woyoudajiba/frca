import {
  CouncilParticipantStartParams,
  type CouncilParticipantRequest,
  type CouncilParticipantResult
} from '../../../shared/rpc-contract/council-params'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { CouncilDb } from '../orchestration/db/council/council-schema'
import {
  reserveCouncilOperation,
  readOperation,
  finishCouncilOperation,
  type CouncilOperation,
  type SettledParticipant
} from '../orchestration/db/council/council-operation-store'
import { executeLocalParticipant } from './council-local-executor'
import { executeRemoteParticipant } from './council-remote-executor'

export function councilFailure(error: unknown): SettledParticipant {
  const code =
    error instanceof Error && /^council_[a-z0-9_]+$/.test(error.message)
      ? error.message
      : 'council_execution_failed'
  return { status: 'failed', error: code }
}

export const cancelled = { status: 'cancelled', error: 'council_cancelled' } as const

export class CouncilParticipantExecutor {
  private active = new Map<string, AbortController>()
  private closed = false

  dispose() {
    this.closed = true
    for (const controller of this.active.values()) {
      controller.abort()
    }
  }
  constructor(
    private runtime: OrcaRuntimeService,
    private db: CouncilDb
  ) {}

  start(input: CouncilParticipantRequest, ownerKey: string, hostId: string) {
    const request = CouncilParticipantStartParams.parse(input)
    const { created, operation } = reserveCouncilOperation(this.db, request, ownerKey, hostId)
    const completion = created ? this.run(operation, request) : Promise.resolve(operation.result)
    return { result: operation.result, completion }
  }

  get(operationId: string, ownerKey: string): CouncilParticipantResult {
    return readOperation(this.db, operationId, ownerKey).result
  }

  cancel(operationId: string, ownerKey: string): CouncilParticipantResult {
    const op = readOperation(this.db, operationId, ownerKey)
    this.active.get(operationId)?.abort()
    return finishCouncilOperation(this.db, op, cancelled)
  }

  private async run(op: CouncilOperation, request: CouncilParticipantRequest) {
    const controller = new AbortController()
    this.active.set(op.operationId, controller)
    let result: SettledParticipant
    try {
      result =
        op.hostId === 'local'
          ? {
              status: 'completed',
              content: await executeLocalParticipant(
                this.runtime,
                this.db,
                op,
                request,
                controller.signal
              )
            }
          : await executeRemoteParticipant(this.runtime, this.db, op, request, controller.signal)
    } catch (error) {
      result = councilFailure(error)
    } finally {
      this.active.delete(op.operationId)
    }
    return this.closed
      ? cancelled
      : finishCouncilOperation(this.db, op, controller.signal.aborted ? cancelled : result)
  }
}
