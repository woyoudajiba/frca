import * as z from 'zod'
import { subscribeRuntimeRpc } from '../rpc/subscriptions/runtime-rpc-subscribe'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { CouncilParticipantSchema } from '../../../../shared/rpc-contract/council-params'
import type { CouncilEventEnvelope } from '../../../../shared/council/council-events'
import type {
  CouncilConfiguration,
  CouncilCancelParticipant,
  CouncilRetryParticipant,
  CouncilDiagnostics,
  CouncilHandoff,
  CouncilHandoffResult,
  CouncilSubmit,
  CouncilRetry,
  CouncilSnapshot
} from '../../../../shared/rpc-contract/council-params'
import type {
  CouncilSession,
  CouncilTurn,
  CouncilParticipant
} from '../../../../shared/council/council-types'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { getRuntimeTargetHostId, hostRouteForAuthority } from '../rpc/targets/runtime-client-target'

export const councilOwner = { kind: 'local' } as const
export const councilClient = {
  list: () => callRuntimeRpc<CouncilSession[]>(councilOwner, 'council.list', {}),
  delete: (councilId: string) =>
    callRuntimeRpc<{ deleted: boolean }>(councilOwner, 'council.delete', { councilId }),
  get: (councilId: string) =>
    callRuntimeRpc<CouncilSnapshot>(councilOwner, 'council.get', { councilId }),
  create: (config: CouncilConfiguration) =>
    callRuntimeRpc<CouncilSession>(councilOwner, 'council.create', config),
  update: (councilId: string, revision: number, configuration: CouncilConfiguration) =>
    callRuntimeRpc<CouncilSession>(councilOwner, 'council.update', {
      councilId,
      revision,
      configuration
    }),
  submit: (request: CouncilSubmit) =>
    callRuntimeRpc<CouncilTurn>(councilOwner, 'council.submit', request),
  cancel: (councilId: string, turnId: string) =>
    callRuntimeRpc<CouncilTurn>(councilOwner, 'council.cancel', { councilId, turnId }),
  retry: (request: CouncilRetry) =>
    callRuntimeRpc<CouncilTurn>(councilOwner, 'council.retry', request),
  cancelParticipant: (request: CouncilCancelParticipant) =>
    callRuntimeRpc<CouncilTurn>(councilOwner, 'council.cancelParticipant', request),
  retryParticipant: (request: CouncilRetryParticipant) =>
    callRuntimeRpc<CouncilTurn>(councilOwner, 'council.retryParticipant', request),
  getDiagnostics: (councilId: string) =>
    callRuntimeRpc<CouncilDiagnostics>(councilOwner, 'council.diagnostics', { councilId }),
  handoff: (request: CouncilHandoff) =>
    callRuntimeRpc<CouncilHandoffResult>(councilOwner, 'council.handoff', request)
}

export async function openCouncilDraft(
  result: CouncilHandoffResult,
  participant: CouncilParticipant,
  text: string
) {
  const { outcome, worktreeId } = result.launch
  if (
    outcome.kind !== 'structured' ||
    worktreeId !== participant.workspace.id ||
    result.launch.prompt?.delivery !== 'draft'
  ) {
    throw new Error('Unexpected Council handoff')
  }
  const { target } = hostRouteForAuthority(participant.workspace.authority)
  const [
    { openExistingStructuredSession },
    { structuredAgentSessionDraftScopeKey },
    { readNativeChatComposerDraft, updateNativeChatComposerDraft }
  ] = await Promise.all([
    import('@/lib/agent-session/open/open-existing-structured-session'),
    import('@/components/native-chat/drafts/native-chat-draft-scope'),
    import('@/components/native-chat/drafts/native-chat-composer-draft-store')
  ])
  const scope = structuredAgentSessionDraftScopeKey(outcome.sessionId)
  const current = readNativeChatComposerDraft(scope)
  if (!current.text && !current.images.length) {
    updateNativeChatComposerDraft(
      scope,
      { text, owner: { workspaceId: worktreeId, executionHostId: getRuntimeTargetHostId(target) } },
      'immediate'
    )
  }
  const opened = await openExistingStructuredSession(
    { workspaceId: worktreeId, sessionId: outcome.sessionId },
    { target, present: () => {} }
  )
  if (opened !== 'activated') {
    throw new Error('Council chat unavailable')
  }
}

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
      z.object({
        type: z.literal('participant-progress'),
        ...participant,
        textPreview: z.string().max(8192).optional(),
        toolLabel: z.string().max(80).optional()
      }),
      z.object({ type: z.literal('participant-failed'), ...participant, error: z.string() }),
      z.object({ type: z.literal('output-ready'), output }),
      z.object({ type: z.literal('review-completed'), summary }),
      z.object({ type: z.literal('turn-completed'), turn }),
      z.object({ type: z.literal('turn-cancelled') })
    ])
  })
})

export function watchCouncil(
  councilId: string,
  receive: (frame: CouncilEventEnvelope) => void,
  onDisconnect: () => void
) {
  let closed = false
  let epoch = 0
  let release: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let cursor: number | undefined
  let delay = 1000
  async function connect() {
    const current = ++epoch
    const active = () => !closed && epoch === current
    function reconnect() {
      if (!active()) {
        return
      }
      epoch++
      release?.()
      release = undefined
      onDisconnect()
      timer = setTimeout(() => void connect(), delay)
      delay = Math.min(15000, delay * 2)
    }
    function onEvent(raw: unknown) {
      if (!active()) {
        return
      }
      const result = envelope.safeParse(raw)
      if (!result.success || result.data.councilId !== councilId) {
        cursor = undefined
        reconnect()
        return
      }
      const frame = result.data
      if (cursor !== undefined && frame.seq < cursor) {
        return
      }
      if (frame.event.type !== 'participant-progress') {
        cursor = frame.seq
      }
      delay = 1000
      receive(frame)
    }
    try {
      const stream = await subscribeRuntimeRpc(
        councilOwner,
        'council.subscribe',
        { councilId, afterSeq: cursor },
        { onEvent, onError: reconnect, onClose: reconnect }
      )
      if (active()) {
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
    closed = true
    clearTimeout(timer)
    release?.()
  }
}
