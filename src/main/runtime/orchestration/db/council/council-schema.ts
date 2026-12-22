import type { OrchestrationDbConnection } from '../orchestration-db'

export const COUNCIL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS council_sessions (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode='discussion'),
  synthesizer_id TEXT NOT NULL, anonymous_review INTEGER NOT NULL, revision INTEGER NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS council_participants (
  council_id TEXT NOT NULL REFERENCES council_sessions(id), id TEXT NOT NULL, sort_order INTEGER NOT NULL,
  handle TEXT NOT NULL COLLATE NOCASE, display_name TEXT NOT NULL, workspace_json TEXT NOT NULL,
  workspace_label TEXT, workspace_kind TEXT NOT NULL, agent TEXT NOT NULL, model TEXT, effort TEXT,
  role_preset TEXT NOT NULL, role_instruction TEXT NOT NULL, enabled INTEGER NOT NULL,
  PRIMARY KEY(council_id,id), UNIQUE(council_id,handle)
);
CREATE TABLE IF NOT EXISTS council_turns (
  id TEXT PRIMARY KEY, council_id TEXT NOT NULL REFERENCES council_sessions(id), idempotency_key TEXT NOT NULL,
  retry_of TEXT, prompt TEXT NOT NULL, status TEXT NOT NULL, current_stage TEXT, frozen_participants_json TEXT NOT NULL,
  effective_participant_ids_json TEXT NOT NULL, effective_synthesizer_id TEXT NOT NULL,
  mentioned_participant_ids_json TEXT NOT NULL, references_json TEXT NOT NULL, anonymous_review INTEGER NOT NULL,
  public_reviews_json TEXT, final_output_id TEXT, fallback_output_id TEXT, synthesis_error TEXT, error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(council_id,idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS council_one_active_turn ON council_turns(council_id)
  WHERE status IN ('queued','running');
CREATE TABLE IF NOT EXISTS council_outputs (
  id TEXT PRIMARY KEY, council_id TEXT NOT NULL, turn_id TEXT NOT NULL REFERENCES council_turns(id),
  participant_id TEXT NOT NULL, stage TEXT NOT NULL, target_ids_json TEXT NOT NULL, content TEXT NOT NULL,
  duration_ms INTEGER NOT NULL, operation_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, error TEXT,
  created_at TEXT NOT NULL, UNIQUE(turn_id,stage,participant_id)
);
CREATE TABLE IF NOT EXISTS council_reviews (
  id TEXT PRIMARY KEY, council_id TEXT NOT NULL, turn_id TEXT NOT NULL REFERENCES council_turns(id),
  reviewer_participant_id TEXT NOT NULL, raw_json TEXT NOT NULL, parsed_json TEXT, status TEXT NOT NULL,
  error TEXT, created_at TEXT NOT NULL, UNIQUE(turn_id,reviewer_participant_id)
);
CREATE TABLE IF NOT EXISTS council_blind_mappings (
  council_id TEXT NOT NULL, turn_id TEXT PRIMARY KEY REFERENCES council_turns(id),
  mapping_json TEXT NOT NULL, created_at TEXT NOT NULL
);
-- Paired participants own operations without a local copy of the originating meeting.
CREATE TABLE IF NOT EXISTS council_operations (
  operation_id TEXT PRIMARY KEY, council_id TEXT NOT NULL, turn_id TEXT NOT NULL,
  participant_id TEXT NOT NULL, stage TEXT NOT NULL, host_id TEXT NOT NULL, owner_key TEXT NOT NULL,
  request_hash TEXT NOT NULL, session_id TEXT UNIQUE, client_message_id TEXT, fingerprint TEXT,
  epoch TEXT, fence INTEGER, peer_fingerprint TEXT, pairing_revision INTEGER,
  status TEXT NOT NULL, error TEXT, result_text TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS council_live_operations ON council_operations(turn_id)
  WHERE status IN ('pending','running');
CREATE TABLE IF NOT EXISTS council_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, council_id TEXT NOT NULL, turn_id TEXT NOT NULL,
  revision INTEGER NOT NULL, timestamp TEXT NOT NULL, event_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS council_event_cursor ON council_events(council_id,seq);
`

export type CouncilDb = OrchestrationDbConnection['db']

export function councilTransaction<T>(db: CouncilDb, write: () => T): T {
  db.exec('SAVEPOINT council_write')
  try {
    const result = write()
    db.exec('RELEASE council_write')
    return result
  } catch (error) {
    db.exec('ROLLBACK TO council_write')
    db.exec('RELEASE council_write')
    throw error
  }
}
