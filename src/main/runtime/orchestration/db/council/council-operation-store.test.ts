import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { CouncilService } from '../../../council/council-service'
import type { CouncilTurn } from '../../../../../shared/council/council-types'
import { CouncilParticipantStartParams } from '../../../../../shared/rpc-contract/council-params'
import { output, participant } from '../../../../../shared/council/council-turn.test-fixture'
import { createBlindReviewAssignment } from '../../../../../shared/council/council-blind-review'
import type { CouncilParticipantRequest } from '../../../../../shared/rpc-contract/council-params'
import { CouncilEventStream } from '../../../council/council-event-stream'
import { recoverCouncil } from '../../../council/council-recovery'
import { readCouncilSession, saveCouncilSession } from './council-session-store'
import {
  admitCouncilTurn,
  readCouncilTurn,
  saveCouncilOutput,
  saveCouncilTurn
} from './council-turn-store'
import { readBlindMapping, saveBlindMapping, saveCouncilReview } from './council-review-store'
import {
  reserveCouncilOperation,
  readOperation,
  bindCouncilSend,
  finishCouncilOperation
} from './council-operation-store'

const config = {
  title: 'Review',
  mode: 'discussion',
  participants: [participant('codex'), participant('claude')],
  synthesizerId: 'claude',
  anonymousReview: true
} as const

