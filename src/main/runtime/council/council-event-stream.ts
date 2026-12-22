import type { CouncilEvent, CouncilEventEnvelope } from '../../../shared/council/council-events'
import type { CouncilSnapshot } from '../../../shared/rpc-contract/council-params'
import type { CouncilDb } from '../orchestration/db/council/council-schema'
import { readCouncilSession } from '../orchestration/db/council/council-session-store'
import { councilHistory } from '../orchestration/db/council/council-turn-store'

type Listener = (frame: CouncilEventEnvelope) => void

export class CouncilEventStream {
  private listeners = new Map<string, Set<Listener>>()
  constructor(private db: CouncilDb) {}

  snapshot(councilId: string): CouncilSnapshot {
    const session = readCouncilSession(this.db, councilId)
    const seq = Number(
      this.db
        .prepare('SELECT MAX(seq) AS seq FROM council_events WHERE council_id=?')
        .get(councilId)?.seq ?? 0
    )
    return { session, turns: councilHistory(this.db, councilId), seq }
  }

  private snapshotFrame(councilId: string): CouncilEventEnvelope {
    const { session, turns, seq } = this.snapshot(councilId)
    return {
      councilId,
      turnId: turns.at(-1)?.id ?? '',
      seq,
      revision: session.revision,
      timestamp: new Date().toISOString(),
      event: { type: 'snapshot', session, turns }
    }
  }

  publish(
    councilId: string,
    turnId: string,
    event: Exclude<CouncilEvent, { type: 'snapshot' }> | { type: 'snapshot' }
  ): void {
    const revision = Number(
      this.db.prepare('SELECT revision FROM council_sessions WHERE id=?').get(councilId)?.revision
    )
    const timestamp = new Date().toISOString()
    const seq = Number(
      this.db
        .prepare(
          'INSERT INTO council_events(council_id,turn_id,revision,timestamp,event_json) VALUES(?,?,?,?,?)'
        )
        .run(councilId, turnId, revision, timestamp, JSON.stringify(event)).lastInsertRowid
    )
    const listeners = this.listeners.get(councilId)
    if (!listeners?.size) {
      return
    }
    const frame =
      event.type === 'snapshot'
        ? this.snapshotFrame(councilId)
        : { councilId, turnId, seq, revision, timestamp, event }
    for (const listener of listeners) {
      try {
        listener(frame)
      } catch {
        listeners.delete(listener)
      }
    }
  }

  subscribe(councilId: string, afterSeq: number | undefined, emit: Listener): () => void {
    const rows =
      afterSeq === undefined
        ? []
        : this.db
            .prepare(
              'SELECT * FROM council_events WHERE council_id=? AND seq>? ORDER BY seq LIMIT 101'
            )
            .all(councilId, afterSeq)
    // A snapshot marker rehydrates the latest state without copying all prior turns into the log.
    if (
      !rows.length ||
      rows.length > 100 ||
      rows.some((r) => r.event_json === '{"type":"snapshot"}')
    ) {
      emit(this.snapshotFrame(councilId))
    } else {
      for (const row of rows) {
        emit({
          councilId,
          turnId: String(row.turn_id),
          seq: Number(row.seq),
          revision: Number(row.revision),
          timestamp: String(row.timestamp),
          event: JSON.parse(String(row.event_json))
        })
      }
    }
    const listeners = this.listeners.get(councilId) ?? new Set<Listener>()
    this.listeners.set(councilId, listeners)
    listeners.add(emit)
    return () => {
      listeners.delete(emit)
      if (!listeners.size) {
        this.listeners.delete(councilId)
      }
    }
  }
}
