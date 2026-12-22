import { expect, it } from 'vitest'
import { botRulesBlock, botSessionAgent, buildBotPreamble } from './bot-preamble'

it('follows the session provider for both initial and refreshed bot delegation rules', () => {
  const agent = botSessionAgent('codex', 'antigravity')
  const preamble = buildBotPreamble({ name: '工作群1', agent, soul: null, memory: null })
  for (const instructions of [preamble, botRulesBlock(agent)]) {
    expect(instructions).toContain('Orca Bot Task/Worker')
    expect(instructions).toMatch(/Never invoke codex, codex\.exe.*prompt\.txt/)
  }
  expect(botRulesBlock(botSessionAgent('antigravity', 'codex'))).not.toContain('prompt.txt')
})
