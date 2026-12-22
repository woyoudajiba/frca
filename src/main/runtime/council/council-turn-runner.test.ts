import { expect, it } from 'vitest'
import { participant } from '../../../shared/council/council-turn.test-fixture'
import type { CouncilTurn } from '../../../shared/council/council-types'
import { CouncilParticipantStartParams } from '../../../shared/rpc-contract/council-params'
import { OrchestrationDb } from '../orchestration/db/orchestration-db'
import { OrcaRuntimeService } from '../orca-runtime'
import { CouncilService } from './council-service'

function meeting(connection: OrchestrationDb) {
  const runtime = new OrcaRuntimeService(null, undefined, {
    orchestrationEnvironmentTransport: {
      resolve: () => ({
        environmentId: 'peer',
        name: 'Peer',
        peerFingerprint: 'key',
        pairingRevision: 7
      }),
      hasEnvironment: (id) => id === 'peer',
      call: async (_selector, method, params) => {
        const meta = { id: 'request', ok: true as const, _meta: { runtimeId: 'peer' } }
        if (method === 'status.get') {
          return { ...meta, result: { capabilities: ['council.v1'] } }
        }
        const request = CouncilParticipantStartParams.parse(params)
        return {
          ...meta,
          result: { status: 'completed', content: `${request.participantId} ${request.stage}` }
        }
      }
    }
  })
  const service = new CouncilService(runtime, connection)
  const session = service.save({
    title: 'test',
    mode: 'discussion',
    anonymousReview: false,
    synthesizerId: 'one',
    participants: ['one', 'two'].map((id) =>
      participant(id, {
        agent: 'codex',
        workspace: {
          id: 'folder:desk',
          authority: { endpoint: { kind: 'environment', environmentId: 'peer' }, at: 'local' }
        }
      })
    )
  })
  const councilId = session.id
  function finished() {
    return new Promise<CouncilTurn>((resolve) => {
      const unsubscribe = service.events.subscribe(councilId, undefined, ({ event }) => {
        if (event.type === 'turn-completed') {
          unsubscribe()
          resolve(event.turn)
        }
      })
    })
  }
  return { service, councilId, finished }
}

it('cancels one active participant without closing the sibling or accepting a late result', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const { service, councilId, finished } = meeting(db)
    const done = finished()
    const { id: turnId } = service.submit({ councilId, prompt: 'Discuss', idempotencyKey: 'turn' })
    const stop = service.runner.cancelParticipant({ councilId, turnId, participantId: 'one' })
    expect(stop.outputs.map((o) => o.status)).toEqual(['cancelled', 'running'])
    const turn = await done
    expect(turn.status).toBe('partial')
    expect(turn.outputs.map((o) => [o.status, o.content])).toEqual([
      ['cancelled', ''],
      ['completed', 'two drafting']
    ])
    expect(turn.finalOutputId).toBe(turn.outputs[1].id)
  } finally {
    db.close()
  }
})

it('retries just the requested slot once across duplicate requests and keeps the synthesis intact', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const { service, councilId, finished } = meeting(db)
    const done = finished()
    const { id: turnId } = service.submit({ councilId, prompt: 'Question', idempotencyKey: 'turn' })
    const before = await done
    const retry = {
      councilId,
      turnId,
      participantId: 'one',
      stage: 'discussing',
      idempotencyKey: 'retry'
    } as const
    const retried = finished()
    service.runner.retryParticipant(retry)
    service.runner.retryParticipant(retry)
    const after = await retried
    const replay = service.runner.retryParticipant(retry)
    expect(replay.outputs).toEqual(after.outputs)
    expect(after.outputs).toHaveLength(5)
    expect(after.outputs.map((o, i) => o.operationId !== before.outputs[i].operationId)).toEqual([
      false,
      false,
      true,
      false,
      false
    ])
    expect(after.finalOutputId).toBe(before.finalOutputId)
    expect(after.outputs[4]).toEqual(before.outputs[4])
    expect(after.outputs[2].content).toBe('one discussing')
    expect(db.db.prepare('SELECT COUNT(*) AS n FROM council_operations').get()?.n).toBe(6)
    expect(() => service.runner.retryParticipant({ ...retry, participantId: 'two' })).toThrow(
      'council_idempotency_conflict'
    )
    expect(() => service.runner.retryParticipant({ ...retry, stage: 'reviewing' })).toThrow(
      'council_retry_ineligible'
    )
  } finally {
    db.close()
  }
})

