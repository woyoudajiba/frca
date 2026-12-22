import { CouncilImage } from './CouncilImage'
import { useMemo, type MouseEvent } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { artifactId, blockInfo, councilUrl, councilImageReferences } from './council-turn-artifacts'
import { useCouncilActions } from './CouncilWorkbench'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import { CouncilCodeBlock } from './CouncilCodeBlock'

export function CouncilMarkdown({
  text,
  author,
  outputId
}: {
  text: string
  author?: CouncilParticipant
  outputId: string
}) {
  const { showArtifact, artifacts } = useCouncilActions()
  const components = useMemo<Components>(
    () => ({
      img({ node, alt }) {
        const id = artifactId(outputId, node?.position?.start.offset)
        const item = artifacts.find((a) => a.id === id)
        return item?.kind === 'image' ? (
          <CouncilImage key={item.href} item={item} onOpen={() => showArtifact(id)} />
        ) : (
          <>{alt}</>
        )
      },
      a({ href, children, node }) {
        if (!href) {
          return <>{children}</>
        }
        if (/^https?:\/\//i.test(href)) {
          const openWeb = (event: MouseEvent<HTMLAnchorElement>) => {
            event.preventDefault()
            event.stopPropagation()
            openAppHttpLink(event.currentTarget.href, { worktreeId: author?.workspace.id, event })
          }
          return (
            <a
              href={href}
              className="underline underline-offset-2"
              title={href}
              onClick={openWeb}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  openWeb(event)
                }
              }}
            >
              {children}
            </a>
          )
        }
        const id = artifactId(outputId, node?.position?.start.offset)
        return author ? (
          <Button
            variant="link-underlined"
            size="inlineInherit"
            className="max-w-full"
            title={href}
            data-council-artifact={id}
            onClick={() => showArtifact(id)}
          >
            <span className="truncate">{children}</span>
          </Button>
        ) : (
          <>{children}</>
        )
      },
      pre({ node, children }) {
        const info = node && blockInfo(node, text)
        if (!info) {
          return <pre>{children}</pre>
        }
        return (
          <CouncilCodeBlock
            {...info}
            artifactId={artifactId(outputId, node?.position?.start.offset)}
          />
        )
      }
    }),
    [author, text, outputId, showArtifact, artifacts]
  )
  return (
    <div className="min-w-0 space-y-3 text-sm leading-relaxed wrap-anywhere [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_code]:font-mono [&_code]:text-xs">
      <Markdown
        skipHtml
        rehypePlugins={[councilImageReferences]}
        remarkPlugins={[remarkGfm]}
        urlTransform={councilUrl}
        components={components}
      >
        {text}
      </Markdown>
    </div>
  )
}
