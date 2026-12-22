import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { appStoreActions } from '@/store/actions'
import { councilClient, watchCouncil } from '@/runtime/council/council-client'
import { CouncilFollowUps } from '@/runtime/council/council-follow-ups'
import { queuedPrompt, readQueue, saveQueue } from './council-queue-storage'

const queues = new Map<string, ReturnType<typeof createQueue>>()

function createQueue(id: string) {
  let visible = false
  let release: (() => void) | undefined
  let restored = false
  let persisted = true
  let retry: { turnId: string; participantId: string } | undefined
  const transport = {
    ...councilClient,
    async get(councilId: string) {
      const snapshot = await councilClient.get(councilId)
      const active = snapshot.turns.find(
        (t) => !t.currentStage && t.outputs.some((o) => o.status === 'running')
      )
      const output = active?.outputs.find((o) => o.status === 'running')
      if (!active || !output) {
        retry = undefined
        return snapshot
      }
      // Retrying a finished slot keeps the original turn status until the new reply lands.
      retry = { turnId: active.id, participantId: output.participantId }
      return {
        ...snapshot,
        turns: [
          ...snapshot.turns.filter((t) => t !== active),
          { ...active, status: 'running' as const }
        ]
      }
    },
    cancel: (councilId: string, turnId: string) =>
      retry?.turnId === turnId
        ? councilClient.cancelParticipant({ councilId, ...retry })
        : councilClient.cancel(councilId, turnId)
  }
  const queue = new CouncilFollowUps(
    id,
    transport,
    async (item) => queuedPrompt(item),
    () => {}
  )
  function connect() {
    release?.()
    release = watchCouncil(
      id,
      (frame) => {
        if (visible) {
          appStoreActions.applyCouncilEvent(frame)
        }
        const { event } = frame
        if (
          event.type === 'snapshot' ||
          event.type === 'turn-completed' ||
          event.type === 'turn-cancelled'
        ) {
          void queue.resume()
        }
      },
      () => {
        if (visible) {
          appStoreActions.setCouncilError('connection')
        }
      }
    )
  }
  function sync() {
    if (!id) {
      return
    }
    if (queue.snapshot().items.length || visible) {
      queues.set(id, entry)
      if (!release) {
        connect()
      }
    } else {
      release?.()
      release = undefined
      queues.delete(id)
    }
  }
  const entry = {
    queue,
    persisted: () => persisted,
    mount() {
      visible = true
      if (!restored) {
        restored = true
        for (const item of readQueue(id)) {
          queue.add(item)
        }
        queue.subscribe(() => {
          persisted = saveQueue(id, queue.snapshot().items)
          sync()
        })
      }
      queues.set(id, entry)
      connect()
      return () => {
        visible = false
        sync()
      }
    }
  }
  return entry
}

export function clearPersistedCouncilQueue(id: string) {
  queues.get(id)?.queue.clear()
  saveQueue(id, [])
}

export function usePersistedCouncilQueue(id?: string) {
  const entry = useMemo(() => (id && queues.get(id)) || createQueue(id ?? ''), [id])
  const { queue } = entry
  useEffect(() => {
    if (id) {
      return entry.mount()
    }
    return undefined
  }, [id, entry])
  const state = useSyncExternalStore(queue.subscribe, queue.snapshot)
  return { queue, state, persisted: entry.persisted() }
}
