import { defineFixture } from '../../component-fixtures/component-fixture'
import type { CouncilSession } from '../../../../shared/council/council-types'
import { participant, output, turn } from '../../../../shared/council/council-turn.test-fixture'
import type { CouncilTurnView } from '@/store/slices/council/council-slice-contract'
import { Meeting } from './CouncilPage'

const session: CouncilSession = {
  id: 'council',
  title: 'Release readiness',
  mode: 'discussion',
  revision: 1,
  anonymousReview: true,
  synthesizerId: 'claude',
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:02:00Z',
  participants: [
    participant('codex', { displayName: 'Codex', workspaceLabel: 'Desktop' }),
    participant('claude', {
      displayName: 'Claude',
      workspaceLabel: 'Server',
      role: { preset: 'risk-reviewer', instruction: '' }
    })
  ]
}
const drafts = [
  output('codex', 'drafting', {
    durationMs: 16800,
    content:
      'Start with a few volunteers. Keep the current workspace available for a quick rollback.'
  }),
  output('claude', 'drafting', {
    durationMs: 12800,
    content:
      'Use a staged rollout and compare error rates against the last release.\n\n- Check startup time.\n- Test reconnect.\n- Verify saved tabs.\n- Inspect recovery.\n- Confirm rollback.'
  })
]
const replies = [
  output('codex', 'discussing', {
    targetIds: ['claude'],
    durationMs: 27500,
    content:
      '@claude Error rates alone miss slow starts. Keep the staged rollout and add a startup latency threshold.'
  }),
  output('claude', 'discussing', {
    targetIds: ['codex'],
    durationMs: 19400,
    content:
      '@codex Keep the rollback option, but test it on a copy of a migrated workspace before inviting volunteers.'
  })
]
const final = output('claude', 'synthesizing', {
  content:
    '**Start with a small rollout.** Watch startup latency and error rates before expanding access.\n\n- Test recovery after a dropped connection.\n- Keep the previous release available for rollback.'
})
const completed = turn({
  prompt: 'How should we roll out the new workspace?',
  status: 'completed',
  currentStage: null,
  frozenParticipants: session.participants,
  effectiveParticipantIds: ['codex', 'claude'],
  effectiveSynthesizerId: 'claude',
  outputs: [...drafts, ...replies, final],
  finalOutputId: final.id,
  anonymousReview: true,
  publicReviews: {
    missingReviewerCount: 0,
    proposals: [
      {
        label: '方案 A',
        meanScore: 88,
        validVoteCount: 1,
        expectedVoteCount: 1,
        flaws: [],
        highlights: []
      }
    ],
    recommendations: []
  }
})
function meeting(width: number, sample: CouncilTurnView = completed, height = 740) {
  return defineFixture({
    width,
    store: {
      activeView: 'council',
      activeCouncilKey: 'local:council',
      councilProgressByKey:
        sample.currentStage === 'discussing'
          ? {
              'local:council:turn:discussing:claude': {
                toolLabel: 'Read',
                textPreview:
                  '@codex I will check the migration path before we choose a rollback strategy.'
              }
            }
          : {},
      councilOrder: ['local:council'],
      councilsByKey: { 'local:council': session },
      councilTurnsByKey: { sample },
      councilTurnKeys: { 'local:council': ['sample'] }
    },
    render: () => (
      <div className="@container flex flex-col bg-background text-foreground" style={{ height }}>
        <Meeting session={session} loading={false} onNew={() => {}} />
      </div>
    )
  })
}
export const wide = meeting(1080)
export const narrow = meeting(390)

const clarification = {
  title: 'Choose a direction',
  questions: [
    { id: 'play', question: 'How should it play?', options: ['Endless', 'Levels'], multi: false },
    {
      id: 'style',
      question: 'Which elements should we include?',
      options: ['Pixel art', 'Day and night', 'Music'],
      multi: true
    }
  ]
}
export const choices = meeting(
  880,
  {
    ...completed,
    prompt: 'Build a little flying game.',
    outputs: [
      {
        ...final,
        content: [
          'Two choices before I start.',
          '```clarify',
          JSON.stringify(clarification),
          '```'
        ].join('\n')
      }
    ],
    anonymousReview: false,
    publicReviews: null
  },
  860
)
const exampleHtml = ['```html', '<!DOCTYPE html>', '<body><p>Flight demo</p></body>', '```'].join(
  '\n'
)
const demo = {
  ...completed,
  prompt: 'Where is the demo?',
  outputs: [
    { ...drafts[0], content: exampleHtml.replace('<body>', '<body>\n\n\n\n') },
    {
      ...final,
      content: [
        '[Open demo](index.html) · [Source](file:///workspace/app.js)  ',
        '[Docs](https://example.com/docs) · https://example.org',
        exampleHtml,
        '```js',
        ...Array.from({ length: 13 }, (_, i) => `// Step ${i + 1}`),
        '```',
        '```sh',
        'npm start',
        '```'
      ].join('\n')
    }
  ],
  anonymousReview: false,
  publicReviews: null
}
export const files = meeting(390, demo, 860)
export const workbench = meeting(1360, demo, 860)
export const discussion = meeting(
  880,
  {
    ...completed,
    status: 'running',
    currentStage: 'discussing',
    outputs: [
      ...drafts,
      replies[0],
      { ...replies[1], content: '', status: 'running', durationMs: 0 }
    ],
    live: { claude: { status: 'running' } },
    finalOutputId: null,
    publicReviews: null
  },
  860
)
export const quote = meeting(390, {
  ...completed,
  prompt: '@claude What would you add to @@codex?',
  effectiveParticipantIds: ['claude'],
  references: [
    {
      participantId: 'codex',
      handle: 'codex',
      displayName: 'Codex',
      outputId: 'prior',
      stage: 'drafting',
      content: 'Keep rollback available.',
      missing: false
    }
  ],
  outputs: [
    output('claude', 'drafting', { content: 'Test rollback on a migrated workspace first.' })
  ],
  finalOutputId: 'drafting-claude',
  anonymousReview: false,
  publicReviews: null
})

export const ready = defineFixture({
  width: 880,
  render: () => (
    <div className="@container flex flex-col bg-background text-foreground" style={{ height: 680 }}>
      <Meeting
        session={{
          ...session,
          title: '',
          synthesizerId: 'codex',
          anonymousReview: false,
          participants: [
            session.participants[0],
            participant('antigravity', { displayName: 'Antigravity' }),
            participant('dsh', { displayName: 'DeepSeek', enabled: false }),
            participant('codebuddy', {
              displayName: 'WorkBuddy',
              handle: 'workbuddy',
              enabled: false,
              workspaceLabel: 'Desktop'
            }),
            { ...session.participants[1], enabled: false }
          ]
        }}
        loading={false}
        onNew={() => {}}
      />
    </div>
  )
})

export const image = meeting(
  1360,
  {
    ...completed,
    outputs: [{ ...final, content: '![Preview](https://example.org/council-preview.png)' }]
  },
  800
)
