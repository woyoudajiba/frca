import { expect, it } from 'vitest'
import { createBlindReviewAssignment } from './council-blind-review'
import {
  buildBlindReviewPrompt,
  buildDiscussionPrompt,
  buildSynthesisPrompt
} from './council-prompts'
import { resolveCouncilReferences } from './council-reference-resolution'
import { aggregateBlindReviews, revealBlindReview } from './council-scoring'
import { output, participant, turn } from './council-turn.test-fixture'

const participants = [
  participant('writer', {
    displayName: 'Ava (Remote)',
    handle: 'codex-server-a',
    agent: 'codex',
    model: 'gpt-test.2',
    workspace: {
      id: 'repo-one',
      authority: { endpoint: { kind: 'environment', environmentId: 'server-a' }, at: 'ssh:atlas' }
    },
    workspaceLabel: 'Research lab'
  }),
  participant('peer', {
    agent: 'claude',
    role: { preset: 'custom', instruction: 'Ask Ava (Remote)' }
  }),
  participant('critic', { agent: 'gemini' })
]
const drafts = [
  output('writer', 'drafting', {
    content:
      '我是Ava (Remote)，@codex-server-a OpenAI gpt-test.2 runtime:server-a ssh:atlas Research lab repo-one writer'
  }),
  output('peer'),
  output('critic')
]

it('shuffles a copy, round-trips each proposal and excludes the author from its packet', () => {
  let seed = 0
  const rng = () => {
    seed = (5 * seed + 1) % 16
    return seed / 16
  }
  const { privateMapping, packetsByReviewerId } = createBlindReviewAssignment(
    drafts,
    participants,
    rng
  )
  expect(privateMapping.byLabel).toEqual({
    '方案 A': { participantId: 'peer', outputId: 'drafting-peer' },
    '方案 B': { participantId: 'critic', outputId: 'drafting-critic' },
    '方案 C': { participantId: 'writer', outputId: 'drafting-writer' }
  })
  expect(drafts.map((d) => d.id)).toEqual(['drafting-writer', 'drafting-peer', 'drafting-critic'])
  for (const [label, author] of Object.entries(privateMapping.byLabel)) {
    expect(privateMapping.labelByParticipantId[author.participantId]).toBe(label)
    expect(privateMapping.labelByOutputId[author.outputId]).toBe(label)
    const packet = packetsByReviewerId[author.participantId]
    expect(packet.reviewerEvaluatesProposalIds).not.toContain(label)
    expect(packet.proposals.map((p) => p.label)).not.toContain(label)
  }
})

it('removes identity from proposals, roles, questions, history and quoted outputs sent for review', () => {
  const { packetsByReviewerId } = createBlindReviewAssignment(drafts, participants, () => 0)
  const previous = turn({
    status: 'completed',
    prompt: '@codex-server-a',
    outputs: [drafts[0]],
    finalOutputId: 'drafting-writer'
  })
  const packet = packetsByReviewerId.peer
  const prompt = buildBlindReviewPrompt({
    participant: participants[1],
    participants,
    prompt: '@@codex-server-a 和 Claude Code 对比反重力',
    packet,
    history: [previous],
    references: resolveCouncilReferences(['writer'], [previous], participants)
  })
  const identities =
    /writer|peer|critic|ava|codex|openai|gpt-test|server-a|atlas|research lab|repo-one|claude|反重力/i
  expect(JSON.stringify(packet)).not.toMatch(identities)
  expect(prompt).not.toMatch(identities)
  expect(prompt).not.toContain('方案 A')
  expect(prompt).toContain('方案 C')
})

it('keeps identities private until the explicit reveal and supports opt-in self review', () => {
  const { privateMapping, packetsByReviewerId } = createBlindReviewAssignment(
    drafts.slice(0, 2),
    participants,
    () => 0,
    { allowSelfReview: true }
  )
  expect(packetsByReviewerId.writer.reviewerEvaluatesProposalIds).toEqual(['方案 A', '方案 B'])
  const { publicReviews } = aggregateBlindReviews([], privateMapping, ['writer', 'peer'])
  expect(JSON.stringify(turn({ publicReviews }))).not.toMatch(
    /writer|peer|byLabel|privateMapping|drafting-/
  )
  expect(revealBlindReview(publicReviews, privateMapping)[0]).toMatchObject({
    label: '方案 A',
    participantId: 'peer',
    outputId: 'drafting-peer'
  })
  expect(publicReviews.proposals[0]).not.toHaveProperty('participantId')
})

it('binds revealed labels by output ID, without including raw ballots or failed evidence', () => {
  const { privateMapping } = createBlindReviewAssignment(drafts, participants, () => 0)
  const { publicReviews } = aggregateBlindReviews([], privateMapping, ['writer', 'peer', 'critic'])
  const input = {
    participant: participants[0],
    participants,
    prompt: 'Compare',
    drafts: [
      drafts[2],
      drafts[0],
      drafts[1],
      output('peer', 'reviewing', { content: 'private vote' }),
      output('peer', 'drafting', { content: 'discarded', status: 'failed' })
    ]
  }
  const discussion = buildDiscussionPrompt(input)
  const synthesis = buildSynthesisPrompt({
    ...input,
    discussions: [output('peer', 'discussing', { content: 'correction' })],
    publicReviews,
    revealedProposals: revealBlindReview(publicReviews, privateMapping)
  })
  expect(discussion).not.toMatch(/private vote|discarded|方案 A/)
  expect(synthesis).not.toMatch(/private vote|discarded|drafting-peer/)
  expect(synthesis).toContain('### @peer · 方案 A\nAnswer')
  expect(synthesis).toContain('correction')
})

it('keeps labels distinct after Z and rejects duplicate author evidence', () => {
  const roster = Array.from({ length: 27 }, (_, i) => participant(`agent-${i}`))
  const { privateMapping } = createBlindReviewAssignment(
    roster.map((p) => output(p.id)),
    roster,
    () => 0
  )
  expect(Object.keys(privateMapping.byLabel)).toHaveLength(27)
  expect(privateMapping.byLabel['方案 AA'].participantId).toBe('agent-0')
  expect(() => createBlindReviewAssignment([drafts[0], drafts[0]], participants)).toThrow()
})