it('keeps previews out of replay and never projects provider error text into diagnostics', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const { service, councilId, finished } = meeting(db)
    const done = finished()
    const { id: turnId } = service.submit({ councilId, prompt: 'private', idempotencyKey: 'turn' })
    const stream = service.events
    const cursor = stream.snapshot(councilId).seq
    const frames: [number, string][] = []
    const off = stream.subscribe(councilId, undefined, (frame) =>
      frames.push([frame.seq, frame.event.type])
    )
    for (const stage of ['drafting', 'reviewing'] as const) {
      stream.publish(councilId, turnId, {
        type: 'participant-progress',
        stage,
        participantId: 'one',
        textPreview: 'private'
      })
    }
    off()
    expect(frames).toEqual([
      [cursor, 'snapshot'],
      [cursor, 'participant-progress']
    ])
    expect(stream.snapshot(councilId).seq).toBe(cursor)
    await done
    db.db
      .prepare("UPDATE council_outputs SET status='failed',error=? WHERE stage='synthesizing'")
      .run('council_secret_private')
    const diagnostics = await service.diagnostics(councilId)
    expect(diagnostics.recentErrors).toEqual([
      { stage: 'synthesizing', code: 'council_execution_failed' }
    ])
    expect(JSON.stringify(diagnostics)).not.toContain('private')
    expect(
      db.db
        .prepare(
          "SELECT COUNT(*) AS n FROM council_events WHERE event_json LIKE '%participant-progress%'"
        )
        .get()?.n
    ).toBe(0)
  } finally {
    db.close()
  }
})

it('keeps a replacement draft inside the stage barrier after cancelling the original send', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const { service, councilId, finished } = meeting(db)
    const done = finished()
    const { id: turnId } = service.submit({ councilId, prompt: 'Discuss', idempotencyKey: 'first' })
    const slot = { councilId, turnId, participantId: 'one', stage: 'drafting' } as const
    service.runner.cancelParticipant(slot)
    const replacement = service.runner.retryParticipant({ ...slot, idempotencyKey: 'second' })
    expect(replacement.outputs.map((o) => o.status)).toEqual(['running', 'running'])
    const final = await done
    expect(final.status).toBe('completed')
    expect(final.outputs.map((o) => o.content)).toEqual([
      'one drafting',
      'two drafting',
      'one discussing',
      'two discussing',
      'one synthesizing'
    ])
    expect(final.outputs[0].operationId).toBe(replacement.outputs[0].operationId)
  } finally {
    db.close()
  }
})

it('restores a settled retry receipt after interruption without repeating the send', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const { service, councilId, finished } = meeting(db)
    const done = finished()
    const { id: turnId } = service.submit({
      councilId,
      prompt: 'Question',
      idempotencyKey: 'first'
    })
    await done
    const retried = finished()
    service.runner.retryParticipant({
      councilId,
      turnId,
      participantId: 'one',
      stage: 'synthesizing',
      idempotencyKey: 'second'
    })
    const result = await retried
    db.db
      .prepare("UPDATE council_outputs SET status='running',content='' WHERE id=?")
      .run(result.finalOutputId)
    service.runner.recoverRetries()
    const [recovered] = service.events.snapshot(councilId).turns
    expect(recovered.outputs.at(-1)?.content).toBe('one synthesizing')
    expect(recovered.status).toBe('completed')
    expect(db.db.prepare('SELECT COUNT(*) AS n FROM council_operations').get()?.n).toBe(6)
  } finally {
    db.close()
  }
})
