import { expect, it } from 'vitest'
import { extractCouncilClarification } from './council-clarification'

const question = '{"id":"style","question":"画风？","options":["纸艺","像素"]}'

it('preserves prose and normalizes a mixed-choice card from a Windows transcript', () => {
  const result = extractCouncilClarification(
    [
      '先选一下。',
      '```CLARIFY',
      '{"title":"确认设计","questions":[',
      `${question},`,
      '{"question":"玩法？","options":["竞速","闯关"],"multi":true}]}',
      '```',
      '',
      '可以补充。'
    ].join('\r\n')
  )
  expect(result).toEqual({
    proseWithoutClarify: '先选一下。\n\n可以补充。',
    clarification: {
      title: '确认设计',
      questions: [
        { id: 'style', question: '画风？', options: ['纸艺', '像素'], multi: false },
        { id: 'q2', question: '玩法？', options: ['竞速', '闯关'], multi: true }
      ]
    }
  })
})

it('skips nested examples and broken cards before the first valid inline card', () => {
  const sample = `\`\`\`\`md\n\`\`\`clarify\n{"questions":[${question}]}\n\`\`\`\n\`\`\`\`\n\`\`\`clarify\n{}\n\`\`\``
  const result = extractCouncilClarification(
    [sample, `\`\`\`clarify {"questions":[${question}]}\`\`\``].join('\n')
  )
  expect(result.proseWithoutClarify).toBe(sample)
  expect(result.clarification?.questions[0].id).toBe('style')
})

it.each([
  '```clarify\n{broken}\n```',
  '```clarify\n{"questions":[]}\n```',
  '~~~clarify\n{"questions":[{"question":"Q","options":["A","A"]}]}\n~~~',
  '```clarify\n{"questions":[{"question":"Q","options":["A","B"],"multi":"false"}]}\n```',
  `\`\`\`clarify\n{"questions":[${question},${question}]}\n\`\`\``,
  `\`\`\`clarify\n{"questions":[${question}]}`,
  `\`\`\`json\n{"questions":[${question}]}\n\`\`\``
])('leaves invalid, incomplete and unrelated blocks untouched (%#)', (source) => {
  expect(extractCouncilClarification(source)).toEqual({
    clarification: null,
    proseWithoutClarify: source
  })
})
