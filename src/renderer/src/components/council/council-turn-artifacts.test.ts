import { expect, it } from 'vitest'
import { output, turn } from '../../../../shared/council/council-turn.test-fixture'
import { collectTurnArtifacts } from './council-turn-artifacts'

it('keeps separate targets for repeated blocks and file links as more peer answers arrive', () => {
  const answer = output('one', 'drafting', {
    content: [
      '[Docs](https://example.org) [Demo](./site.html) [Source](file:///workspace/site.js)',
      '```html',
      '<body>First</body>',
      '```',
      '```html',
      '<body>Second</body>',
      '```',
      '```svg',
      '<svg></svg>',
      '```',
      '```sh',
      'echo ok',
      '```',
      '```js',
      ...Array(13).fill('work()'),
      '```',
      '[Blocked](javascript:alert) [Network](//host/share)'
    ].join('\n')
  })
  const previous = collectTurnArtifacts([turn({ outputs: [answer] })])
  expect(previous.map((item) => (item.kind === 'file' ? item.name : item.language))).toEqual([
    'site.html',
    'site.js',
    'html',
    'html',
    'svg',
    'js'
  ])
  expect(previous[3]).toMatchObject({
    code: '<body>Second</body>',
    preview: expect.stringContaining('Second')
  })
  expect(new Set(previous.map((item) => item.id)).size).toBe(6)
  const next = collectTurnArtifacts([
    turn({
      outputs: [
        output('two', 'drafting', { content: '[File](index.css)' }),
        answer,
        output('one', 'reviewing', { content: '[Vote](secret.json)' }),
        output('two', 'discussing', { status: 'failed', content: '[Failed](error.txt)' })
      ]
    })
  ])
  expect(next.slice(1)).toEqual(previous)
})
