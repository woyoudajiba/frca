import { escapeRegex } from '../text/regex-escaping'
import { COUNCIL_AGENT_ALIASES } from './council-participant-identity'
import { isCompletedCouncilOutput } from './council-reference-resolution'
import type { CouncilOutput, CouncilParticipant } from './council-types'

export type PrivateBlindReviewMapping = {
  byLabel: Record<string, { participantId: string; outputId: string }>
  labelByParticipantId: Record<string, string>
  labelByOutputId: Record<string, string>
  allowSelfReview: boolean
}

export type BlindReviewPacket = {
  reviewerEvaluatesProposalIds: string[]
  proposals: { label: string; content: string }[]
}

export function councilIdentityScrubber(
  participants: readonly CouncilParticipant[]
): (text: string) => string {
  const identifiers = participants.flatMap((p) => {
    const { endpoint, at } = p.workspace.authority
    return [
      p.id,
      p.handle,
      p.displayName,
      p.agent,
      p.model,
      p.workspace.id,
      p.workspaceLabel,
      ...(endpoint.kind === 'environment'
        ? [endpoint.environmentId, `runtime:${endpoint.environmentId}`]
        : []),
      ...(at === 'local' ? [] : [at, at.slice(4)])
    ]
  })
  const names = new Set([
    ...COUNCIL_AGENT_ALIASES.flat(),
    'OpenAI',
    'Anthropic',
    'Google',
    'Claude Code',
    'DeepSeek Harness',
    '审美大脑',
    '综合大脑',
    '代码大脑',
    'aesthetic_director',
    'codereviewer',
    ...identifiers.map((value) => value?.trim() ?? '').filter(Boolean)
  ])
  const alternatives = [...names].sort((a, b) => b.length - a.length).map(escapeRegex)
  const identity = new RegExp(
    `(?<![a-z0-9_])@{0,2}(?:${alternatives.join('|')})(?![a-z0-9_])`,
    'gi'
  )
  return (text) => text.replace(identity, '匿名')
}

function proposalLabel(index: number): string {
  let letters = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  }
  return `方案 ${letters}`
}

export function labelsForReviewer(
  mapping: PrivateBlindReviewMapping,
  reviewerId: string
): string[] {
  return Object.keys(mapping.byLabel).filter(
    (label) => mapping.allowSelfReview || mapping.byLabel[label].participantId !== reviewerId
  )
}

export function createBlindReviewAssignment(
  drafts: readonly CouncilOutput[],
  participants: readonly CouncilParticipant[],
  rng: () => number = Math.random,
  { allowSelfReview = false }: { allowSelfReview?: boolean } = {}
): {
  privateMapping: PrivateBlindReviewMapping
  packetsByReviewerId: Record<string, BlindReviewPacket>
} {
  const shuffled = drafts.filter(
    (draft) => draft.stage === 'drafting' && isCompletedCouncilOutput(draft)
  )
  const authors = new Set(shuffled.map((draft) => draft.participantId))
  const reviewers = participants.filter((p) => authors.has(p.id))
  if (
    shuffled.length < 2 ||
    authors.size !== shuffled.length ||
    new Set(shuffled.map((draft) => draft.id)).size !== shuffled.length ||
    new Set(shuffled.map((draft) => draft.turnId)).size !== 1 ||
    new Set(reviewers.map((p) => p.id)).size !== authors.size ||
    reviewers.length !== authors.size
  ) {
    throw new Error('Blind review requires at least two distinct drafts from one Council turn')
  }
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    if (!Number.isInteger(j) || j < 0 || j > i) {
      throw new RangeError('Blind review RNG must return a number in [0, 1)')
    }
    const swap = shuffled[j]
    shuffled[j] = shuffled[i]
    shuffled[i] = swap
  }
  const scrub = councilIdentityScrubber(participants)
  const proposals = shuffled.map((draft, i) => ({
    label: proposalLabel(i),
    content: scrub(draft.content)
  }))
  const privateMapping: PrivateBlindReviewMapping = {
    byLabel: Object.fromEntries(
      shuffled.map((draft, i) => [
        proposals[i].label,
        { participantId: draft.participantId, outputId: draft.id }
      ])
    ),
    labelByParticipantId: Object.fromEntries(
      shuffled.map((draft, i) => [draft.participantId, proposals[i].label])
    ),
    labelByOutputId: Object.fromEntries(shuffled.map((draft, i) => [draft.id, proposals[i].label])),
    allowSelfReview
  }
  const packetsByReviewerId = Object.fromEntries(
    reviewers.map(({ id }) => {
      const labels = new Set(labelsForReviewer(privateMapping, id))
      return [
        id,
        {
          reviewerEvaluatesProposalIds: [...labels],
          proposals: proposals.filter(({ label }) => labels.has(label))
        }
      ]
    })
  )
  return { privateMapping, packetsByReviewerId }
}
