import { randomUUID } from 'node:crypto'
import { CouncilSubscribeParams } from '../../../../../shared/rpc-contract/council-params'
import { defineStreamingMethod, type RpcContext } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'

// Only the coordinator's owner can fan out to its other paired machines.
export function ownerCouncil(ctx: RpcContext) {
  if (
    ctx.plugin ||
    ctx.pairedDeviceId ||
    ctx.caller?.kind === 'paired-device' ||
    (ctx.callerScope && ctx.callerScope.kind !== 'owner')
  ) {
    throw new Error('council_owner_required')
  }
  return ctx.runtime.councilService()
}

export const COUNCIL_SUBSCRIBE = defineStreamingMethod({
  name: 'council.subscribe',
  permission: 'workspace',
  share: 'not-shared',
  params: CouncilSubscribeParams,
  handler: async ({ councilId, afterSeq }, ctx, emit) => {
    const service = await ownerCouncil(ctx)
    const id = `council:${ctx.connectionId ?? 'local'}:${ctx.requestId ?? randomUUID()}`
    let unsubscribe = (): void => {}
    const stream = bindStructuredAgentSessionStream(ctx, id, () => unsubscribe())
    if (!stream.isClosed()) {
      try {
        unsubscribe = service.events.subscribe(councilId, afterSeq, (frame) => {
          if (!stream.isClosed()) {
            emit(frame)
          }
        })
        if (stream.isClosed()) {
          unsubscribe()
        }
      } catch (error) {
        stream.close()
        throw error
      }
    }
  }
})
