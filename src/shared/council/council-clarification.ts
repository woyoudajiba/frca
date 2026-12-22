import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const clarificationSchema = lazyZodSchema(() => {
  const label = z
    .string()
    .trim()
    .min(1)
    .max(300)
    .regex(/^\P{Cc}+$/u)
  const question = z.strictObject({
    id: label.optional(),
    question: label,
    options: z
      .array(label)
      .min(2)
      .max(6)
      .refine((values) => new Set(values).size === values.length),
    multi: z.boolean().default(false)
  })
  return z
    .strictObject({
      title: label.or(z.literal('')).optional(),
      questions: z.array(question).min(1).max(4)
    })
    .transform(({ title, questions }) => ({
      title,
      questions: questions.map((item, index) => ({ ...item, id: item.id ?? `q${index + 1}` }))
    }))
    .refine(({ questions }) => new Set(questions.map((item) => item.id)).size === questions.length)
})

export type CouncilClarification = z.output<typeof clarificationSchema>

function parseCard(raw: string) {
  if (raw.length > 32000) {
    return null
  }
  try {
    const result = clarificationSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : null
  } catch {
    return null
  }
}

export function extractCouncilClarification(markdown: string): {
  clarification: CouncilClarification | null
  proseWithoutClarify: string
} {
  // Track the outer fence so examples inside a code block never become interactive.
  let open: { marker: string; start: number; body: number; clarify: boolean } | undefined
  for (const match of markdown.matchAll(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/gm)) {
    const marker = match[1]
    const info = match[2].trim()
    let start = match.index
    let raw: string
    if (open) {
      if (info || !marker.startsWith(open.marker)) {
        continue
      }
      const block = open
      open = undefined
      if (!block.clarify) {
        continue
      }
      start = block.start
      raw = markdown.slice(block.body, match.index)
    } else if (/^clarify\s*\{/i.test(info) && info.endsWith(marker)) {
      raw = info.slice('clarify'.length, -marker.length)
    } else {
      open = {
        marker,
        start,
        body: start + match[0].length,
        clarify: info.toLowerCase() === 'clarify'
      }
      continue
    }
    const clarification = parseCard(raw)
    if (clarification) {
      const before = markdown.slice(0, start).trimEnd()
      const after = markdown.slice(match.index + match[0].length).replace(/^[\r\n]+/, '')
      return { clarification, proseWithoutClarify: [before, after].filter(Boolean).join('\n\n') }
    }
  }
  return { clarification: null, proseWithoutClarify: markdown }
}
