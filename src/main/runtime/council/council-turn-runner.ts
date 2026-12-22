import { createHash } from 'node:crypto'
import type {
  CouncilCancelParticipant,
  CouncilRetryParticipant
} from '../../../shared/rpc-contract/council-params'
import type { CouncilTurn, CouncilOutput } from '../../../shared/council/council-types'
import {
  planNextCouncilStage,
  type CouncilStagePlan
} from '../../../shared/council/council-state-machine'
import { councilTransaction } from '../orchestration/db/council/council-schema'
import {
  councilHistory,
  publicCouncilTurn,
  readCouncilTurn,
  saveCouncilOutput,
  saveCouncilTurn
} from '../orchestration/db/council/council-turn-store'
import {
  COUNCIL_OWNER,
  readOperation,
  pendingCouncilOperations
} from '../orchestration/db/council/council-operation-store'
import { cancelled, councilFailure } from './council-participant-executor'
import { completeParticipant, runCouncilStage, type CouncilExecution } from './council-stage-runner'

export function finishTurn(
  execution: Pick<CouncilExecution, 'db' | 'events'>,
  turn: CouncilTurn,
  plan: Extract<CouncilStagePlan, { kind: 'finish' }>
): CouncilTurn {
  const { kind: _kind, ...changes } = plan
  const finished = { ...turn, ...changes, currentStage: null }
  saveCouncilTurn(execution.db, finished)
  const projected = publicCouncilTurn(finished)
  execution.events.publish(
    turn.councilId,
    turn.id,
    plan.status === 'cancelled'
      ? { type: 'turn-cancelled' }
      : { type: 'turn-completed', turn: projected }
  )
  return projected
}

