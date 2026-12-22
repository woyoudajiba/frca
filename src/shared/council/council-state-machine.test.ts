import { expect, it } from 'vitest'
import {
  canAdvanceStage,
  planNextCouncilStage,
  selectFallbackOutput
} from './council-state-machine'
import { output, turn } from './council-turn.test-fixture'
import type { CouncilStage } from './council-types'

const drafts = [output('two'), output('one')]
const discussion = [...drafts, output('one', 'discussing'), output('two', 'discussing')]
const synthesis = output('two', 'synthesizing')

it('waits for every expected result, including a not-yet-started participant', () => {
  const waiting = turn({
    outputs: [
      output('one'),
      output('one'),
      output('other'),
      output('two', 'drafting', { turnId: 'stale' })
    ]
  })
  expect(canAdvanceStage(waiting)).toBe(false)
  expect(planNextCouncilStage(waiting)).toEqual({ kind: 'wait' })
  for (const status of ['pending', 'running'] as const) {
    const incomplete = turn({ outputs: [output('one'), output('two', 'drafting', { status })] })
    expect(planNextCouncilStage(incomplete)).toEqual({ kind: 'wait' })
  }
})

it('fails with no usable drafts and short-circuits a sole survivor, even with review enabled', () => {
  const failure = output('two', 'drafting', { status: 'failed' })
  expect(
    planNextCouncilStage(turn({ outputs: [failure, output('one', 'drafting', { content: '  ' })] }))
  ).toMatchObject({ kind: 'finish', status: 'failed', finalOutputId: null })
  expect(
    planNextCouncilStage(turn({ outputs: [failure, output('one')], anonymousReview: true }))
  ).toMatchObject({ kind: 'finish', status: 'partial', finalOutputId: 'drafting-one' })
  expect(
    planNextCouncilStage(turn({ effectiveParticipantIds: ['one'], outputs: [output('one')] }))
  ).toMatchObject({ kind: 'finish', status: 'completed', finalOutputId: 'drafting-one' })
})

it.each([true, false])(
  'plans the full pipeline with anonymous review set to %s',
  (anonymousReview) => {
    const input = turn({ anonymousReview, status: 'queued', currentStage: null })
    expect(planNextCouncilStage(input)).toEqual({
      kind: 'start',
      stage: 'drafting',
      participantIds: ['one', 'two']
    })
    const active = turn({ anonymousReview, outputs: drafts })
    expect(planNextCouncilStage(active)).toEqual({
      kind: 'start',
      stage: 'discussing',
      participantIds: ['one', 'two']
    })
    const next = planNextCouncilStage({
      ...active,
      currentStage: 'discussing',
      outputs: discussion
    })
    const synthesize = { kind: 'start', stage: 'synthesizing', participantIds: ['two'] }
    const reviews = [output('one', 'reviewing'), output('two', 'reviewing')]
    if (anonymousReview) {
      expect(next).toEqual({ kind: 'start', stage: 'reviewing', participantIds: ['one', 'two'] })
      expect(
        planNextCouncilStage({
          ...active,
          currentStage: 'reviewing',
          outputs: [...discussion, ...reviews]
        })
      ).toEqual(synthesize)
    } else {
      expect(next).toEqual(synthesize)
    }
    const outputs = [...discussion, ...(anonymousReview ? reviews : []), synthesis]
    expect(planNextCouncilStage({ ...active, currentStage: 'synthesizing', outputs })).toEqual({
      kind: 'finish',
      status: 'completed',
      finalOutputId: 'synthesizing-two',
      fallbackOutputId: null
    })
  }
)

it('only invites successful authors to critique and waits for their reviews even after a failure', () => {
  const third = output('three', 'drafting', { status: 'failed' })
  const active = turn({
    effectiveParticipantIds: ['one', 'two', 'three'],
    anonymousReview: true,
    outputs: [...drafts, third]
  })
  expect(planNextCouncilStage(active)).toEqual({
    kind: 'start',
    stage: 'discussing',
    participantIds: ['one', 'two']
  })
  const reviewing = turn({
    ...active,
    currentStage: 'reviewing',
    outputs: [...discussion, third, output('one', 'reviewing', { status: 'failed' })]
  })
  expect(planNextCouncilStage(reviewing)).toEqual({ kind: 'wait' })
  const outputs = [...reviewing.outputs, output('two', 'reviewing', { status: 'failed' })]
  expect(planNextCouncilStage({ ...reviewing, outputs })).toMatchObject({
    kind: 'start',
    stage: 'synthesizing',
    missingReviewerIds: ['one', 'two']
  })
  expect(
    planNextCouncilStage({
      ...reviewing,
      currentStage: 'synthesizing',
      outputs: [...outputs, synthesis]
    })
  ).toMatchObject({ kind: 'finish', status: 'partial', finalOutputId: 'synthesizing-two' })
})

it('falls back to the synthesizer draft, then frozen order when an external synthesizer fails', () => {
  const active = turn({
    currentStage: 'synthesizing',
    outputs: [...discussion, { ...synthesis, status: 'failed', error: 'offline' }]
  })
  expect(planNextCouncilStage(active)).toEqual({
    kind: 'finish',
    status: 'partial',
    finalOutputId: null,
    fallbackOutputId: 'drafting-two',
    synthesisError: 'offline'
  })
  expect(selectFallbackOutput({ ...active, effectiveSynthesizerId: 'external' })?.id).toBe(
    'drafting-one'
  )
})

const stages: CouncilStage[] = ['drafting', 'discussing', 'reviewing', 'synthesizing']
it.each(stages)('cancellation wins over late %s completions', (currentStage) => {
  const active = turn({
    currentStage,
    anonymousReview: true,
    outputs: [...discussion, output('one', 'reviewing'), output('two', 'reviewing'), synthesis]
  })
  expect(planNextCouncilStage(active, { cancelRequested: true })).toMatchObject({
    kind: 'finish',
    status: 'cancelled'
  })
  expect(planNextCouncilStage({ ...active, status: 'cancelled' })).toMatchObject({
    kind: 'finish',
    status: 'cancelled'
  })
})
