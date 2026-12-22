import { expect, it } from 'vitest'
import { createBlindReviewAssignment } from './council-blind-review'
import { parseBlindReviewReply } from './council-review-schema'
import { aggregateBlindReviews } from './council-scoring'
import { output, participant } from './council-turn.test-fixture'

function evaluation(proposal: string, score: number) {
  return {
    proposal,
    total_score: score,
    fatal_flaws: ['bad } "condition" {'],
    highlights_to_adopt: ['fast']
  }
}

function reply(...evaluations: ReturnType<typeof evaluation>[]) {
  return { evaluations, recommended_synthesis_direction: 'Combine' }
}

it('skips invalid candidates and extracts the first exact ballot with braces inside strings', () => {
  const payload = reply(evaluation('A', 0), evaluation('B', 100), evaluation('C', 100))
  const raw = [
    'Intro {not json}',
    '{"recommended_synthesis_direction": "unfinished',
    JSON.stringify(reply(evaluation('B', 3))),
    '```json',
    JSON.stringify(payload),
    '```',
    'End {bad}'
  ].join('\n')
  expect(parseBlindReviewReply(raw, ['A', 'B', 'C'])).toEqual({
    ...payload,
    overall_average_score: 66.7
  })
})

it('rejects duplicate, missing, unknown and malformed proposals and extra fields', () => {
  const a = evaluation('A', 42)
  const b = evaluation('B', 99)
  for (const invalid of [
    reply(a, a),
    reply(a),
    reply(a, b, b),
    reply(a, evaluation('X', 2)),
    reply({ ...a, fatal_flaws: [' '] }, b),
    { ...reply(a, b), author: 'provider' },
    { ...reply(a, b), evaluations: [{ ...a, highlights_to_adopt: [3] }, b] },
    { ...reply(a, b), evaluations: [{ ...a, total_score: '0' }, b] }
  ]) {
    expect(parseBlindReviewReply(JSON.stringify(invalid), ['A', 'B'])).toBeNull()
  }
  expect(parseBlindReviewReply('```json\n{broken\n```', ['A'])).toBeNull()
})

it.each([-1, 0.5, 101])('rejects out-of-range or fractional scores (%s)', (score) => {
  expect(parseBlindReviewReply(JSON.stringify(reply(evaluation('A', score))), ['A'])).toBeNull()
})

it('counts each invited ballot once, preserving zero and keeping missing votes unscored', () => {
  const ids = ['one', 'two']
  const { privateMapping } = createBlindReviewAssignment(
    ids.map((id) => output(id)),
    ids.map((id) => participant(id)),
    () => 0
  )
  const vote = {
    reviewerParticipantId: 'one',
    reply: { ...reply(evaluation('方案 A', 0)), overall_average_score: 0 }
  }
  const { publicReviews, missingReviewerIds } = aggregateBlindReviews(
    [
      {
        reviewerParticipantId: 'one',
        reply: { ...vote.reply, evaluations: [evaluation('方案 A', -1)] }
      },
      vote,
      vote,
      { ...vote, reviewerParticipantId: 'two' },
      { ...vote, reviewerParticipantId: 'other' }
    ],
    privateMapping,
    ids
  )
  expect(missingReviewerIds).toEqual(['two'])
  expect(publicReviews.proposals).toMatchObject([
    { label: '方案 A', meanScore: 0, validVoteCount: 1, expectedVoteCount: 1 },
    { label: '方案 B', meanScore: null, validVoteCount: 0, expectedVoteCount: 1 }
  ])
})

it('averages valid scores per proposal with self-vote eligibility reflected in coverage', () => {
  const ids = ['one', 'two', 'three']
  const { privateMapping } = createBlindReviewAssignment(
    ids.map((id) => output(id)),
    ids.map((id) => participant(id)),
    () => 0,
    { allowSelfReview: true }
  )
  const votes = ids.map((id, i) => ({
    reviewerParticipantId: id,
    reply: {
      ...reply(
        evaluation('方案 A', i ? 80 : 82),
        evaluation('方案 B', 60),
        evaluation('方案 C', 99)
      ),
      overall_average_score: 0
    }
  }))
  const { publicReviews } = aggregateBlindReviews(votes, privateMapping, ids)
  expect(publicReviews.proposals[0]).toMatchObject({
    meanScore: 80.7,
    validVoteCount: 3,
    expectedVoteCount: 3
  })
})
