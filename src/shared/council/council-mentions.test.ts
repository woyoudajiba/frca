import { describe, expect, it } from 'vitest'
import { parseCouncilMentions, resolveTurnRouting } from './council-mentions'
import { ensureUniqueParticipantHandles } from './council-participant-identity'
import { buildDraftPrompt } from './council-prompts'
import { resolveCouncilReferences } from './council-reference-resolution'
import { output, participant, turn } from './council-turn.test-fixture'

const participants = [
  participant('one', { agent: 'codex', handle: 'codex' }),
  participant('two', { agent: 'antigravity', handle: 'design' }),
  participant('three', { agent: 'claude', enabled: false }),
  participant('four', { agent: 'dsh', enabled: false }),
  participant('five', { agent: 'gemini', enabled: false })
]

function route(prompt: string, configuredSynthesizerId = 'two') {
  return resolveTurnRouting({
    participants,
    configuredSynthesizerId,
    parsed: parseCouncilMentions(prompt, participants)
  })
}

describe('Council addressing', () => {
  it('routes WorkBuddy aliases for one model and requires an exact handle for multiple models', () => {
    const fast = participant('first', { agent: 'codebuddy', handle: 'workbuddy-fast' })
    const deep = participant('second', { agent: 'codebuddy', handle: 'workbuddy-deep' })
    for (const name of ['WorkBuddy', 'CodeBuddy', 'WB']) {
      expect(parseCouncilMentions(`@${name} 看看@@${name}的回答`, [fast])).toEqual({
        mentionedParticipantIds: ['first'],
        referenceParticipantIds: ['first'],
        ambiguous: []
      })
    }
    expect(
      parseCouncilMentions('@wb @@workbuddy @workbuddy-deep @@workbuddy-fast', [fast, deep])
    ).toEqual({
      mentionedParticipantIds: ['second'],
      referenceParticipantIds: ['first'],
      ambiguous: [
        { token: '@wb', kind: '@', candidateIds: ['first', 'second'] },
        { token: '@@workbuddy', kind: '@@', candidateIds: ['first', 'second'] }
      ]
    })
  })

  it('deduplicates targets and references independently in encounter order across aliases', () => {
    expect(
      parseCouncilMentions(
        '看看@@Codex的回答 @agy、@Codex @反重力 @CLAUDE-code @Dsh @DeepSeek-Flash @Gemini @@DeepSeek @@codex',
        participants
      )
    ).toEqual({
      mentionedParticipantIds: ['two', 'one', 'three', 'four', 'five'],
      referenceParticipantIds: ['one', 'four'],
      ambiguous: []
    })
    expect(route('@agy,@Codex')).toEqual({
      effectiveParticipantIds: ['two', 'one'],
      effectiveSynthesizerId: 'two'
    })
  })

  it('ignores email, prefix collisions, triple @, inline code and fenced code', () => {
    const prompt = [
      'foo@codex.com foo@@claude @@@codex @codex123 @deepseek-pro @@gemini_2',
      '`@codex @@agy` ```ts',
      '@claude @@gemini',
      '```',
      '``contains ` @@codex`` @dsh ```',
      '@gemini'
    ].join('\n')
    expect(parseCouncilMentions(prompt, participants)).toEqual({
      mentionedParticipantIds: ['four'],
      referenceParticipantIds: [],
      ambiguous: []
    })
  })

  it('activates disabled targets for one turn, excludes quote sources and restores empty selections', () => {
    expect(route('@Claude, @codex @@agy')).toEqual({
      effectiveParticipantIds: ['three', 'one'],
      effectiveSynthesizerId: 'three'
    })
    expect(route('@@agy')).toEqual({
      effectiveParticipantIds: ['one'],
      effectiveSynthesizerId: 'one'
    })
    expect(route('@@codex @@反重力')).toEqual({
      effectiveParticipantIds: ['one', 'two'],
      effectiveSynthesizerId: 'two'
    })
    expect(route('plain question', 'three')).toEqual({
      effectiveParticipantIds: ['one', 'two'],
      effectiveSynthesizerId: 'three'
    })
  })

  it('blocks ambiguous aliases before dispatch and respects an exact handle', () => {
    const roster = [
      participant('a', { handle: 'codex-local', agent: 'codex' }),
      participant('b', { handle: 'codex-server-a', agent: 'codex' })
    ]
    const parsed = parseCouncilMentions('@codex @@codex', roster)
    expect(parsed.ambiguous).toEqual([
      { token: '@codex', kind: '@', candidateIds: ['a', 'b'] },
      { token: '@@codex', kind: '@@', candidateIds: ['a', 'b'] }
    ])
    expect(() =>
      resolveTurnRouting({ participants: roster, configuredSynthesizerId: 'b', parsed })
    ).toThrow()
    const unique = ensureUniqueParticipantHandles([
      { ...roster[0], handle: ' @Codex ' },
      { ...roster[1], handle: 'CODEX' },
      participant('codex-2')
    ])
    expect(unique.map((p) => p.handle)).toEqual(['codex', 'codex-3', 'codex-2'])
    expect(parseCouncilMentions('@codex', unique).mentionedParticipantIds).toEqual(['a'])
  })
})

describe('reference admission', () => {
  it('pins the latest eligible author output, with synthesis before critique before draft', () => {
    const older = turn({ status: 'completed', outputs: [output('two', 'synthesizing')] })
    const critique = output('two', 'discussing', { content: '  Evidence' })
    const recent = turn({
      status: 'partial',
      outputs: [
        output('one', 'synthesizing'),
        output('one', 'discussing'),
        output('two'),
        critique,
        output('three'),
        output('three', 'discussing', { content: '  ' }),
        output('two', 'synthesizing', { status: 'failed' }),
        output('four', 'drafting', { status: 'cancelled' }),
        output('four', 'reviewing'),
        output('four', 'synthesizing', { turnId: 'wrong-turn' })
      ]
    })
    const refs = resolveCouncilReferences(
      ['one', 'two', 'three', 'four'],
      [older, recent],
      participants
    )
    critique.content = 'Changed later'
    expect(refs.map((r) => r.outputId)).toEqual([
      'synthesizing-one',
      'discussing-two',
      'drafting-three',
      null
    ])
    expect(refs[1].content).toBe('  Evidence')
    expect(refs[3]).toMatchObject({ missing: true, stage: null, content: null })
    expect(Object.isFrozen(refs[1])).toBe(true)
  })

  it('drops oldest history first and keeps current evidence outside the budget', () => {
    const history = ['old', 'new'].map((prompt) =>
      turn({
        status: 'completed',
        prompt,
        finalOutputId: 'drafting-one',
        outputs: [output('one')]
      })
    )
    const text = buildDraftPrompt({
      participant: participants[0],
      prompt: 'current',
      history,
      historyBudgetChars: 30,
      references: resolveCouncilReferences(['one'], history, participants)
    })
    expect(text).not.toContain('old')
    expect(text).toContain('【用户】\nnew')
    expect(text).toContain('【用户本次问题】\ncurrent')
    expect(text).toContain('@@codex')
  })
})
