import * as z from 'zod'
import type { AgentLaunchResult } from '../agent-launch/contracts/agent-launch-intent'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  COUNCIL_ROLE_PRESETS,
  type CouncilSession,
  type CouncilTurn
} from '../council/council-types'
import { parseAgentSessionOperationTimestamp } from '../agent-session/lifecycle/operations/agent-session-host-authority'
import { isStructuredAgentId } from '../agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'

const id = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(256)
    .refine((s) => s.trim() === s && !s.includes('\0'))
)
const workspaceId = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(8192)
    .refine((s) => !s.includes('\0'))
)
const agentOptions = lazyZodSchema(() =>
  z.strictObject({
    agent: z.string().refine(isStructuredAgentId),
    workspaceKind: z.enum(['git-worktree', 'folder']),
    model: id.optional(),
    effort: id.optional()
  })
)

export const CouncilParticipantSchema = lazyZodSchema(() =>
  agentOptions.extend({
    id,
    handle: z.string().max(128),
    displayName: id,
    workspace: z.strictObject({
      id: workspaceId,
      authority: z.strictObject({
        endpoint: z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('self') }),
          z.strictObject({ kind: z.literal('environment'), environmentId: id })
        ]),
        at: z.union([
          z.literal('local'),
          z.custom<`ssh:${string}`>((v) => typeof v === 'string' && /^ssh:[^\s\0]+$/.test(v))
        ])
      })
    }),
    workspaceLabel: z.string().max(1024).optional(),
    role: z.strictObject({
      preset: z.enum(COUNCIL_ROLE_PRESETS.map((p) => p.id)),
      instruction: z.string().max(6000)
    }),
    enabled: z.boolean()
  })
)

export const CouncilCreateParams = lazyZodSchema(() =>
  z
    .strictObject({
      title: id,
      mode: z.literal('discussion').default('discussion'),
      participants: z.array(CouncilParticipantSchema).min(1).max(32),
      synthesizerId: id,
      anonymousReview: z.boolean().default(false)
    })
    .refine((input) => {
      const ids = new Set(input.participants.map((p) => p.id))
      return (
        ids.size === input.participants.length &&
        ids.has(input.synthesizerId) &&
        input.participants.some((p) => p.enabled)
      )
    }, 'Invalid Council roster or synthesizer')
)

export const CouncilListParams = lazyZodSchema(() => z.strictObject({}))
export const CouncilGetParams = lazyZodSchema(() => z.strictObject({ councilId: id }))
export const CouncilDeleteParams = lazyZodSchema(() => z.strictObject({ councilId: id }))
export const CouncilUpdateParams = lazyZodSchema(() =>
  CouncilGetParams.extend({
    revision: z.number().int().positive(),
    configuration: CouncilCreateParams
  })
)
export const CouncilSubmitParams = lazyZodSchema(() =>
  CouncilGetParams.extend({
    idempotencyKey: id,
    prompt: z
      .string()
      .max(60000)
      .refine((s) => !!s.trim() && !s.includes('\0')),
    revision: z.number().int().positive().optional()
  })
)
export const CouncilCancelParams = lazyZodSchema(() => CouncilGetParams.extend({ turnId: id }))
export const CouncilRetryParams = lazyZodSchema(() =>
  CouncilCancelParams.extend({ idempotencyKey: id })
)
const councilStage = lazyZodSchema(() =>
  z.enum(['drafting', 'discussing', 'reviewing', 'synthesizing'])
)
export const CouncilCancelParticipantParams = lazyZodSchema(() =>
  CouncilCancelParams.extend({ participantId: id, stage: councilStage.optional() })
)
export const CouncilRetryParticipantParams = lazyZodSchema(() =>
  CouncilRetryParams.extend({ participantId: id, stage: councilStage })
)
export const CouncilDiagnosticsParams = lazyZodSchema(() => CouncilGetParams.clone())
export const CouncilSubscribeParams = lazyZodSchema(() =>
  CouncilGetParams.extend({
    afterSeq: z.number().int().nonnegative().optional()
  })
)
export const CouncilHandoffParams = lazyZodSchema(() =>
  CouncilCancelParams.extend({
    participantId: id,
    operationId: z.string().refine((value) => parseAgentSessionOperationTimestamp(value) !== null)
  })
)

export const CouncilParticipantGetParams = lazyZodSchema(() =>
  z.strictObject({ operationId: z.uuid() })
)
export const CouncilParticipantCancelParams = lazyZodSchema(() =>
  CouncilParticipantGetParams.clone()
)
export const CouncilParticipantStartParams = lazyZodSchema(() =>
  agentOptions.extend({
    operationId: z.uuid(),
    councilId: id,
    turnId: id,
    participantId: id,
    workspaceId,
    stage: councilStage,
    prompt: z.string().min(1).max(512000)
  })
)

export const CouncilParticipantResultSchema = lazyZodSchema(() =>
  z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('running') }),
    z.strictObject({ status: z.literal('completed'), content: z.string().min(1).max(256000) }),
    z.strictObject({ status: z.enum(['cancelled', 'failed']), error: z.string().min(1).max(1024) })
  ])
)

export type CouncilConfiguration = z.output<typeof CouncilCreateParams>
export type CouncilSubmit = z.output<typeof CouncilSubmitParams>
export type CouncilRetry = z.output<typeof CouncilRetryParams>
export type CouncilCancelParticipant = z.output<typeof CouncilCancelParticipantParams>
export type CouncilRetryParticipant = z.output<typeof CouncilRetryParticipantParams>
export type CouncilDiagnostics = {
  appVersion: string
  platform: string
  updateSource: 'disabled' | 'generic' | 'github'
  recentErrors: { stage: z.output<typeof councilStage> | null; code: string }[]
}
export type CouncilHandoff = z.output<typeof CouncilHandoffParams>
export type CouncilHandoffResult = { operationId: string; draft: string; launch: AgentLaunchResult }
export type CouncilParticipantRequest = z.output<typeof CouncilParticipantStartParams>
export type CouncilParticipantResult = z.output<typeof CouncilParticipantResultSchema>
export type CouncilSnapshot = { session: CouncilSession; turns: CouncilTurn[]; seq: number }
