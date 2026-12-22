import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const reviewPayload = lazyZodSchema(() => {
  const text = z.string().trim().min(1)
  return z.strictObject({
    evaluations: z
      .array(
        z.strictObject({
          proposal: z.string().min(1),
          total_score: z.number().int().min(0).max(100),
          fatal_flaws: z.array(text),
          highlights_to_adopt: z.array(text)
        })
      )
      .min(1),
    recommended_synthesis_direction: text
  })
})

export type BlindReviewReply = z.output<typeof reviewPayload> & { overall_average_score: number }

export function blindReviewJsonSchema(expectedLabels: readonly string[]) {
  const evaluation = reviewPayload.shape.evaluations.element.extend({
    proposal: z.enum(expectedLabels)
  })
  return z.toJSONSchema(
    reviewPayload.extend({
      evaluations: z.array(evaluation).length(expectedLabels.length)
    })
  )
}

export function validateBlindReview(
  value: unknown,
  expectedLabels: readonly string[]
): BlindReviewReply | null {
  const result = reviewPayload.safeParse(value)
  if (!result.success) {
    return null
  }
  const { evaluations } = result.data
  const remaining = new Set(expectedLabels)
  if (
    remaining.size !== expectedLabels.length ||
    evaluations.length !== expectedLabels.length ||
    !evaluations.every(({ proposal }) => remaining.delete(proposal))
  ) {
    return null
  }
  return {
    ...result.data,
    overall_average_score: meanScore(evaluations.map((e) => e.total_score))
  }
}

export function meanScore(scores: readonly number[]): number {
  return Math.round((scores.reduce((sum, score) => sum + score, 0) * 10) / scores.length) / 10
}

// An unterminated string in an earlier candidate must not swallow a later ballot.
function objectAt(text: string, start: number): string | null {
  let depth = 0
  let quoted = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (quoted && ch === '\\') {
      i++
    } else if (ch === '"') {
      quoted = !quoted
    } else if (!quoted && ch === '{') {
      depth++
    } else if (!quoted && ch === '}') {
      if (--depth === 0) {
        return text.slice(start, i + 1)
      }
    }
  }
  return null
}

export function parseBlindReviewReply(
  rawText: string,
  expectedLabels: readonly string[]
): BlindReviewReply | null {
  const starts = /\{\s*"(?:evaluations|recommended_synthesis_direction)"\s*:/g
  for (const match of rawText.matchAll(starts)) {
    const candidate = objectAt(rawText, match.index)
    if (!candidate) {
      continue
    }
    let value: unknown
    try {
      value = JSON.parse(candidate)
    } catch {
      continue
    }
    const reply = validateBlindReview(value, expectedLabels)
    if (reply) {
      return reply
    }
  }
  return null
}
