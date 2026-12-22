import { councilErrorCopy, councilErrorMessage } from './council-error-copy'
import { CouncilSetupJump } from './CouncilSetupJump'
import { CouncilParticipantAction, CouncilParticipantActivity } from './CouncilParticipantActivity'
import { CouncilMessageMenu } from './CouncilMessageMenu'
import { useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { formatCouncilNames, participantLabel } from './council-participant-label'
import Markdown from 'react-markdown'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type {
  CouncilTurn,
  CouncilOutput,
  CouncilParticipant
} from '../../../../shared/council/council-types'
import { Badge } from '@/components/ui/badge'
import { extractCouncilClarification } from '../../../../shared/council/council-clarification'
import { CouncilMarkdown } from './CouncilMarkdown'

function Draft({
  text,
  author,
  outputId
}: {
  text: string
  outputId: string
  author?: CouncilParticipant
}) {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  if (text.length <= 280 && text.split('\n', 7).length <= 6) {
    return <CouncilMarkdown text={text} author={author} outputId={outputId} />
  }
  const excerpt = text
    .slice(0, 200)
    .split(
      /(?:^|\n)\s*(?:`{3,}|~{3,})|<!(?:doctype)\s+html|<(?:html|svg|script|canvas|body)\b/i,
      1
    )[0]
    .trimEnd()
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      {!expanded && (
        <div className="line-clamp-3 text-sm leading-relaxed wrap-anywhere">
          <Markdown skipHtml allowedElements={['strong', 'em', 'code']} unwrapDisallowed>
            {excerpt
              ? `${excerpt}${text.length > excerpt.length ? '…' : ''}`
              : t('council.codeDraft', 'This draft contains code.')}
          </Markdown>
        </div>
      )}
      <CollapsibleContent>
        <CouncilMarkdown text={text} author={author} outputId={outputId} />
      </CollapsibleContent>
      <CollapsibleTrigger asChild>
        <Button size="xs" variant="ghost-muted" className="group mt-2">
          <ChevronDown className="group-data-[state=open]:rotate-180" />
          {expanded
            ? t('council.collapseDraft', 'Collapse draft')
            : t('council.expandDraft', 'Show full draft')}
        </Button>
      </CollapsibleTrigger>
    </Collapsible>
  )
}

export function CouncilResponseCard({
  turn,
  output
}: {
  turn: CouncilTurn
  output: CouncilOutput
}) {
  const outputId = output.id
  const t = useTranslate()
  const locale = useIntlLocale()
  const author = turn.frozenParticipants.find((p) => p.id === output.participantId)
  const name = (id: string) => participantLabel(turn.frozenParticipants, id)
  const { clarification, proseWithoutClarify } = extractCouncilClarification(output.content)
  const text =
    proseWithoutClarify || (clarification ? t('council.choose', 'Choose how to proceed') : '')
  const targets = formatCouncilNames(output.targetIds.map(name), locale)
  return (
    <CouncilMessageMenu turn={turn} output={output}>
      <Card size="sm">
        <div className="min-w-0 space-y-2 px-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant="secondary" className="max-w-full" title={author && `@${author.handle}`}>
              {isTuiAgent(author?.agent) && <AgentIcon agent={author.agent} size={14} />}
              <span className="truncate">{name(output.participantId)}</span>
            </Badge>
            {targets && (
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium wrap-anywhere">
                <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                {t('council.replyTargets', 'Replying to {{targets}}', { targets })}
              </span>
            )}
            {output.durationMs > 0 && (
              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {t('council.duration', '{{seconds}} s', {
                  seconds: (output.durationMs / 1000).toFixed(1)
                })}
              </span>
            )}
            {output.status === 'failed' && councilErrorCopy(output.error).suggestSetup && (
              <CouncilSetupJump participant={author} />
            )}
            <CouncilParticipantAction turn={turn} output={output} />
          </div>
          {output.status === 'running' ? (
            <CouncilParticipantActivity turn={turn} output={output} />
          ) : output.status === 'completed' ? (
            output.stage === 'drafting' ? (
              <Draft text={text} author={author} outputId={outputId} />
            ) : (
              <CouncilMarkdown text={text} author={author} outputId={outputId} />
            )
          ) : output.status === 'failed' ? (
            <p className="text-xs wrap-anywhere text-destructive">
              {councilErrorMessage(t, output.error)}
            </p>
          ) : (
            <span className="text-xs text-muted-foreground">
              {output.status === 'cancelled'
                ? t('council.cancelled', 'Cancelled')
                : t('council.waiting', 'Waiting for an answer')}
            </span>
          )}
        </div>
      </Card>
    </CouncilMessageMenu>
  )
}
