import type { AgentJournalSnapshot } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { readAgentJournalTurnOutcome } from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { rootAssistantProse } from '../../../shared/agent-session/requests/structured-agent-session-assistant-prose'
import { structuredAgentSessionTurnReply } from '../../../shared/agent-session/requests/structured-agent-session-turn-reply'
import { structuredAgentSessionSendTurn } from '../../../shared/structured-agent-session-send-turn'
import {
  observeStructuredSend,
  type StructuredSendObservationHost
} from '../../native-chat/agent-session-wire/delivery/structured-agent-session-send-observation'
import type { CouncilSendEvidence } from '../orchestration/db/council/council-operation-store'

function placedCouncilTurn(journal: AgentJournalSnapshot, proof: CouncilSendEvidence) {
  if (journal.sessionId !== proof.sessionId || journal.cursor.epoch !== proof.epoch) {
    throw new Error('council_context_replaced')
  }
  const submissions = journal.submissions.filter(
    (s) =>
      s.clientMessageId === proof.clientMessageId || s.queuedMessageId === proof.clientMessageId
  )
  if (!submissions.length || submissions.some((s) => s.payloadFingerprint !== proof.fingerprint)) {
    throw new Error('council_message_mismatch')
  }
  return structuredAgentSessionSendTurn(journal, proof)
}

export function councilReply(journal: AgentJournalSnapshot, proof: CouncilSendEvidence) {
  const placed = placedCouncilTurn(journal, proof)
  if (
    placed.kind !== 'turn' ||
    placed.turn.state !== 'completed' ||
    readAgentJournalTurnOutcome(placed.turn) !== 'success'
  ) {
    throw new Error('council_turn_unproven')
  }
  const { prose } = structuredAgentSessionTurnReply(journal.items, placed.itemId)
  if (!prose.trim() || prose.length > 256000) {
    throw new Error('council_invalid_output')
  }
  return { content: prose, itemId: placed.itemId }
}

export async function observeCouncilReply(
  host: StructuredSendObservationHost,
  proof: CouncilSendEvidence,
  signal?: AbortSignal
): Promise<string> {
  const observed = await observeStructuredSend(
    host,
    proof,
    { withoutToolOutput: true, throughAnchoredTurns: true },
    { signal }
  )
  const reply = councilReply(observed.journal, proof)
  if (observed.card || (await observed.asking(reply.itemId))) {
    throw new Error('council_turn_blocked')
  }
  return reply.content
}

type Preview = { textPreview?: string; toolLabel?: string }

export function councilProgress(
  journal: AgentJournalSnapshot,
  proof: CouncilSendEvidence
): Preview | null {
  const placed = placedCouncilTurn(journal, proof)
  if (placed.kind !== 'turn' || placed.turn.state !== 'running') {
    return null
  }
  let text = ''
  let tool: string | undefined
  for (const item of journal.items) {
    if (item.turnScope?.kind !== 'turn' || item.turnScope.turnItemId !== placed.itemId) {
      continue
    }
    const { body } = item
    if (body.kind === 'tool-call' && body.state === 'running') {
      tool = /^[\w.:-]{1,80}$/.test(body.name) ? body.name : 'Tool'
    } else if (body.kind === 'message' && body.role === 'assistant') {
      const prose = rootAssistantProse(item)
      if (prose) {
        text = (text ? `${text}\n${prose}` : prose).slice(-8192)
      }
    }
  }
  return { ...(text && { textPreview: text }), ...(tool && { toolLabel: tool }) }
}

export function watchCouncilProgress(
  host: StructuredSendObservationHost,
  proof: CouncilSendEvidence,
  parent: AbortSignal,
  emit: (value: Preview) => void
): () => void {
  return pollCouncilProgress(
    async (signal) => {
      const observed = await observeStructuredSend(
        host,
        proof,
        { withoutToolOutput: true, throughAnchoredTurns: true },
        { signal }
      )
      return observed.card ? null : councilProgress(observed.journal, proof)
    },
    parent,
    emit
  )
}

export function pollCouncilProgress(
  read: (signal: AbortSignal) => Promise<Preview | null>,
  parent: AbortSignal,
  emit: (value: Preview) => void
) {
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, parent])
  let last: Preview = {}
  let timer: ReturnType<typeof setTimeout>
  async function sample() {
    if (signal.aborted) {
      return
    }
    try {
      const next = await read(signal)
      if (
        !signal.aborted &&
        next &&
        (next.textPreview !== last.textPreview || next.toolLabel !== last.toolLabel)
      ) {
        last = next
        emit(next)
      }
    } catch {
      // Only the final observation decides whether a reply is proven.
    }
    if (!signal.aborted) {
      timer = setTimeout(sample, 350)
    }
  }
  timer = setTimeout(sample, 350)
  return () => {
    controller.abort()
    clearTimeout(timer)
  }
}
