import { expect, it, vi } from 'vitest'
import type {
  AgentJournalSnapshot,
  AgentJournalTurnLifecycle
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { councilProgress, councilReply, pollCouncilProgress } from './council-turn-observation'

const proof = {
  sessionId: 'council-first',
  clientMessageId: 'message',
  epoch: 'initial',
  fingerprint: 'body-hash',
  fence: 1
}

function snapshot(outcome: AgentJournalTurnLifecycle['outcome'] = 'success'): AgentJournalSnapshot {
  const item = { revision: 1, observedAt: 1 }
  const key = agentJournalSubmissionKey('message')
  return {
    sessionId: 'council-first',
    cursor: { epoch: 'initial', sequence: 4 },
    submissions: [
      {
        clientMessageId: 'message',
        fence: 1,
        payloadFingerprint: 'body-hash',
        dispatchState: 'accepted',
        providerItemId: null,
        reason: null,
        submittedAt: 1,
        resolvedAt: 2
      }
    ],
    items: [
      {
        ...item,
        itemId: key,
        sequence: 1,
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Question' }] }
      },
      {
        ...item,
        itemId: 'own',
        sequence: 2,
        body: { kind: 'turn', turnId: 't1', state: 'completed', outcome, userItemId: key }
      },
      {
        ...item,
        itemId: 'answer',
        sequence: 3,
        body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'Verified' }] },
        turnScope: { kind: 'turn', turnItemId: 'own' }
      },
      {
        ...item,
        itemId: 'other',
        sequence: 4,
        body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'Unrelated' }] },
        turnScope: { kind: 'turn', turnItemId: 'another' }
      }
    ]
  }
}

it('reads only the answer scoped to the exact successful send', () => {
  expect(councilReply(snapshot(), proof)).toEqual({ itemId: 'own', content: 'Verified' })
  for (const mismatch of [
    { sessionId: 'other' },
    { epoch: 'replaced' },
    { clientMessageId: 'other' },
    { fingerprint: 'edited' }
  ]) {
    expect(() => councilReply(snapshot(), { ...proof, ...mismatch })).toThrow()
  }
})

it('rejects failed, cancelled, superseded and shared turns even with assistant text', () => {
  for (const outcome of ['failure', 'cancellation', 'superseded'] as const) {
    expect(() => councilReply(snapshot(outcome), proof)).toThrow()
  }
  const shared = snapshot()
  shared.submissions.push({
    ...shared.submissions[0],
    clientMessageId: 'second',
    answeredInTurn: { turnItemId: 'own', via: 'steer' }
  })
  expect(() => councilReply(shared, proof)).toThrow()
})

it('coalesces own prose and only the current tool name, then drops late reads after abort', async () => {
  vi.useFakeTimers()
  try {
    const journal = snapshot()
    const turn = journal.items[1].body
    if (turn.kind !== 'turn') {
      throw new Error('missing turn')
    }
    turn.state = 'running'
    delete turn.outcome
    const tool = {
      kind: 'tool-call',
      name: 'Read',
      state: 'running',
      input: { content: 'private' }
    } as const
    journal.items.push({ ...journal.items[2], itemId: 'call', sequence: 5, body: tool })
    const frames: unknown[] = []
    const controller = new AbortController()
    const stop = pollCouncilProgress(
      async () => councilProgress(journal, proof),
      controller.signal,
      (value) => frames.push(value)
    )
    await vi.advanceTimersByTimeAsync(349)
    expect(frames).toEqual([])
    await vi.advanceTimersByTimeAsync(701)
    expect(frames).toEqual([{ textPreview: 'Verified', toolLabel: 'Read' }])
    journal.items.pop()
    await vi.advanceTimersByTimeAsync(350)
    expect(frames[1]).toEqual({ textPreview: 'Verified' })
    journal.submissions.push({
      ...journal.submissions[0],
      clientMessageId: 'second',
      answeredInTurn: { turnItemId: 'own', via: 'steer' }
    })
    expect(councilProgress(journal, proof)).toBeNull()
    controller.abort()
    journal.submissions.pop()
    journal.items.pop()
    journal.items.pop()
    await vi.advanceTimersByTimeAsync(700)
    stop()
    expect(frames).toHaveLength(2)
  } finally {
    vi.useRealTimers()
  }
})
