import { expect, it } from 'vitest'
import { extractCouncilClarification } from './council-clarification'
import { buildDiscussionPrompt, buildDraftPrompt, buildSynthesisPrompt } from './council-prompts'
import { output, participant, turn } from './council-turn.test-fixture'

it('keeps the clarification examples in both answer paths compatible with the card parser', () => {
  const author = participant('codex')
  const input = {
    participant: author,
    participants: [author],
    prompt: '做一个游戏',
    drafts: [],
    discussions: []
  }
  for (const prompt of [buildDraftPrompt(input), buildSynthesisPrompt(input)]) {
    const { clarification, proseWithoutClarify } = extractCouncilClarification(prompt)
    expect(clarification?.questions.map((q) => q.multi)).toEqual([false, true])
    expect(proseWithoutClarify).not.toContain('```clarify')
    expect(proseWithoutClarify).toContain('[index.html](index.html)')
  }
})

it('keeps a quick greeting role-free while retaining long recent context and explicit roles', () => {
  const author = participant('codex', { role: { preset: 'custom', instruction: '  ' } })
  const history = [
    turn({
      status: 'completed',
      outputs: [output('codex', 'drafting', { content: `先前的约定${'甲'.repeat(13000)}` })],
      finalOutputId: 'drafting-codex'
    })
  ]
  const prompt = buildDraftPrompt({ participant: author, prompt: '你们好', history })
  expect(prompt).toContain('先前的约定')
  expect(prompt).not.toMatch(/角色要求|关键假设/)
  expect(
    buildDraftPrompt({
      participant: { ...author, role: { preset: 'custom', instruction: '  关注可读性  ' } },
      prompt: '审阅一下'
    })
  ).toContain('角色要求 关注可读性\n')
})

it('separates self from peers by ID and keeps multiline replies attached to their real targets', () => {
  const self = participant('local', { handle: 'codex', agent: 'codex' })
  const peer = participant('remote', { handle: 'codex-work', agent: 'codex' })
  const input = {
    participant: self,
    participants: [peer, self],
    prompt: '如何改进？',
    drafts: [
      output('remote', 'drafting', { content: '第一步\n\n- 第二步' }),
      output('local', 'drafting', { content: '我的建议' })
    ]
  }
  const discussion = buildDiscussionPrompt(input)
  expect(discussion).toContain(
    '【你的初稿（@codex）】\n我的建议\n\n【其他模型的完整回答】\n### @codex-work\n第一步\n\n- 第二步'
  )
  expect(discussion.match(/我的建议/g)).toHaveLength(1)
  const synthesis = buildSynthesisPrompt({
    ...input,
    discussions: [output('remote', 'discussing', { content: '补充\n理由', targetIds: ['local'] })]
  })
  expect(synthesis).toContain('### @codex-work 回应 @codex\n补充\n理由')
})

it('allows workspace tools under host approval while scoping the delegation guard to Antigravity', () => {
  const participants = [
    participant('one', { agent: 'antigravity' }),
    participant('two', { agent: 'codex' })
  ]
  for (const build of [buildDraftPrompt, buildDiscussionPrompt, buildSynthesisPrompt]) {
    const input = { prompt: '制作一个网页', participants, drafts: [], discussions: [] }
    const [antigravity, codex] = participants.map((participant) => build({ ...input, participant }))
    for (const prompt of [antigravity, codex]) {
      expect(prompt).toContain('工作区读取文件、使用原生工具')
      expect(prompt).toContain('权限和审批')
      expect(prompt).toContain('不泄露凭据')
      expect(prompt).not.toMatch(/只读|只做文本分析|禁止调用工具|禁止访问文件/)
    }
    const header = antigravity.split('\n')[0]
    expect(header).toContain('必须亲自作答')
    expect(header).toContain('codex.exe')
    expect(header).toContain('prompt.txt')
    expect(codex).not.toMatch(/codex\.exe|prompt\.txt/)
  }
})