function retryOperationId({ councilId, idempotencyKey }: CouncilRetryParticipant) {
  // The operations table is the durable idempotency index, including after a newer retry.
  const hex = createHash('sha256')
    .update(JSON.stringify(['council.retryParticipant', councilId, idempotencyKey]))
    .digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

type Run = {
  turn: CouncilTurn
  controller: AbortController
  retries: Set<Promise<void>>
}

export class CouncilTurnRunner {
  private runs = new Map<string, Run>()
  constructor(private execution: CouncilExecution) {}

  start(turn: CouncilTurn): void {
    const controller = new AbortController()
    const run: Run = { turn, controller, retries: new Set() }
    this.runs.set(turn.id, run)
    void this.run(run)
      .catch(() => {
        if (!controller.signal.aborted) {
          this.stop(turn.councilId, turn.id, 'council_stage_failed')
        }
      })
      .finally(() => this.release(run))
      .catch((error) => console.error('[council] failed to settle turn', error))
  }

  private release(run: Run) {
    if (this.runs.get(run.turn.id) === run) {
      this.runs.delete(run.turn.id)
    }
  }

  private async run({ turn, controller, retries }: Run) {
    const { signal } = controller
    const history = councilHistory(this.execution.db, turn.councilId).filter(
      (t) => t.id !== turn.id
    )
    while (!signal.aborted) {
      const plan = planNextCouncilStage(turn)
      if (plan.kind === 'finish') {
        return finishTurn(this.execution, turn, plan)
      }
      if (plan.kind === 'wait') {
        throw new Error('council_incomplete_stage')
      }
      await runCouncilStage(this.execution, turn, plan.stage, plan.participantIds, history, signal)
      while (retries.size && !signal.aborted) {
        await Promise.all(retries)
      }
    }
    return undefined
  }

  private active(councilId: string, turnId: string) {
    const run = this.runs.get(turnId)
    return run?.turn.councilId === councilId && !run.controller.signal.aborted ? run : undefined
  }

  standalone(councilId: string) {
    for (const { turn } of this.runs.values()) {
      if (
        turn.councilId === councilId &&
        turn.currentStage === null &&
        turn.outputs.some((o) => o.status === 'running' || o.status === 'pending')
      ) {
        return turn
      }
    }
    return undefined
  }

  cancelParticipant({ councilId, turnId, participantId, stage }: CouncilCancelParticipant) {
    const { db, executor } = this.execution
    const run = this.active(councilId, turnId)
    const turn = run?.turn ?? readCouncilTurn(db, councilId, turnId)
    const output = turn.outputs.find(
      (o) =>
        o.participantId === participantId &&
        (!stage || stage === o.stage) &&
        (o.status === 'running' || o.status === 'pending')
    )
    if (run && output) {
      const result =
        output.status === 'running' ? executor.cancel(output.operationId, COUNCIL_OWNER) : cancelled
      completeParticipant(this.execution, turn, output, result)
    }
    return publicCouncilTurn(readCouncilTurn(db, councilId, turnId))
  }

  retryParticipant(input: CouncilRetryParticipant) {
    const { db, events } = this.execution
    const { councilId, turnId, participantId, stage } = input
    if (stage === 'reviewing') {
      throw new Error('council_retry_ineligible')
    }
    const operationId = retryOperationId(input)
    const current = readCouncilTurn(db, councilId, turnId)
    const existing = db
      .prepare('SELECT * FROM council_operations WHERE operation_id=?')
      .get(operationId)
    if (existing) {
      if (
        existing.owner_key !== COUNCIL_OWNER ||
        existing.council_id !== councilId ||
        existing.turn_id !== turnId ||
        existing.participant_id !== participantId ||
        existing.stage !== stage
      ) {
        throw new Error('council_idempotency_conflict')
      }
      return publicCouncilTurn(current)
    }
    const standalone = current.status !== 'running' && current.status !== 'queued'
    const run: Run | undefined = standalone
      ? { turn: current, controller: new AbortController(), retries: new Set() }
      : this.active(councilId, turnId)
    if (
      !run ||
      (!standalone && current.currentStage !== stage) ||
      this.standalone(councilId) ||
      (standalone &&
        db
          .prepare(
            "SELECT 1 FROM council_turns WHERE council_id=? AND status IN ('queued','running')"
          )
          .get(councilId))
    ) {
      throw new Error('council_busy')
    }
    const { turn, controller, retries } = run
    const index = turn.outputs.findIndex(
      (o) => o.stage === stage && o.participantId === participantId
    )
    const old = turn.outputs[index]
    if (
      !old ||
      old.status === 'running' ||
      old.status === 'pending' ||
      !turn.frozenParticipants.some(
        (p) => p.id === participantId && p.workspace.authority.at === 'local'
      )
    ) {
      throw new Error('council_retry_ineligible')
    }
    if (turn.outputs.filter((o) => o.status === 'running').length >= 4) {
      throw new Error('council_busy')
    }
    const history = councilHistory(db, councilId)
    const prior = history.slice(
      0,
      history.findIndex((t) => t.id === turnId)
    )
    const retry: CouncilOutput = {
      ...old,
      operationId,
      status: 'pending',
      error: undefined,
      content: '',
      durationMs: 0,
      createdAt: new Date().toISOString()
    }
    const changed = db
      .prepare(`UPDATE council_outputs SET operation_id=?,status='pending',error=NULL,content='',duration_ms=0,created_at=?
      WHERE id=? AND operation_id=? AND status IN ('completed','cancelled','failed')`)
      .run(operationId, retry.createdAt, old.id, old.operationId)
    if (!changed.changes) {
      throw new Error('council_busy')
    }
    turn.outputs[index] = retry
    if (standalone) {
      this.runs.set(turnId, run)
    }
    const job = runCouncilStage(
      this.execution,
      turn,
      stage,
      [participantId],
      prior,
      controller.signal,
      retry
    )
      .catch((error) => {
        if (!controller.signal.aborted) {
          completeParticipant(this.execution, turn, retry, councilFailure(error))
        }
      })
      .finally(() => {
        retries.delete(job)
        if (standalone) {
          this.release(run)
        }
      })
    retries.add(job)
    events.publish(councilId, turnId, { type: 'snapshot' })
    return publicCouncilTurn(readCouncilTurn(db, councilId, turnId))
  }

  recoverRetries() {
    const { db } = this.execution
    const rows = db
      .prepare(`SELECT t.id,t.council_id,o.operation_id FROM council_turns t
      JOIN council_outputs o ON t.id=o.turn_id WHERE t.status NOT IN ('queued','running')
      AND o.status IN ('pending','running')`)
      .all()
    for (const row of rows) {
      const turn = readCouncilTurn(db, String(row.council_id), String(row.id))
      const output = turn.outputs.find((o) => o.operationId === row.operation_id)
      if (output) {
        const exists = db
          .prepare(
            'SELECT 1 FROM council_operations WHERE operation_id=? AND owner_key=? AND turn_id=? AND participant_id=? AND stage=?'
          )
          .get(output.operationId, COUNCIL_OWNER, turn.id, output.participantId, output.stage)
        completeParticipant(
          this.execution,
          turn,
          output,
          exists
            ? readOperation(db, output.operationId, COUNCIL_OWNER).result
            : { status: 'failed', error: 'council_interrupted_unproven' }
        )
      }
    }
  }

  stop(councilId: string, turnId: string, error?: string): CouncilTurn {
    const { db, executor } = this.execution
    const turn = readCouncilTurn(db, councilId, turnId)
    if (turn.status !== 'running' && turn.status !== 'queued') {
      return publicCouncilTurn(turn)
    }
    this.active(councilId, turnId)?.controller.abort()
    councilTransaction(db, () => {
      for (const op of pendingCouncilOperations(db, turnId)) {
        if (op.ownerKey === COUNCIL_OWNER) {
          executor.cancel(op.operationId, COUNCIL_OWNER)
        }
      }
      for (const output of turn.outputs) {
        if (output.status === 'pending' || output.status === 'running') {
          output.status = 'cancelled'
          saveCouncilOutput(db, councilId, output)
        }
      }
    })
    return finishTurn(this.execution, turn, {
      kind: 'finish',
      status: error ? 'failed' : 'cancelled',
      finalOutputId: null,
      fallbackOutputId: null,
      ...(error ? { error } : {})
    })
  }

  dispose() {
    for (const { controller } of this.runs.values()) {
      controller.abort()
    }
    this.execution.executor.dispose()
  }
}
