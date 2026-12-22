import { expect, it, vi } from 'vitest'
import { output, turn } from '../../../../shared/council/council-turn.test-fixture'
import type { CouncilEventEnvelope } from '../../../../shared/council/council-events'
import { reduceCouncilEvent } from '@/store/slices/council/council-event-reducer'
import type { CouncilState } from '@/store/slices/council/council-slice-contract'
import {
  readQueue,
  saveQueue,
  queuedPrompt,
  stagedAttachments
} from '@/store/slices/council/council-queue-storage'
import { formatCouncilPrompt } from '@/runtime/council/council-attachments'
import { exportCouncilMeeting } from './council-export'
import { collectTurnArtifacts } from './council-turn-artifacts'

it('accepts several previews at one cursor, isolates siblings, and ignores late previews after settlement', () => {
  const key = 'local:council'
  let state: CouncilState = {
    activeCouncilKey: key,
    councilLoading: false,
    councilError: null,
    councilProgressByKey: {},
    councilOrder: [key],
    pinnedCouncilIds: [],
    councilTurnsByKey: { 'local:council:turn': turn() },
    councilTurnKeys: { [key]: ['local:council:turn'] },
    councilSequences: { [key]: 1 },
    councilsByKey: {}
  }
  function receive(seq: number, event: CouncilEventEnvelope['event']) {
    state = {
      ...state,
      ...reduceCouncilEvent(state, {
        seq,
        councilId: 'council',
        turnId: 'turn',
        timestamp: 'now',
        revision: 1,
        event
      })
    }
  }
  receive(2, { type: 'participant-started', participantId: 'one', stage: 'drafting' })
  receive(3, { type: 'participant-started', participantId: 'two', stage: 'drafting' })
  const turns = state.councilTurnsByKey
  const progress = {
    type: 'participant-progress',
    participantId: 'one',
    stage: 'drafting'
  } as const
  receive(3, { ...progress, textPreview: 'first' })
  receive(3, { ...progress, participantId: 'two', toolLabel: 'Read' })
  const other = state.councilProgressByKey['local:council:turn:drafting:two']
  receive(3, { ...progress, textPreview: 'latest' })
  expect(state.councilTurnsByKey).toBe(turns)
  expect(state.councilSequences[key]).toBe(3)
  expect(state.councilProgressByKey['local:council:turn:drafting:one'].textPreview).toBe('latest')
  receive(4, { type: 'output-ready', output: output('one', 'drafting') })
  receive(4, { ...progress, textPreview: 'late' })
  expect(state.councilProgressByKey['local:council:turn:drafting:two']).toBe(other)
  expect(Object.keys(state.councilProgressByKey)).toEqual(['local:council:turn:drafting:two'])
  expect(state.councilTurnsByKey['local:council:turn'].outputs).toHaveLength(2)
  receive(5, { type: 'turn-cancelled' })
  expect(state.councilProgressByKey).toEqual({})
})

it('restores queued recipients, attachment paths and admission keys without serializing files', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value)
  })
  try {
    const prompt = formatCouncilPrompt('look', [
      { name: 'a.png', paths: [{ for: ['one'], path: '/work/a.png' }] }
    ])
    const item = {
      id: 'admission',
      revision: 3,
      text: 'look',
      stagedAttachments: stagedAttachments(prompt),
      files: [],
      selection: { participants: turn().frozenParticipants, synthesizerId: 'one' }
    }
    expect(saveQueue('first', [item])).toBe(true)
    saveQueue('second', [{ ...item, id: 'other' }])
    saveQueue('second', [])
    const [restored] = readQueue('first')
    expect(restored.id).toBe('admission')
    expect(queuedPrompt(restored)).toBe(prompt)
    expect(data.get('orca:council-queue')).not.toContain('"files"')
    data.set('orca:council-queue', '{')
    expect(readQueue('first')).toEqual([])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('indexes image references at their exact offsets and ignores code, unsafe URLs and network shares', () => {
  const content =
    '![One](./a.png) logo.svg [Art](public/banner.webp) ![Two](https://example.org/image)\n\n`skip.jpg` ![x](javascript:alert) ![x](//server/f.png)'
  const items = collectTurnArtifacts([turn({ outputs: [output('one', 'drafting', { content })] })])
  expect(items.map((i) => i.kind === 'image' && i.href)).toEqual([
    './a.png',
    'logo.svg',
    'public/banner.webp',
    'https://example.org/image'
  ])
  expect(items.map((i) => i.id)).toEqual([
    'drafting-one:0',
    'drafting-one:16',
    'drafting-one:25',
    'drafting-one:51'
  ])
})

it('exports readable inert HTML without private attachment records, active content or blind ballots', () => {
  const prompt = formatCouncilPrompt('Hello <script>', [
    { name: 'photo.jpg', paths: [{ for: ['one'], path: '/private/a.jpg' }] }
  ])
  const answer = output('one', 'synthesizing', {
    content: '**answer** <script>alert(1)</script> ![image](https://external.test/image)'
  })
  const html = exportCouncilMeeting(
    '</title><script>',
    [
      turn({
        prompt,
        outputs: [answer, output('two', 'reviewing', { content: 'ballot' })],
        finalOutputId: answer.id
      })
    ],
    'html',
    {
      question: 'Question',
      final: 'Answer',
      fallback: 'Fallback',
      drafts: 'Drafts',
      discussion: 'Discussion',
      missing: 'None'
    }
  )
  expect(html).toContain('<strong>answer</strong>')
  expect(html).toContain('photo.jpg')
  expect(html).not.toMatch(/<script|<img|external.test|private|ballot/)
})
