import * as z from 'zod'
import { appStoreActions } from '@/store/actions'
import { subscribeRuntimeRpc } from '../rpc/subscriptions/runtime-rpc-subscribe'
import { councilClient, councilOwner } from './council-client'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { CouncilParticipantSchema } from '../../../../shared/rpc-contract/council-params'
import type { CouncilEventEnvelope } from '../../../../shared/council/council-events'

const envelope = lazyZodSchema(() => {
  const ids = z.array(z.string())
  const stage = z.enum(['drafting', 'discussing', 'reviewing', 'synthesizing'])
  const participant = { stage, participantId: z.string() }
  const output = z.object({
    ...participant,
    id: z.string(),
    turnId: z.string(),
    targetIds: ids,
    content: z.string(),
    durationMs: z.number(),
    operationId: z.string(),
    status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']),
    error: z.string().optional(),
    createdAt: z.string()
  })
  const summary = z.object({
    missingReviewerCount: z.number(),
    recommendations: ids,
    proposals: z.array(
      z.object({
        label: z.string(),
        meanScore: z.number().nullable(),
        validVoteCount: z.number(),
        expectedVoteCount: z.number(),
        flaws: ids,
        highlights: ids
      })
    )
  })
  const base = {
    id: z.string(),
    anonymousReview: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string()
  }
  const session = z.object({
    ...base,
    title: z.string(),
    mode: z.literal('discussion'),
    participants: z.array(CouncilParticipantSchema),
    synthesizerId: z.string(),
    revision: z.number()
  })
  const turn = z.object({
    ...base,
    councilId: z.string(),
    prompt: z.string(),
    status: z.enum(['queued', 'running', 'completed', 'partial', 'cancelled', 'failed']),
    currentStage: stage.nullable(),
    frozenParticipants: z.array(CouncilParticipantSchema),
    effectiveParticipantIds: ids,
    effectiveSynthesizerId: z.string(),
    mentionedParticipantIds: ids,
    references: z.array(
      z.object({
        participantId: z.string(),
        handle: z.string(),
        displayName: z.string(),
        outputId: z.string().nullable(),
        stage: stage.nullable(),
        content: z.string().nullable(),
        missing: z.boolean()
      })
    ),
    outputs: z.array(output),
    publicReviews: summary.nullable(),
    finalOutputId: z.string().nullable(),
    fallbackOutputId: z.string().nullable(),
    synthesisError: z.string().optional(),
    error: z.string().optional()
  })
  return z.object({
    councilId: z.string(),
    turnId: z.string(),
    seq: z.number().int().nonnegative(),
    revision: z.number().int(),
    timestamp: z.string(),
    event: z.discriminatedUnion('type', [
      z.object({ type: z.literal('snapshot'), session, turns: z.array(turn) }),
      z.object({ type: z.literal('stage-started'), stage }),
      z.object({ type: z.literal('participant-started'), ...participant }),
      z.object({ type: z.literal('participant-failed'), ...participant, error: z.string() }),
      z.object({ type: z.literal('output-ready'), output }),
      z.object({ type: z.literal('review-completed'), summary }),
      z.object({ type: z.literal('turn-completed'), turn }),
      z.object({ type: z.literal('turn-cancelled') })
    ])
  })
})

export function subscribeCouncil(
  councilId: string,
  observe?: (frame: CouncilEventEnvelope) => void
): () => void {
  let stopped = false
  let generation = 0
  let release: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let cursor: number | undefined
  let delay = 1000
  async function connect() {
    const stamp = ++generation
    const current = () => !stopped && generation === stamp
    const reconnect = () => {
      if (!current()) {
        return
      }
      generation++
      release?.()
      release = undefined
      if (!observe) {
        appStoreActions.setCouncilError('connection')
      }
      timer = setTimeout(() => void connect(), delay)
      delay = Math.min(15000, delay * 2)
    }
    function receive(raw: unknown) {
      if (!current()) {
        return
      }
      const result = envelope.safeParse(raw)
      if (!result.success || result.data.councilId !== councilId) {
        cursor = undefined
        reconnect()
        return
      }
      const frame: CouncilEventEnvelope = result.data
      if (cursor !== undefined && frame.seq < cursor) {
        return
      }
      cursor = frame.seq
      delay = 1000
      if (observe) {
        observe(frame)
      } else {
        appStoreActions.applyCouncilEvent(frame)
      }
    }
    try {
      if (cursor === undefined) {
        const { session, turns, seq } = await councilClient.get(councilId)
        receive({
          councilId,
          turnId: turns.at(-1)?.id ?? '',
          seq,
          revision: session.revision,
          timestamp: session.updatedAt,
          event: { type: 'snapshot', session, turns }
        })
      }
      if (!current()) {
        return
      }
      const stream = await subscribeRuntimeRpc(
        councilOwner,
        'council.subscribe',
        { councilId, afterSeq: cursor },
        { onEvent: receive, onError: reconnect, onClose: reconnect }
      )
      if (current()) {
        release = stream.unsubscribe
      } else {
        stream.unsubscribe()
      }
    } catch {
      reconnect()
    }
  }
  void connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    release?.()
  }
}
