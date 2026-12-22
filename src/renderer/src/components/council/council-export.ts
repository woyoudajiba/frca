import { displayCouncilPrompt } from '@/runtime/council/council-attachments'
import { extractCouncilClarification } from '../../../../shared/council/council-clarification'
import type { CouncilTurn } from '../../../../shared/council/council-types'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import type { Root, RootContent } from 'hast'

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkRehype)
const tags = new Set([
  'p',
  'strong',
  'em',
  'del',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'th',
  'tbody',
  'td',
  'tr',
  'blockquote',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'br',
  'hr'
])
function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function safeHtml(node: Root | RootContent): string {
  if (node.type === 'text') {
    return escapeHtml(node.value)
  }
  if (node.type === 'root') {
    return node.children.map(safeHtml).join('')
  }
  if (node.type !== 'element') {
    return ''
  }
  if (node.tagName === 'img') {
    return escapeHtml(String(node.properties.alt ?? ''))
  }
  const contents = node.children.map(safeHtml).join('')
  const tag = node.tagName
  if (
    tag === 'a' &&
    typeof node.properties.href === 'string' &&
    /^https?:\/\//i.test(node.properties.href)
  ) {
    return `<a href="${escapeHtml(node.properties.href)}" rel="noreferrer">${contents}</a>`
  }
  return tags.has(tag) ? `<${tag}>${contents}</${tag}>` : contents
}

type Labels = {
  question: string
  final: string
  fallback: string
  drafts: string
  discussion: string
  missing: string
}
export function exportCouncilMeeting(
  title: string,
  turns: readonly CouncilTurn[],
  format: 'md' | 'html',
  labels: Labels
) {
  const html = format === 'html'
  const heading = (level: number, value: string) =>
    html
      ? `<h${level}>${escapeHtml(value)}</h${level}>`
      : `${'#'.repeat(level)} ${escapeHtml(value.replace(/[\r\n]/g, ' '))}`
  const body = (value: string) => (html ? safeHtml(parser.runSync(parser.parse(value))) : value)
  const parts = [heading(1, title)]
  for (const [i, turn] of turns.entries()) {
    const question = displayCouncilPrompt(turn.prompt)
    parts.push(heading(2, `${i + 1}. ${labels.question}`))
    const prompt = [question.text, ...question.files].filter(Boolean).join('\n')
    parts.push(html ? `<p class="question">${escapeHtml(prompt)}</p>` : prompt)
    const name = (id: string) => turn.frozenParticipants.find((p) => p.id === id)?.displayName ?? id
    const answer = turn.outputs.find(
      (o) => o.status === 'completed' && o.id === (turn.finalOutputId ?? turn.fallbackOutputId)
    )
    const prose = (value: string) => {
      const { clarification, proseWithoutClarify } = extractCouncilClarification(value)
      return body(
        [
          proseWithoutClarify,
          ...(clarification?.questions.map((q) =>
            [q.question, ...q.options.map((option) => `- ${option}`)].join('\n')
          ) ?? [])
        ]
          .filter(Boolean)
          .join('\n\n')
      )
    }
    if (answer) {
      const label = turn.fallbackOutputId ? labels.fallback : labels.final
      parts.push(heading(3, `${label} · ${name(answer.participantId)}`), prose(answer.content))
    } else {
      parts.push(heading(3, labels.missing))
    }
    for (const stage of ['drafting', 'discussing'] as const) {
      const rows = turn.outputs.filter(
        (o) => o.stage === stage && o.id !== answer?.id && o.status === 'completed'
      )
      if (!rows.length) {
        continue
      }
      parts.push(
        `<details><summary>${escapeHtml(stage === 'drafting' ? labels.drafts : labels.discussion)}</summary>`
      )
      for (const o of rows) {
        const targets = o.targetIds.map(name).join(', ')
        parts.push(
          heading(4, [name(o.participantId), targets].filter(Boolean).join(' → ')),
          prose(o.content)
        )
      }
      parts.push('</details>')
    }
  }
  const transcript = parts.join('\n\n')
  if (!html) {
    return transcript
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title><style>body{color-scheme:light dark;background:Canvas;color:CanvasText;max-width:72ch;margin:auto;padding:2rem;font-family:system-ui,sans-serif;line-height:1.6;overflow-wrap:anywhere}details{margin-block:1rem}summary{cursor:pointer}pre,.question{white-space:pre-wrap}td,th{padding:.4em;border:1px solid}table{border-collapse:collapse}</style></head><body><main>${transcript}</main></body></html>`
}
