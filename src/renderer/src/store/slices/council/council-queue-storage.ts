import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import { CouncilParticipantSchema } from '../../../../../shared/rpc-contract/council-params'
import { displayCouncilPrompt, formatCouncilPrompt } from '@/runtime/council/council-attachments'
import type { FollowUp } from '@/runtime/council/council-follow-ups'

const storageKey = 'orca:council-queue'
export type StagedAttachment = Parameters<typeof formatCouncilPrompt>[1][number]
export type QueuedMessage = FollowUp & { stagedAttachments?: StagedAttachment[] }

const attachments = lazyZodSchema(() =>
  z.array(
    z.object({
      name: z.string(),
      paths: z
        .array(
          z.object({
            for: z.array(z.string()),
            path: z
              .string()
              .min(1)
              .refine((path) => !/^blob:/i.test(path))
          })
        )
        .min(1),
      preview: z.string().max(1000).optional()
    })
  )
)
const savedItem = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(256),
    revision: z.number().int().positive(),
    text: z.string().max(60000),
    selection: z.object({
      participants: z.array(CouncilParticipantSchema).min(1).max(32),
      synthesizerId: z.string().min(1)
    }),
    stagedAttachments: attachments.optional()
  })
)

export function stagedAttachments(prompt: string) {
  const shown = displayCouncilPrompt(prompt)
  if (!shown.files.length) {
    throw new Error('council_attachment_unavailable')
  }
  return attachments.parse(JSON.parse(prompt.slice(shown.text.length).split('\n')[3]))
}

export function queuedPrompt(item: Pick<QueuedMessage, 'text' | 'stagedAttachments'>) {
  return item.stagedAttachments?.length
    ? formatCouncilPrompt(item.text, item.stagedAttachments)
    : item.text
}

function readQueues(): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value))
    }
  } catch {
    // The in-memory queue stays usable when storage is blocked.
  }
  return {}
}

export function readQueue(id: string): QueuedMessage[] {
  const items = readQueues()[id]
  const result = savedItem.array().safeParse(items)
  return result.success ? result.data.map((item) => ({ ...item, files: [] })) : []
}

export function saveQueue(id: string, items: readonly QueuedMessage[]) {
  try {
    const queues = readQueues()
    if (items.length) {
      const rows = items.map((item) => savedItem.parse(item))
      localStorage.setItem(storageKey, JSON.stringify({ ...queues, [id]: rows }))
    } else {
      delete queues[id]
      localStorage.setItem(storageKey, JSON.stringify(queues))
    }
    return true
  } catch {
    return false
  }
}
