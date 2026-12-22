import type { CouncilEventEnvelope } from '../../../../../shared/council/council-events'
import type { CouncilTurn } from '../../../../../shared/council/council-types'
import { reuseEqualJson } from '../../../../../shared/reuse-equal-json'
import { replaceRecordEntries } from '../../record-transitions/keyed-record-transitions'
import {
  councilKey,
  progressKey,
  type CouncilProgress,
  type CouncilState,
  type CouncilTurnView
} from './council-slice-contract'

function upsertOutput(turn: CouncilTurnView, output: CouncilTurn['outputs'][number]) {
  const match = (o: CouncilTurn['outputs'][number]) =>
    o.participantId === output.participantId && o.stage === output.stage
  return turn.outputs.some(match)
    ? turn.outputs.map((o) => (match(o) ? output : o))
    : [...turn.outputs, output]
}

function clearProgress(state: CouncilState, remove: (key: string) => boolean) {
  const changes = Object.keys(state.councilProgressByKey)
    .filter(remove)
    .map((k) => [k, null] as const)
  return changes.length
    ? {
        councilProgressByKey: replaceRecordEntries<CouncilProgress>(
          state.councilProgressByKey,
          changes
        )
      }
    : {}
}

export function reduceCouncilEvent(
  state: CouncilState,
  frame: CouncilEventEnvelope
): Partial<CouncilState> {
  const { event, seq, councilId, turnId } = frame
  const key = councilKey(councilId)
  const last = state.councilSequences[key] ?? -1
  if (state.activeCouncilKey !== key || seq < last) {
    return {}
  }
  const id = `${key}:${turnId}`
  const turn = state.councilTurnsByKey[id]
  if (event.type === 'participant-progress') {
    const { stage, participantId, textPreview, toolLabel } = event
    if (
      stage === 'reviewing' ||
      !turn?.outputs.some(
        (o) => o.participantId === participantId && o.stage === stage && o.status === 'running'
      )
    ) {
      return {}
    }
    const slot = progressKey(councilId, turnId, stage, participantId)
    const old = state.councilProgressByKey[slot]
    if (old?.textPreview === textPreview && old?.toolLabel === toolLabel) {
      return {}
    }
    return {
      councilProgressByKey: replaceRecordEntries<CouncilProgress>(state.councilProgressByKey, [
        [slot, { textPreview, toolLabel }]
      ])
    }
  }
  if (event.type !== 'snapshot' && seq === last) {
    return {}
  }
  const base = {
    councilSequences: replaceRecordEntries(state.councilSequences, [[key, seq]]),
    councilLoading: false,
    councilError: null
  }
  if (event.type === 'snapshot') {
    const ids = event.turns.map((t) => `${key}:${t.id}`)
    const changes = event.turns.map(
      (turn, i) => [ids[i], reuseEqualJson(state.councilTurnsByKey[ids[i]], turn)] as const
    )
    const removed = (state.councilTurnKeys[key] ?? [])
      .filter((id) => !ids.includes(id))
      .map((id) => [id, null] as const)
    const running = new Set(
      event.turns.flatMap((t) =>
        t.outputs
          .filter((o) => o.status === 'running')
          .map((o) => progressKey(councilId, t.id, o.stage, o.participantId))
      )
    )
    return {
      ...base,
      ...clearProgress(state, (k) => !running.has(k)),
      councilsByKey: replaceRecordEntries(state.councilsByKey, [
        [key, reuseEqualJson(state.councilsByKey[key], event.session)]
      ]),
      councilTurnKeys: replaceRecordEntries(state.councilTurnKeys, [
        [key, reuseEqualJson(state.councilTurnKeys[key], ids)]
      ]),
      councilTurnsByKey: replaceRecordEntries<CouncilTurnView>(state.councilTurnsByKey, [
        ...changes,
        ...removed
      ])
    }
  }
  if (!turn) {
    return { councilError: 'connection', councilLoading: false }
  }
  let next: CouncilTurnView
  switch (event.type) {
    case 'stage-started':
      next = { ...turn, status: 'running', currentStage: event.stage, live: {} }
      break
    case 'participant-started':
    case 'participant-failed': {
      const { stage, participantId } = event
      const previous = turn.outputs.find(
        (o) => o.stage === stage && o.participantId === participantId
      )
      const output: CouncilTurn['outputs'][number] = {
        id: previous?.id ?? progressKey(councilId, turnId, stage, participantId),
        turnId,
        stage,
        participantId,
        operationId: previous?.operationId ?? '',
        content: '',
        createdAt: frame.timestamp,
        durationMs: 0,
        targetIds:
          previous?.targetIds ??
          (stage === 'discussing'
            ? turn.outputs
                .filter(
                  (o) =>
                    o.stage === 'drafting' &&
                    o.status === 'completed' &&
                    o.participantId !== participantId
                )
                .map((o) => o.participantId)
            : []),
        status: event.type === 'participant-started' ? 'running' : 'failed',
        ...(event.type === 'participant-failed' && { error: event.error })
      }
      next = {
        ...turn,
        outputs: stage === 'reviewing' ? turn.outputs : upsertOutput(turn, output),
        live: {
          ...turn.live,
          [event.participantId]:
            event.type === 'participant-started'
              ? { status: 'running' }
              : { status: 'failed', error: event.error }
        }
      }
      break
    }
    case 'output-ready': {
      const live = { ...turn.live }
      delete live[event.output.participantId]
      next = { ...turn, live, outputs: upsertOutput(turn, event.output) }
      break
    }
    case 'review-completed':
      next = { ...turn, live: {}, publicReviews: event.summary }
      break
    case 'turn-completed':
      next = reuseEqualJson(turn, event.turn)
      break
    case 'turn-cancelled':
      next = {
        ...turn,
        live: {},
        status: 'cancelled',
        currentStage: null,
        outputs: turn.outputs.map((o) =>
          o.status === 'pending' || o.status === 'running' ? { ...o, status: 'cancelled' } : o
        )
      }
      break
  }
  const settled =
    event.type === 'output-ready'
      ? event.output
      : event.type === 'participant-started' || event.type === 'participant-failed'
        ? event
        : null
  const cleared = clearProgress(state, (k) =>
    settled
      ? k === progressKey(councilId, turnId, settled.stage, settled.participantId)
      : k.startsWith(`${id}:`)
  )
  return {
    ...base,
    ...cleared,
    councilTurnsByKey: replaceRecordEntries(state.councilTurnsByKey, [[id, next]])
  }
}
