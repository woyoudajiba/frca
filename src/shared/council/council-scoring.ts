import { labelsForReviewer, type PrivateBlindReviewMapping } from './council-blind-review'
import { validateBlindReview, meanScore, type BlindReviewReply } from './council-review-schema'
import type { BlindProposalScore, PublicBlindReviewSummary } from './council-types'

export type CouncilReviewVote = {
  reviewerParticipantId: string
  reply: BlindReviewReply
}

export function aggregateBlindReviews(
  reviews: readonly CouncilReviewVote[],
  privateMapping: PrivateBlindReviewMapping,
  reviewerParticipantIds: readonly string[]
): { publicReviews: PublicBlindReviewSummary; missingReviewerIds: string[] } {
  const expected = new Set(reviewerParticipantIds)
  const accepted = new Map<string, BlindReviewReply>()
  for (const { reviewerParticipantId: id, reply } of reviews) {
    if (!expected.has(id) || accepted.has(id)) {
      continue
    }
    const { overall_average_score: _discarded, ...payload } = reply
    const valid = validateBlindReview(payload, labelsForReviewer(privateMapping, id))
    if (valid) {
      accepted.set(id, valid)
    }
  }
  const missingReviewerIds = [...expected].filter((id) => !accepted.has(id))
  const replies = [...accepted.values()]
  const byProposal = Map.groupBy(
    replies.flatMap((reply) => reply.evaluations),
    (e) => e.proposal
  )
  const proposals = Object.entries(privateMapping.byLabel).map(([label, author]) => {
    const votes = byProposal.get(label) ?? []
    const excludeAuthor = !privateMapping.allowSelfReview && expected.has(author.participantId)
    return {
      label,
      meanScore: votes.length ? meanScore(votes.map((vote) => vote.total_score)) : null,
      validVoteCount: votes.length,
      expectedVoteCount: expected.size - (excludeAuthor ? 1 : 0),
      flaws: votes.flatMap((vote) => vote.fatal_flaws),
      highlights: votes.flatMap((vote) => vote.highlights_to_adopt)
    }
  })
  return {
    publicReviews: {
      proposals,
      recommendations: replies.map((reply) => reply.recommended_synthesis_direction),
      missingReviewerCount: missingReviewerIds.length
    },
    missingReviewerIds
  }
}

export function revealBlindReview(
  summary: PublicBlindReviewSummary,
  privateMapping: PrivateBlindReviewMapping
): (BlindProposalScore & { participantId: string; outputId: string })[] {
  return summary.proposals.map((score) => ({ ...score, ...privateMapping.byLabel[score.label] }))
}
