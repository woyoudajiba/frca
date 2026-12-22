import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import type { Element, Root, RootContent } from 'hast'
import { routeNativeChatHref } from '../../../../shared/native-chat/file-access/native-chat-href-routing'
import { extractCouncilClarification } from '../../../../shared/council/council-clarification'
import type {
  CouncilOutput,
  CouncilParticipant,
  CouncilTurn
} from '../../../../shared/council/council-types'
import { councilPreviewDocument } from './council-artifact'

export type CouncilArtifact = {
  id: string
  outputId: string
  turnId: string
  author: CouncilParticipant
  language: string
} & (
  | { kind: 'file'; href: string; name: string }
  | { kind: 'image'; href: string; name: string; alt: string; remote: boolean }
  | { kind: 'code'; code: string; preview: string | null }
)

export function councilUrl(url: string, key: string): string {
  if ((key !== 'href' && key !== 'src') || /^[\\/]{2}/.test(url)) {
    return ''
  }
  const route = routeNativeChatHref(url)
  if (route.kind === 'web' && /^https?:\/\//i.test(url) && URL.canParse(url)) {
    const parsed = new URL(url)
    return parsed.username || parsed.password ? '' : url
  }
  return route.kind === 'file' && !/^[\\/]{2}/.test(route.pathText) ? url : ''
}

export function artifactId(outputId: string, offset: number | undefined) {
  return `${outputId}:${offset}`
}

export function blockInfo(node: Element, text: string) {
  const child = node.children[0]
  if (child?.type !== 'element' || child.tagName !== 'code') {
    return null
  }
  const value = child.children[0]
  const code = value?.type === 'text' ? value.value.replace(/\n$/, '') : ''
  const language =
    /(?:^|\s)language-(\S+)/.exec(String(child.properties.className ?? ''))?.[1] ?? ''
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  const preview =
    start !== undefined && end !== undefined ? councilPreviewDocument(text.slice(start, end)) : null
  return { code, language, preview, lines: code.split('\n').length }
}

const extension = /\.(?:png|jpe?g|webp|gif|svg)$/i
const imagePath =
  /(?<![^\s(（"'`，。、：])((?:file:\/\/\/|[a-z]:[\\/]|\.\.?[\\/]|\/(?!\/))?[\p{L}\p{N}_.%~-]+(?:[\\/][\p{L}\p{N}_.%~-]+)*\.(?:png|jpe?g|webp|gif|svg))(?=$|\.(?![\w])|[\s,;!?）)"'`，。、：])/giu

function imageHref(url: string, markdown: boolean) {
  const href = councilUrl(url, 'src')
  const route = routeNativeChatHref(href)
  if (route.kind === 'file' && extension.test(route.pathText)) {
    return href
  }
  return route.kind === 'web' &&
    /^https:\/\//i.test(href) &&
    (markdown || extension.test(new URL(href).pathname))
    ? href
    : ''
}

// Both Markdown rendering and indexing use the same source offsets, even for repeated paths.
export function councilImageReferences() {
  function visit(node: Root | Element) {
    if (node.type === 'element' && (node.tagName === 'pre' || node.tagName === 'code')) {
      return
    }
    const children: Element['children'] = []
    for (const child of node.children) {
      if (child.type === 'doctype') {
        continue
      }
      if (child.type === 'element') {
        if (child.tagName === 'a') {
          const linked = child.children.find(
            (item) => item.type === 'element' && item.tagName === 'img'
          )
          const href = imageHref(String(child.properties.href ?? ''), false)
          if (linked?.type === 'element') {
            children.push(linked)
            continue
          }
          if (href) {
            children.push({
              ...child,
              tagName: 'img',
              properties: {
                src: href,
                alt: child.children[0]?.type === 'text' ? child.children[0].value : ''
              },
              children: []
            })
            continue
          }
        } else {
          visit(child)
        }
      } else if (child.type === 'text' && child.position?.start.offset !== undefined) {
        let cursor = 0
        for (const match of child.value.matchAll(imagePath)) {
          const src = imageHref(match[1], false)
          if (!src) {
            continue
          }
          const start = {
            ...child.position.start,
            offset: child.position.start.offset + match.index
          }
          children.push(
            { type: 'text', value: child.value.slice(cursor, match.index) },
            {
              type: 'element',
              tagName: 'img',
              properties: { src },
              children: [],
              position: { start, end: child.position.end }
            }
          )
          cursor = match.index + match[0].length
        }
        if (cursor) {
          children.push({ type: 'text', value: child.value.slice(cursor) })
          continue
        }
      }
      children.push(child)
    }
    node.children = children
  }
  return (root: Root) => visit(root)
}

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(councilImageReferences)

function outputArtifacts(output: CouncilOutput, author: CouncilParticipant) {
  const found: CouncilArtifact[] = []
  const { proseWithoutClarify: text } = extractCouncilClarification(output.content)
  const visit = (node: Root | RootContent) => {
    if (node.type !== 'element' && node.type !== 'root') {
      return
    }
    if (node.type === 'element' && node.position?.start.offset !== undefined) {
      const base = {
        id: artifactId(output.id, node.position.start.offset),
        outputId: output.id,
        turnId: output.turnId,
        author
      }
      if (node.tagName === 'img') {
        const href = imageHref(String(node.properties.src ?? ''), true)
        if (href) {
          const route = routeNativeChatHref(href)
          const remote = route.kind === 'web'
          const path = route.kind === 'file' ? route.pathText : new URL(href).pathname
          const name = path.split(/[\\/]/).at(-1) || 'image'
          found.push({
            ...base,
            kind: 'image',
            href,
            name,
            alt: String(node.properties.alt ?? ''),
            remote,
            language: name.split('.').at(-1)?.toLowerCase() ?? ''
          })
        }
        return
      }
      if (node.tagName === 'pre') {
        const info = blockInfo(node, text)
        if (info && (info.preview || info.lines > 12)) {
          found.push({ ...base, kind: 'code', ...info })
        }
        return
      }
      if (node.tagName === 'a' && typeof node.properties.href === 'string') {
        const href = councilUrl(node.properties.href, 'href')
        const route = routeNativeChatHref(href)
        if (route.kind === 'file') {
          const name = route.pathText.split(/[\\/]/).at(-1) || route.pathText
          found.push({
            ...base,
            kind: 'file',
            href,
            name,
            language: name.includes('.') ? (name.split('.').at(-1)?.toLowerCase() ?? '') : ''
          })
        }
      }
    }
    node.children.forEach(visit)
  }
  visit(parser.runSync(parser.parse(text)))
  return found
}

export function collectTurnArtifacts(turns: readonly CouncilTurn[]): CouncilArtifact[] {
  return turns.flatMap((turn) =>
    turn.outputs.flatMap((output) => {
      if (output.status !== 'completed' || output.stage === 'reviewing') {
        return []
      }
      const author = turn.frozenParticipants.find((p) => p.id === output.participantId)
      return author ? outputArtifacts(output, author) : []
    })
  )
}
