import { useMemo, useSyncExternalStore } from 'react'
import { councilClient } from './council-client'
import { subscribeCouncil } from './council-subscription'
import { CouncilFollowUps } from './council-follow-ups'
import { stageCouncilMessage } from './council-attachments'

// Only nonempty queues keep a subscription when their meeting is off screen.
const queues = new Map<string, CouncilFollowUps>()

function createQueue(id: string) {
  let release: (() => void) | undefined
  const queue = new CouncilFollowUps(id, councilClient, stageCouncilMessage, (active) => {
    if (active) {
      queues.set(id, queue)
      release = subscribeCouncil(id, ({ event }) => {
        if (
          event.type === 'snapshot' ||
          event.type === 'turn-completed' ||
          event.type === 'turn-cancelled'
        ) {
          void queue.resume()
        }
      })
    } else {
      release?.()
      release = undefined
      queues.delete(id)
    }
  })
  return queue
}

export function clearCouncilQueue(id: string) {
  queues.get(id)?.clear()
}

export function useCouncilQueue(id?: string) {
  const queue = useMemo(() => (id && queues.get(id)) || createQueue(id ?? ''), [id])
  const state = useSyncExternalStore(queue.subscribe, queue.snapshot)
  return { queue, state }
}
