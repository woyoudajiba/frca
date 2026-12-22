import {
  CouncilParticipantStartParams,
  CouncilParticipantGetParams,
  CouncilParticipantCancelParams
} from '../../../../../shared/rpc-contract/council-params'
import { defineMethod, type RpcContext } from '../../core'

const access = { permission: 'workspace', share: 'not-shared' } as const

async function participantHost(ctx: RpcContext) {
  if (
    ctx.callerScope?.kind !== 'runtime-paired' ||
    ctx.caller?.kind !== 'paired-device' ||
    ctx.plugin
  ) {
    throw new Error('council_paired_runtime_required')
  }
  const owner = `peer:${ctx.caller.deviceId}`
  return { owner, executor: (await ctx.runtime.councilService()).executor }
}

export const COUNCIL_PARTICIPANT_METHODS = [
  defineMethod({
    ...access,
    name: 'council.participant.start',
    params: CouncilParticipantStartParams,
    requires: ['accounts'],
    handler: async (params, ctx) => {
      const { owner, executor } = await participantHost(ctx)
      const { result, completion } = executor.start(params, owner, 'local')
      void completion.catch((error) =>
        console.error('[council] participant settlement failed', error)
      )
      return result
    }
  }),
  defineMethod({
    ...access,
    name: 'council.participant.get',
    params: CouncilParticipantGetParams,
    handler: async ({ operationId }, ctx) => {
      const { owner, executor } = await participantHost(ctx)
      return executor.get(operationId, owner)
    }
  }),
  defineMethod({
    ...access,
    name: 'council.participant.cancel',
    params: CouncilParticipantCancelParams,
    handler: async ({ operationId }, ctx) => {
      const { owner, executor } = await participantHost(ctx)
      return executor.cancel(operationId, owner)
    }
  })
] as const
