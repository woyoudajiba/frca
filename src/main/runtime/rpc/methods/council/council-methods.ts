import {
  CouncilCreateParams,
  CouncilListParams,
  CouncilGetParams,
  CouncilDeleteParams,
  CouncilUpdateParams,
  CouncilSubmitParams,
  CouncilCancelParams,
  CouncilRetryParams,
  CouncilCancelParticipantParams,
  CouncilRetryParticipantParams,
  CouncilDiagnosticsParams,
  CouncilHandoffParams
} from '../../../../../shared/rpc-contract/council-params'
import { defineMethod } from '../../core'
import { defineLayoutWriteMethod } from '../../layout-write-method'
import { COUNCIL_PARTICIPANT_METHODS } from './council-participant-methods'
import { COUNCIL_SUBSCRIBE, ownerCouncil } from './council-subscriptions'

const access = { permission: 'workspace', share: 'not-shared' } as const

export const COUNCIL_METHODS = [
  defineMethod({
    ...access,
    name: 'council.create',
    params: CouncilCreateParams,
    handler: async (params, ctx) => (await ownerCouncil(ctx)).save(params)
  }),
  defineMethod({
    ...access,
    name: 'council.list',
    params: CouncilListParams,
    handler: async (_params, ctx) => (await ownerCouncil(ctx)).list()
  }),
  defineMethod({
    ...access,
    name: 'council.get',
    params: CouncilGetParams,
    handler: async ({ councilId }, ctx) => (await ownerCouncil(ctx)).events.snapshot(councilId)
  }),
  defineMethod({
    ...access,
    name: 'council.delete',
    params: CouncilDeleteParams,
    handler: async ({ councilId }, ctx) => (await ownerCouncil(ctx)).deleteCouncil(councilId)
  }),
  defineMethod({
    ...access,
    name: 'council.update',
    params: CouncilUpdateParams,
    handler: async (params, ctx) => (await ownerCouncil(ctx)).save(params.configuration, params)
  }),
  defineMethod({
    ...access,
    name: 'council.submit',
    params: CouncilSubmitParams,
    requires: ['accounts'],
    handler: async (params, ctx) => (await ownerCouncil(ctx)).submit(params)
  }),
  defineMethod({
    ...access,
    name: 'council.retry',
    params: CouncilRetryParams,
    requires: ['accounts'],
    handler: async (params, ctx) => (await ownerCouncil(ctx)).submit(params)
  }),
  defineMethod({
    ...access,
    name: 'council.cancel',
    params: CouncilCancelParams,
    handler: async ({ councilId, turnId }, ctx) =>
      (await ownerCouncil(ctx)).runner.stop(councilId, turnId)
  }),
  defineMethod({
    ...access,
    name: 'council.cancelParticipant',
    params: CouncilCancelParticipantParams,
    handler: async (params, ctx) => (await ownerCouncil(ctx)).runner.cancelParticipant(params)
  }),
  defineMethod({
    ...access,
    name: 'council.retryParticipant',
    params: CouncilRetryParticipantParams,
    requires: ['accounts'],
    handler: async (params, ctx) => (await ownerCouncil(ctx)).runner.retryParticipant(params)
  }),
  defineMethod({
    ...access,
    name: 'council.diagnostics',
    params: CouncilDiagnosticsParams,
    handler: async ({ councilId }, ctx) => (await ownerCouncil(ctx)).diagnostics(councilId)
  }),
  defineLayoutWriteMethod({
    ...access,
    name: 'council.handoff',
    params: CouncilHandoffParams,
    requires: ['accounts'],
    handler: async (params, ctx) => (await ownerCouncil(ctx)).handoff(ctx, params)
  }),
  COUNCIL_SUBSCRIBE,
  ...COUNCIL_PARTICIPANT_METHODS
] as const
