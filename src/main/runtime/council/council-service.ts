import type {
  CouncilConfiguration,
  CouncilDiagnostics,
  CouncilSubmit,
  CouncilRetry,
  CouncilHandoff
} from '../../../shared/rpc-contract/council-params'
import type { CouncilEventEnvelope, CouncilEvent } from '../../../shared/council/council-events'
import { getRemoteServerUpdaterSnapshot } from '../hosts/management/remote-server-updater'
import { readCustomUpdateFeed } from '../../updater/custom-update-source'
import { readCouncilSession } from '../orchestration/db/council/council-session-store'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { RpcContext } from '../rpc/core'
import type { OrchestrationDb } from '../orchestration/db/orchestration-db'
import { loadOrchestrationDbClass } from '../orchestration/db/orchestration-db-class'
import {
  deleteSession,
  listCouncilSessions,
  saveCouncilSession
} from '../orchestration/db/council/council-session-store'
import { admitCouncilTurn, publicCouncilTurn } from '../orchestration/db/council/council-turn-store'
import { CouncilEventStream } from './council-event-stream'
import { CouncilParticipantExecutor } from './council-participant-executor'
import { CouncilTurnRunner } from './council-turn-runner'
import { recoverCouncil, reconcileCouncilOperation } from './council-recovery'
import { councilHandoff } from './council-handoff'

const services = new WeakMap<OrchestrationDb, Promise<CouncilService>>()

type Progress = Extract<CouncilEvent, { type: 'participant-progress' }>
type Listener = (frame: CouncilEventEnvelope) => void

// Live previews inherit the subscriber's durable cursor, including across snapshot replay.
export class LiveCouncilEvents extends CouncilEventStream {
  private previews = new Map<string, Set<(turnId: string, event: Progress) => void>>()

  override subscribe(councilId: string, afterSeq: number | undefined, emit: Listener) {
    let seq = 0
    let revision = 0
    const unsubscribe = super.subscribe(councilId, afterSeq, (frame) => {
      seq = frame.seq
      revision = frame.revision
      emit(frame)
    })
    const listeners = this.previews.get(councilId) ?? new Set()
    this.previews.set(councilId, listeners)
    const send = (turnId: string, event: Progress) =>
      emit({
        councilId,
        turnId,
        event,
        seq,
        revision,
        timestamp: new Date().toISOString()
      })
    listeners.add(send)
    return () => {
      unsubscribe()
      listeners.delete(send)
      if (!listeners.size) {
        this.previews.delete(councilId)
      }
    }
  }

  override publish(
    councilId: string,
    turnId: string,
    event: Parameters<CouncilEventStream['publish']>[2]
  ) {
    if (event.type !== 'participant-progress') {
      super.publish(councilId, turnId, event)
      return
    }
    const listeners = this.previews.get(councilId)
    if (listeners && event.stage !== 'reviewing') {
      for (const send of listeners) {
        try {
          send(turnId, event)
        } catch {
          listeners.delete(send)
        }
      }
    }
  }
}

const diagnosticCodes = new Set([
  'council_stage_failed',
  'council_invalid_review',
  'council_workspace_unavailable',
  'council_create_unsupported',
  'council_interrupted',
  'council_interrupted_unproven',
  'council_remote_timeout',
  'council_peer_changed',
  'council_peer_unsupported',
  'council_unpaired',
  'council_turn_unproven',
  'council_send_timed_out',
  'council_invalid_output',
  'council_turn_blocked',
  'council_context_replaced',
  'council_message_mismatch'
])

export class CouncilService {
  readonly events: LiveCouncilEvents
  readonly executor: CouncilParticipantExecutor
  readonly runner: CouncilTurnRunner

  constructor(
    private runtime: OrcaRuntimeService,
    private database: OrchestrationDb
  ) {
    this.events = new LiveCouncilEvents(database.db)
    this.executor = new CouncilParticipantExecutor(runtime, database.db)
    this.runner = new CouncilTurnRunner(this)
    database.onClose(() => this.runner.dispose())
  }

  get db() {
    return this.database.db
  }

  save(config: CouncilConfiguration, update?: { councilId: string; revision: number }) {
    const session = saveCouncilSession(this.db, config, update)
    this.events.publish(session.id, '', { type: 'snapshot' })
    return session
  }

  async diagnostics(councilId: string): Promise<CouncilDiagnostics> {
    const { db } = this
    readCouncilSession(db, councilId)
    const errors = db
      .prepare(`SELECT stage,error FROM (
      SELECT stage,error,created_at AS stamp FROM council_outputs
        WHERE council_id=? AND status='failed'
      UNION ALL SELECT NULL,error,updated_at FROM council_turns
        WHERE council_id=? AND error IS NOT NULL
    ) ORDER BY stamp DESC LIMIT 12`)
      .all(councilId, councilId)
    const { appVersion } = await getRemoteServerUpdaterSnapshot(this.runtime.getRuntimeId())
    return {
      appVersion:
        /^\d{1,8}\.\d{1,8}\.\d{1,10}(?:-(?:dev|rc|hourly|adhoc|beta)(?:\.\d{1,14})?)?$/.test(
          appVersion
        )
          ? appVersion
          : 'unknown',
      platform: process.platform,
      updateSource: readCustomUpdateFeed()?.provider ?? 'disabled',
      recentErrors: errors.map(({ stage, error }) => ({
        stage:
          stage === 'drafting' ||
          stage === 'discussing' ||
          stage === 'synthesizing' ||
          stage === 'reviewing'
            ? stage
            : null,
        code: diagnosticCodes.has(String(error)) ? String(error) : 'council_execution_failed'
      }))
    }
  }

  list() {
    return listCouncilSessions(this.db)
  }

  deleteCouncil(councilId: string) {
    const retry = this.runner.standalone(councilId)
    if (retry) {
      const output = retry.outputs.find((o) => o.status === 'running' || o.status === 'pending')
      if (output) {
        this.runner.cancelParticipant({
          councilId,
          turnId: retry.id,
          participantId: output.participantId,
          stage: output.stage
        })
      }
    }
    const active = this.db
      .prepare("SELECT id FROM council_turns WHERE council_id=? AND status IN ('queued','running')")
      .get(councilId)
    if (active) {
      this.runner.stop(councilId, String(active.id))
    }
    return { deleted: deleteSession(this.db, councilId) }
  }

  submit(input: CouncilSubmit | CouncilRetry) {
    if (this.runner.standalone(input.councilId)) {
      throw new Error('council_busy')
    }
    const { created, turn } = admitCouncilTurn(this.db, input)
    if (created) {
      this.events.publish(turn.councilId, turn.id, { type: 'snapshot' })
      this.runner.start(turn)
    }
    return publicCouncilTurn(turn)
  }

  handoff(ctx: RpcContext, input: CouncilHandoff) {
    return councilHandoff(this.db, ctx, input)
  }
}

export async function councilForRuntime(runtime: OrcaRuntimeService): Promise<CouncilService> {
  await loadOrchestrationDbClass()
  const database = runtime.getOrchestrationDb()
  let ready = services.get(database)
  if (!ready) {
    const service = new CouncilService(runtime, database)
    ready = recoverCouncil(service, (op) => reconcileCouncilOperation(runtime, op))
      .then(() => {
        service.runner.recoverRetries()
        return service
      })
      .catch((error) => {
        services.delete(database)
        throw error
      })
    services.set(database, ready)
  }
  return ready
}
