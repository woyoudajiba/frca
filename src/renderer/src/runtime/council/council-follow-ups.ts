import { reuseEqualJson } from '../../../../shared/reuse-equal-json'
import type { CouncilSession, CouncilTurn } from '../../../../shared/council/council-types'
import type { CouncilMessage } from './council-attachments'
import type { councilClient } from './council-client'

export type FollowUp = CouncilMessage & {
  id: string
  revision: number
  selection: Pick<CouncilSession, 'participants' | 'synthesizerId'>
}
export type FollowUpState = { items: FollowUp[]; sending?: string; failed?: string }
type Transport = Pick<typeof councilClient, 'get' | 'submit' | 'cancel' | 'update'>

function running(turn: CouncilTurn | undefined) {
  return turn?.status === 'queued' || turn?.status === 'running'
}

export class CouncilFollowUps {
  private state: FollowUpState = { items: [] }
  private listeners = new Set<() => void>()
  private draining = false
  private wake = false
  private immediate?: string
  private prepared = new Map<string, string>()
  constructor(
    private councilId: string,
    private client: Transport,
    private stage: (message: CouncilMessage, session: CouncilSession) => Promise<string>,
    private watching: (active: boolean) => void
  ) {}

  snapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(next: FollowUpState) {
    const changed = !!this.state.items.length !== !!next.items.length
    this.state = next
    if (changed) {
      this.watching(!!next.items.length)
    }
    this.listeners.forEach((fn) => fn())
  }

  add(item: FollowUp) {
    if (this.state.items.some((i) => i.id === item.id)) {
      return
    }
    this.set({ ...this.state, items: [...this.state.items, item] })
  }

  remove(id: string) {
    if (this.state.sending === id) {
      return
    }
    this.prepared.delete(id)
    const items = this.state.items.filter((item) => item.id !== id)
    this.set({
      ...this.state,
      items,
      failed: this.state.failed === id ? undefined : this.state.failed
    })
    if (items.length) {
      void this.resume()
    }
  }

  clear() {
    this.prepared.clear()
    this.immediate = undefined
    this.set({ items: [] })
  }

  sendNow(id: string) {
    const item = this.state.items.find((i) => i.id === id)
    if (!item || this.state.sending) {
      return
    }
    this.immediate = id
    this.set({ items: [item, ...this.state.items.filter((i) => i !== item)], sending: id })
    return this.resume()
  }

  private async selectModels(item: FollowUp, session: CouncilSession) {
    const { participants, synthesizerId } = item.selection
    if (
      !session.anonymousReview &&
      synthesizerId === session.synthesizerId &&
      reuseEqualJson(session.participants, participants) === session.participants
    ) {
      return session.revision
    }
    const { revision } = await this.client.update(session.id, session.revision, {
      title: session.title,
      mode: session.mode,
      participants,
      synthesizerId,
      anonymousReview: false
    })
    // Only advance siblings that were queued against the revision we just replaced.
    this.set({
      ...this.state,
      items: this.state.items.map((entry) =>
        entry.revision === session.revision ? { ...entry, revision } : entry
      )
    })
    return revision
  }

  // Only one drain owns cancellation and admission, even when the cancel event beats its RPC.
  async resume() {
    this.wake = true
    if (this.draining) {
      return
    }
    this.draining = true
    try {
      while (this.wake && this.state.items.length && !this.state.failed) {
        this.wake = false
        const item = this.state.items[0]
        const current = () => this.state.items[0]?.id === item.id
        try {
          const { session, turns } = await this.client.get(this.councilId)
          if (!current()) {
            continue
          }
          const latest = turns.at(-1)
          if (running(latest) && this.immediate !== item.id) {
            continue
          }
          if (item.revision !== session.revision) {
            throw new Error('council_stale_revision')
          }
          this.set({ ...this.state, sending: item.id })
          const prompt =
            this.prepared.get(item.id) ??
            (await this.stage(item, { ...session, ...item.selection }))
          if (!current()) {
            continue
          }
          this.prepared.set(item.id, prompt)
          if (latest && running(latest)) {
            const cancelled = await this.client.cancel(this.councilId, latest.id)
            if (cancelled.id !== latest.id || running(cancelled)) {
              throw new Error('council_cancel_unconfirmed')
            }
          }
          if (!current()) {
            continue
          }
          const revision = await this.selectModels(item, session)
          if (!current()) {
            return
          }
          await this.client.submit({
            councilId: this.councilId,
            revision,
            prompt,
            idempotencyKey: item.id
          })
          if (!current()) {
            continue
          }
          this.prepared.delete(item.id)
          this.immediate = undefined
          this.set({ items: this.state.items.slice(1) })
          this.wake = true
        } catch {
          if (current()) {
            this.immediate = undefined
            this.set({ items: this.state.items, failed: item.id })
          }
        }
      }
    } finally {
      this.draining = false
    }
  }
}