it('upgrades v58 and retains accepted work across restart without reopening the send', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-council-'))
  const path = join(directory, 'orchestration.db')
  let connection = new OrchestrationDb(path)
  try {
    connection.db.exec('DROP TABLE council_operations; PRAGMA user_version=58')
    connection.close()
    connection = new OrchestrationDb(path)
    const db = connection.db
    expect(db.pragma('user_version', { simple: true })).toBe(59)
    const session = saveCouncilSession(db, { ...config, participants: [...config.participants] })
    const input = { councilId: session.id, idempotencyKey: 'key', prompt: '@codex Question' }
    const { turn } = admitCouncilTurn(db, input)
    expect(admitCouncilTurn(db, input).turn.id).toBe(turn.id)
    expect(() => admitCouncilTurn(db, { ...input, prompt: 'Conflict' })).toThrow(
      'council_idempotency_conflict'
    )
    expect(() => admitCouncilTurn(db, { ...input, idempotencyKey: 'second' })).toThrow(
      'council_busy'
    )
    saveCouncilTurn(db, { ...turn, status: 'running', currentStage: 'drafting' })
    const draft = output('codex', 'drafting', {
      turnId: turn.id,
      operationId: 'op',
      status: 'running',
      content: ''
    })
    saveCouncilOutput(db, session.id, draft)
    const request: CouncilParticipantRequest = {
      ...input,
      turnId: turn.id,
      operationId: 'op',
      participantId: 'codex',
      workspaceId: 'folder:desk',
      workspaceKind: 'folder',
      agent: 'codex',
      stage: 'drafting'
    }
    const { operation } = reserveCouncilOperation(db, request, 'owner', 'local')
    const proof = {
      sessionId: operation.sessionId ?? '',
      clientMessageId: 'message',
      fingerprint: 'hash',
      epoch: 'first',
      fence: 5
    }
    bindCouncilSend(db, 'op', proof)
    expect(() => bindCouncilSend(db, 'op', proof)).toThrow('council_dispatch_already_claimed')
    expect(() => readOperation(db, 'op', 'peer:unrelated')).toThrow()
    connection.close()
    connection = new OrchestrationDb(path)
    const reopened = connection.db
    expect(readCouncilSession(reopened, session.id)).toMatchObject({
      title: 'Review',
      revision: 1,
      participants: [
        { id: 'codex', handle: 'codex' },
        { id: 'claude', handle: 'claude' }
      ],
      synthesizerId: 'claude',
      anonymousReview: true
    })
    expect(reserveCouncilOperation(reopened, request, 'owner', 'local').created).toBe(false)
    expect(() =>
      reserveCouncilOperation(reopened, { ...request, prompt: 'edited' }, 'owner', 'local')
    ).toThrow()
    const events = new CouncilEventStream(reopened)
    await recoverCouncil({ db: reopened, events }, async (op) =>
      op.evidence?.clientMessageId === 'message' && op.evidence.fingerprint === 'hash'
        ? { status: 'completed', content: 'Recovered' }
        : { status: 'failed', error: 'wrong proof' }
    )
    expect(readCouncilTurn(reopened, session.id, turn.id)).toMatchObject({
      status: 'completed',
      finalOutputId: 'drafting-codex',
      outputs: [{ content: 'Recovered' }]
    })
    expect(
      finishCouncilOperation(reopened, operation, { status: 'cancelled', error: 'late' })
    ).toEqual({ status: 'completed', content: 'Recovered' })
    const retry = admitCouncilTurn(reopened, { ...input, idempotencyKey: 'next' }).turn
    reserveCouncilOperation(
      reopened,
      { ...request, turnId: retry.id, operationId: 'unproven' },
      'owner',
      'local'
    )
    await recoverCouncil({ db: reopened, events }, async () => {
      throw new Error('no evidence')
    })
    expect(readOperation(reopened, 'unproven', 'owner').result).toEqual({
      status: 'failed',
      error: 'council_interrupted_unproven'
    })
    expect(readCouncilTurn(reopened, session.id, retry.id)).toMatchObject({
      status: 'failed',
      error: 'council_interrupted'
    })
  } finally {
    connection.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

it('settles a paired turn after invalid ballots with missing votes and a durable final answer', async () => {
  const connection = new OrchestrationDb(':memory:')
  const runtime = new OrcaRuntimeService(null, undefined, {
    orchestrationEnvironmentTransport: {
      resolve: () => ({
        environmentId: 'peer',
        name: 'Peer',
        peerFingerprint: 'server-key',
        pairingRevision: 7
      }),
      hasEnvironment: (id) => id === 'peer',
      call: async (_selector, method, params, _timeout, _envelope, revision) => {
        const meta = { id: 'request', ok: true as const, _meta: { runtimeId: 'remote' } }
        if (revision !== 7) {
          throw new Error('Unpinned remote request')
        }
        if (method === 'status.get') {
          return { ...meta, result: { capabilities: ['council.v1'] } }
        }
        const { stage } = CouncilParticipantStartParams.parse(params)
        return {
          ...meta,
          result: { status: 'completed', content: stage === 'reviewing' ? 'invalid ballot' : stage }
        }
      }
    }
  })
  try {
    const service = new CouncilService(runtime, connection)
    const session = service.save({
      ...config,
      participants: config.participants.map((p) => ({
        ...p,
        workspace: {
          id: 'folder:desk',
          authority: { endpoint: { kind: 'environment', environmentId: 'peer' }, at: 'local' }
        }
      }))
    })
    const finished = new Promise<CouncilTurn>((resolve) => {
      service.events.subscribe(session.id, undefined, ({ event }) => {
        if (event.type === 'turn-completed') {
          resolve(event.turn)
        }
      })
    })
    const submitted = service.submit({
      councilId: session.id,
      idempotencyKey: 'remote',
      prompt: 'Question'
    })
    const completed = await finished
    expect(completed.status).toBe('partial')
    expect(completed.publicReviews?.missingReviewerCount).toBe(2)
    expect(completed.publicReviews?.proposals.map((p) => p.meanScore)).toEqual([null, null])
    expect(completed.outputs.map((o) => o.content)).toEqual([
      'drafting',
      'drafting',
      'discussing',
      'discussing',
      'synthesizing'
    ])
    const stored = readCouncilTurn(connection.db, session.id, submitted.id)
    expect(stored.outputs.find((o) => o.id === stored.finalOutputId)?.content).toBe('synthesizing')
  } finally {
    runtime.stopOrchestrationFederationRelay()
    connection.close()
  }
})

it('keeps ballot text and author mapping out of snapshots and replays only newer events', () => {
  const connection = new OrchestrationDb(':memory:')
  const db = connection.db
  try {
    const session = saveCouncilSession(db, { ...config, participants: [...config.participants] })
    const { turn } = admitCouncilTurn(db, {
      councilId: session.id,
      idempotencyKey: 'key',
      prompt: 'Discuss'
    })
    const drafts = [output('codex'), output('claude')].map((d) => ({ ...d, turnId: turn.id }))
    const { privateMapping } = createBlindReviewAssignment(drafts, session.participants, () => 0)
    saveBlindMapping(db, session.id, turn.id, privateMapping)
    saveCouncilTurn(db, { ...turn, status: 'running', currentStage: 'reviewing' })
    const review = output('codex', 'reviewing', { turnId: turn.id, content: 'private ballot' })
    saveCouncilOutput(db, session.id, review)
    saveCouncilReview(db, session.id, review, review.content, null)
    expect(readBlindMapping(db, turn.id).byLabel['方案 A'].participantId).toBe('claude')
    const events = new CouncilEventStream(db)
    const serialized = JSON.stringify(events.snapshot(session.id))
    expect(serialized).not.toMatch(/private ballot|方案 A|labelByParticipantId/)
    events.publish(session.id, turn.id, { type: 'stage-started', stage: 'reviewing' })
    events.publish(session.id, turn.id, { type: 'stage-started', stage: 'synthesizing' })
    const seq: number[] = []
    const unsubscribe = events.subscribe(session.id, 1, (e) => seq.push(e.seq))
    events.publish(session.id, turn.id, { type: 'turn-cancelled' })
    unsubscribe()
    events.publish(session.id, turn.id, { type: 'turn-cancelled' })
    expect(seq).toEqual([2, 3])
  } finally {
    connection.close()
  }
})

it('cancels active work and rolls back the entire meeting cascade if any delete fails', () => {
  const connection = new OrchestrationDb(':memory:')
  const runtime = new OrcaRuntimeService(null, undefined, {})
  const db = connection.db
  try {
    const service = new CouncilService(runtime, connection)
    const create = () => service.save({ ...config, participants: [...config.participants] })
    const session = create()
    const other = create()
    const councilId = session.id
    const { turn } = admitCouncilTurn(db, { councilId, idempotencyKey: 'key', prompt: 'Question' })
    const drafts = session.participants.map((p) => output(p.id, 'drafting', { turnId: turn.id }))
    const mapping = createBlindReviewAssignment(drafts, session.participants)
    saveBlindMapping(db, councilId, turn.id, mapping.privateMapping)
    const vote = output('codex', 'reviewing', { turnId: turn.id })
    saveCouncilOutput(db, councilId, vote)
    saveCouncilReview(db, councilId, vote, 'private', null)
    const request = {
      councilId,
      turnId: turn.id,
      participantId: 'codex',
      agent: 'codex',
      workspaceKind: 'folder',
      workspaceId: 'folder:desk',
      stage: 'reviewing',
      prompt: 'Review',
      operationId: 'local-op'
    } as const
    reserveCouncilOperation(db, request, 'owner', 'local')
    reserveCouncilOperation(db, { ...request, operationId: 'peer-op' }, 'peer:device', 'local')
    const tables = [
      'participants',
      'turns',
      'outputs',
      'reviews',
      'blind_mappings',
      'operations',
      'events'
    ]
    const counts = () =>
      tables.map(
        (table) =>
          db.prepare(`SELECT COUNT(*) AS n FROM council_${table} WHERE council_id=?`).get(councilId)
            ?.n
      )
    db.exec(
      "CREATE TRIGGER refuse_delete BEFORE DELETE ON council_sessions BEGIN SELECT RAISE(ABORT, 'stop'); END"
    )
    expect(() => service.deleteCouncil(councilId)).toThrow('stop')
    expect(readCouncilTurn(db, councilId, turn.id).status).toBe('cancelled')
    expect(readOperation(db, 'local-op', 'owner').result.status).toBe('cancelled')
    expect(counts()).toEqual([2, 1, 1, 1, 1, 2, 2])
    db.exec('DROP TRIGGER refuse_delete')
    expect(service.deleteCouncil(councilId)).toEqual({ deleted: true })
    expect(counts()).toEqual([0, 0, 0, 0, 0, 1, 0])
    expect(readOperation(db, 'peer-op', 'peer:device').result.status).toBe('running')
    expect(service.deleteCouncil(councilId)).toEqual({ deleted: false })
    expect(service.list().map((s) => s.id)).toEqual([other.id])
  } finally {
    runtime.stopOrchestrationFederationRelay()
    connection.close()
  }
})
