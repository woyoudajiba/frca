import { randomUUID } from 'node:crypto'
import { ensureUniqueParticipantHandles } from '../../../../../shared/council/council-participant-identity'
import type { CouncilSession } from '../../../../../shared/council/council-types'
import {
  CouncilCreateParams,
  CouncilParticipantSchema,
  type CouncilConfiguration
} from '../../../../../shared/rpc-contract/council-params'
import { councilTransaction, type CouncilDb } from './council-schema'
import { COUNCIL_OWNER } from './council-operation-store'

export function deleteSession(db: CouncilDb, councilId: string): boolean {
  return councilTransaction(db, () => {
    if (!db.prepare('SELECT 1 FROM council_sessions WHERE id=?').get(councilId)) {
      return false
    }
    db.prepare('DELETE FROM council_events WHERE council_id=?').run(councilId)
    // A paired runtime can independently supply the same council ID.
    db.prepare('DELETE FROM council_operations WHERE council_id=? AND owner_key=?').run(
      councilId,
      COUNCIL_OWNER
    )
    db.prepare('DELETE FROM council_reviews WHERE council_id=?').run(councilId)
    db.prepare('DELETE FROM council_blind_mappings WHERE council_id=?').run(councilId)
    db.prepare('DELETE FROM council_outputs WHERE council_id=?').run(councilId)
    db.prepare('DELETE FROM council_turns WHERE council_id=?').run(councilId)
    db.prepare('DELETE FROM council_participants WHERE council_id=?').run(councilId)
    return !!db.prepare('DELETE FROM council_sessions WHERE id=?').run(councilId).changes
  })
}

export function readCouncilSession(db: CouncilDb, id: string): CouncilSession {
  const row = db.prepare('SELECT * FROM council_sessions WHERE id=?').get(id)
  if (!row) {
    throw new Error('council_not_found')
  }
  const participants = db
    .prepare('SELECT * FROM council_participants WHERE council_id=? ORDER BY sort_order')
    .all(id)
    .map((p) =>
      CouncilParticipantSchema.parse({
        id: p.id,
        handle: p.handle,
        displayName: p.display_name,
        workspace: JSON.parse(String(p.workspace_json)),
        workspaceLabel: p.workspace_label ?? undefined,
        workspaceKind: p.workspace_kind,
        agent: p.agent,
        model: p.model ?? undefined,
        effort: p.effort ?? undefined,
        enabled: !!p.enabled,
        role: { preset: p.role_preset, instruction: p.role_instruction }
      })
    )
  return {
    id,
    title: String(row.title),
    mode: 'discussion',
    synthesizerId: String(row.synthesizer_id),
    anonymousReview: !!row.anonymous_review,
    revision: Number(row.revision),
    participants,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

export function listCouncilSessions(db: CouncilDb): CouncilSession[] {
  return db
    .prepare('SELECT id FROM council_sessions ORDER BY updated_at DESC, rowid DESC')
    .all()
    .map((row) => readCouncilSession(db, String(row.id)))
}

export function saveCouncilSession(
  db: CouncilDb,
  input: CouncilConfiguration,
  update?: { councilId: string; revision: number }
): CouncilSession {
  const config = CouncilCreateParams.parse(input)
  const id = update?.councilId ?? randomUUID()
  const now = new Date().toISOString()
  return councilTransaction(db, () => {
    if (update) {
      const result = db
        .prepare(`UPDATE council_sessions SET title=?,synthesizer_id=?,anonymous_review=?,
        revision=revision+1,updated_at=? WHERE id=? AND revision=?
        AND NOT EXISTS(SELECT 1 FROM council_turns WHERE council_id=? AND status IN ('queued','running'))`)
        .run(
          config.title,
          config.synthesizerId,
          Number(config.anonymousReview),
          now,
          id,
          update.revision,
          id
        )
      if (!result.changes) {
        throw new Error('council_busy_or_stale_revision')
      }
      db.prepare('DELETE FROM council_participants WHERE council_id=?').run(id)
    } else {
      db.prepare(`INSERT INTO council_sessions(id,title,mode,synthesizer_id,anonymous_review,revision,created_at,updated_at)
        VALUES(?,?,?,?,?,1,?,?)`).run(
        id,
        config.title,
        config.mode,
        config.synthesizerId,
        Number(config.anonymousReview),
        now,
        now
      )
    }
    const insert =
      db.prepare(`INSERT INTO council_participants(council_id,id,sort_order,handle,display_name,workspace_json,
      workspace_label,workspace_kind,agent,model,effort,role_preset,role_instruction,enabled)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    ensureUniqueParticipantHandles(config.participants).forEach((p, i) => {
      insert.run(
        id,
        p.id,
        i,
        p.handle,
        p.displayName,
        JSON.stringify(p.workspace),
        p.workspaceLabel ?? null,
        p.workspaceKind,
        p.agent,
        p.model ?? null,
        p.effort ?? null,
        p.role.preset,
        p.role.instruction,
        Number(p.enabled)
      )
    })
    return readCouncilSession(db, id)
  })
}
