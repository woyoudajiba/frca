import type { CouncilParticipantRequest } from '../../../shared/rpc-contract/council-params'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredAgentSessionPayloadFingerprint } from '../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { requireStructuredHostUnlessShuttingDown } from '../../bots/bot-structured-host'
import { watchAgentSend } from '../agent-conversations/agent-conversation-wait'
import { createBackgroundStructuredAgentSession } from '../rpc/methods/structured-agent-session-create-background'
import { sendAgentTurn } from '../orchestration/turn-delivery/send-agent-turn'
import { mintAgentSessionOperationId } from '../orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import {
  bindCouncilSend,
  COUNCIL_OWNER,
  type CouncilOperation
} from '../orchestration/db/council/council-operation-store'
import type { CouncilDb } from '../orchestration/db/council/council-schema'
import type { OrcaRuntimeService } from '../orca-runtime'
import { assertCouncilLocation, assertCouncilProvider } from './council-session-policy'
import { observeCouncilReply, watchCouncilProgress } from './council-turn-observation'

function localSessionId(op: CouncilOperation): string | null {
  return op.hostId === 'local' && op.sessionId?.startsWith('council-') ? op.sessionId : null
}

export async function executeLocalParticipant(
  runtime: OrcaRuntimeService,
  db: CouncilDb,
  op: CouncilOperation,
  request: CouncilParticipantRequest,
  signal: AbortSignal
): Promise<string> {
  const sessionId = localSessionId(op)
  assertCouncilProvider(request.agent)
  if (!sessionId) {
    throw new Error('council_session_mismatch')
  }
  const worktree = `id:${request.workspaceId}`
  const support = await runtime
    .getStructuredAgentSessionCreateSupport(worktree, request.agent)
    .catch(() => {
      throw new Error('council_workspace_unavailable')
    })
  if (!support.supported) {
    throw new Error('council_create_unsupported')
  }
  signal.throwIfAborted()
  const host = await requireStructuredHostUnlessShuttingDown(runtime)
  const callerKey = `council:${op.operationId}`
  const created = await createBackgroundStructuredAgentSession({
    runtime,
    ensureHost: async () => host,
    caller: { callerKey },
    worktree,
    agent: request.agent,
    envelope: {
      sessionId,
      clientOperationId: mintAgentSessionOperationId(Date.now()),
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    atRest: true,
    activate: false,
    signal,
    optionsMode: 'replace-model-selection',
    options:
      request.model || request.effort
        ? {
            ...(request.model ? { model: request.model } : {}),
            ...(request.effort ? { effort: request.effort } : {})
          }
        : undefined
  })
  if (!created.ok) {
    throw new Error(`council_create_${created.refusal.code}`)
  }
  const record = host.deps.store.requireWritableRecord(sessionId)
  assertCouncilLocation(request, record.location)
  if (record.provider !== request.agent || created.value.sessionId !== sessionId) {
    throw new Error('council_provider_mismatch')
  }
  const body: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: request.prompt }]
  }
  const { epoch } = await (await host.journalReads(sessionId)).cursor()
  const proof = {
    sessionId,
    clientMessageId: mintAgentSessionOperationId(Date.now()),
    fingerprint: agentSessionSendBodyFingerprint(sessionId, body),
    epoch,
    fence: record.lease.runtimeFence
  }
  signal.throwIfAborted()
  bindCouncilSend(db, op.operationId, proof)
  let completed = false
  let stopProgress: (() => void) | undefined
  try {
    const sent = await sendAgentTurn({
      kind: 'structured-session',
      host,
      callerKey,
      sessionId,
      admissionOnly: true,
      turn: {
        body,
        operationId: proof.clientMessageId,
        expectedRuntimeFence: proof.fence,
        expectedEpoch: epoch,
        delivery: 'queue',
        admitting: () => signal.throwIfAborted(),
        beforeRun: () => signal.throwIfAborted()
      }
    })
    if (sent.kind === 'refused') {
      throw new Error(`council_send_${sent.refusal.code}`)
    }
    signal.throwIfAborted()
    if (op.ownerKey === COUNCIL_OWNER && request.stage !== 'reviewing') {
      const { councilId, turnId, stage, participantId } = request
      const service = await runtime.councilService()
      signal.throwIfAborted()
      stopProgress = watchCouncilProgress(host, proof, signal, (preview) => {
        service.events.publish(councilId, turnId, {
          type: 'participant-progress',
          stage,
          participantId,
          ...preview
        })
      })
    }
    const verdict = await watchAgentSend(
      host,
      { ...proof, operationId: proof.clientMessageId, commandFingerprint: sent.commandFingerprint },
      callerKey,
      600000,
      signal
    )
    signal.throwIfAborted()
    if (verdict.status !== 'done' || verdict.turn !== 'own' || verdict.outcome !== 'success') {
      const reason =
        verdict.status === 'done'
          ? verdict.turn === 'shared'
            ? 'shared'
            : verdict.outcome
          : verdict.status
      throw new Error(`council_send_${reason}`)
    }
    const content = await observeCouncilReply(host, proof, signal)
    completed = true
    return content
  } finally {
    stopProgress?.()
    if (!completed) {
      await cancelLocalParticipant(runtime, op).catch(() => undefined)
    }
    await host.releaseIdleSession(sessionId).catch(() => undefined)
  }
}

export async function cancelLocalParticipant(
  runtime: OrcaRuntimeService,
  op: CouncilOperation
): Promise<void> {
  const sessionId = localSessionId(op)
  if (!sessionId) {
    return
  }
  const host = await requireStructuredHostUnlessShuttingDown(runtime)
  const record = host.deps.store.getRecord(sessionId)
  if (record) {
    await host.cancel(
      { callerKey: `council:${op.operationId}` },
      {
        envelope: {
          sessionId,
          clientOperationId: mintAgentSessionOperationId(Date.now()),
          expectedRuntimeFence: record.lease.runtimeFence,
          payloadFingerprint: structuredAgentSessionPayloadFingerprint({
            method: 'agentSession.cancel',
            sessionId,
            fields: {}
          })
        }
      }
    )
  }
}
