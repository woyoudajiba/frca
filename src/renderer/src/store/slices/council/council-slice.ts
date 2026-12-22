import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { StateCreator } from 'zustand'
import type { AppState } from '../../types'
import { replaceRecordEntries } from '../../record-transitions/keyed-record-transitions'
import { reuseEqualJson } from '../../../../../shared/reuse-equal-json'
import type { CouncilSession } from '../../../../../shared/council/council-types'
import { councilKey, type CouncilSlice, type CouncilTurnView } from './council-slice-contract'
import { reduceCouncilEvent } from './council-event-reducer'

const PIN_KEY = 'orca:council-pinned'

function readPins(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function savePins(ids: string[]) {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(ids))
  } catch {
    // Keep pins in memory when storage is unavailable.
  }
  return ids
}

export const createCouncilSlice: StateCreator<AppState, [], [], CouncilSlice> = (set, get) => ({
  activeCouncilKey: null,
  councilProgressByKey: {},
  controlCouncilParticipant: async (turn, output, action) => {
    const { councilClient } = await import('@/runtime/council/council-client')
    const params = {
      councilId: turn.councilId,
      turnId: turn.id,
      stage: output.stage,
      participantId: output.participantId
    }
    await (action === 'cancel'
      ? councilClient.cancelParticipant(params)
      : councilClient.retryParticipant({ ...params, idempotencyKey: createNonSecureContextUuid() }))
  },
  councilOrder: [],
  pinnedCouncilIds: readPins(),
  toggleCouncilPin: (id) =>
    set(({ pinnedCouncilIds: pins }) => ({
      pinnedCouncilIds: savePins(pins.includes(id) ? pins.filter((p) => p !== id) : [id, ...pins])
    })),
  renameCouncil: async (id, title) => {
    const key = councilKey(id)
    const current = get().councilsByKey[key]
    if (!current || !title.trim() || title.trim() === current.title) {
      return
    }
    const { councilClient } = await import('@/runtime/council/council-client')
    const { mode, participants, synthesizerId } = current
    const updated = await councilClient.update(id, current.revision, {
      title: title.trim(),
      mode,
      participants,
      synthesizerId,
      anonymousReview: false
    })
    set((state) => {
      const session = state.councilsByKey[key]
      return !session || session.revision >= updated.revision
        ? {}
        : {
            councilsByKey: replaceRecordEntries(state.councilsByKey, [[key, updated]])
          }
    })
  },
  deleteCouncil: async (id) => {
    const { councilClient } = await import('@/runtime/council/council-client')
    const { clearPersistedCouncilQueue } = await import('./use-persisted-council-queue')
    clearPersistedCouncilQueue(id)
    await councilClient.delete(id)
    const key = councilKey(id)
    set((state) => {
      const order = state.councilOrder.filter((item) => item !== key)
      const removed = (state.councilTurnKeys[key] ?? []).map((turn) => [turn, null] as const)
      return {
        councilOrder: order,
        pinnedCouncilIds: savePins(state.pinnedCouncilIds.filter((p) => p !== id)),
        councilsByKey: replaceRecordEntries<CouncilSession>(state.councilsByKey, [[key, null]]),
        councilTurnKeys: replaceRecordEntries<string[]>(state.councilTurnKeys, [[key, null]]),
        councilTurnsByKey: replaceRecordEntries<CouncilTurnView>(state.councilTurnsByKey, removed),
        councilSequences: replaceRecordEntries<number>(state.councilSequences, [[key, null]]),
        ...(state.activeCouncilKey === key
          ? {
              councilProgressByKey: {},
              activeCouncilKey: order[0] ?? null,
              councilLoading: order.length > 0,
              councilError: null
            }
          : {})
      }
    })
  },
  councilsByKey: {},
  councilTurnKeys: {},
  councilTurnsByKey: {},
  councilSequences: {},
  councilLoading: false,
  councilError: null,
  setCouncilLoading: (councilLoading) => set({ councilLoading }),
  setCouncilError: (councilError) =>
    set({ councilError, councilLoading: false, ...(councilError && { councilProgressByKey: {} }) }),
  setCouncilList: (sessions) =>
    set((state) => {
      const order = sessions.map((session) => councilKey(session.id))
      const key =
        state.activeCouncilKey && order.includes(state.activeCouncilKey)
          ? state.activeCouncilKey
          : (order[0] ?? null)
      return {
        councilOrder: reuseEqualJson(state.councilOrder, order),
        councilsByKey: replaceRecordEntries(
          state.councilsByKey,
          sessions.map(
            (session, i) =>
              [order[i], reuseEqualJson(state.councilsByKey[order[i]], session)] as const
          )
        ),
        councilProgressByKey: key === state.activeCouncilKey ? state.councilProgressByKey : {},
        activeCouncilKey: key,
        councilLoading: !!key,
        councilError: null
      }
    }),
  selectCouncil: (activeCouncilKey) =>
    set({
      activeCouncilKey,
      councilLoading: !!activeCouncilKey,
      councilError: null,
      councilProgressByKey: {}
    }),
  councilSaved: (session) =>
    set((state) => {
      const key = councilKey(session.id)
      return {
        councilsByKey: replaceRecordEntries(state.councilsByKey, [[key, session]]),
        councilOrder: [key, ...state.councilOrder.filter((id) => id !== key)],
        councilProgressByKey: key === state.activeCouncilKey ? state.councilProgressByKey : {},
        activeCouncilKey: key,
        councilLoading: key !== state.activeCouncilKey,
        councilError: null
      }
    }),
  applyCouncilEvent: (frame) => set((state) => reduceCouncilEvent(state, frame))
})
