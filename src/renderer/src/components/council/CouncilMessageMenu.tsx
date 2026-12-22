import { CouncilParticipantAction } from './CouncilParticipantActivity'
import { useState, type ReactElement } from 'react'
import { ArrowUpRight, AtSign, Copy, PanelRightOpen, Quote, RotateCcw } from 'lucide-react'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilTurn, CouncilOutput } from '../../../../shared/council/council-types'
import { CouncilHandoffDialog } from './CouncilHandoffDialog'
import { useCouncilActions } from './CouncilWorkbench'
import { useCouncilCopy } from './use-council-copy'

export function CouncilMessageMenu({
  turn,
  output,
  children
}: {
  turn: CouncilTurn
  output?: CouncilOutput
  children: ReactElement
}) {
  const t = useTranslate()
  const copy = useCouncilCopy()
  const { insert, participants, artifacts, showArtifact, locked, retry } = useCouncilActions()
  const [handoff, setHandoff] = useState(false)
  const [selected, setSelected] = useState<string>()
  const author = output && participants.find((p) => p.id === output.participantId)
  const item =
    artifacts.find((a) => a.id === selected && a.outputId === output?.id) ??
    artifacts.find((a) => a.outputId === output?.id)
  const answer = output ?? { content: turn.prompt, participantId: turn.effectiveSynthesizerId }
  const canHandOff =
    !!answer.content &&
    !!(turn.finalOutputId ?? turn.fallbackOutputId) &&
    (turn.status === 'completed' || turn.status === 'partial')
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          asChild
          onContextMenu={(event) =>
            setSelected(
              event.target instanceof Element
                ? event.target.closest<HTMLElement>('[data-council-artifact]')?.dataset
                    .councilArtifact
                : undefined
            )
          }
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent onCloseAutoFocus={(event) => event.preventDefault()}>
          <ContextMenuItem disabled={!answer.content} onSelect={() => void copy(answer.content)}>
            <Copy />
            {t('council.copyContent', 'Copy content')}
          </ContextMenuItem>
          {item && (
            <ContextMenuItem onSelect={() => showArtifact(item.id)}>
              <PanelRightOpen />
              {t('council.viewArtifact', 'View in panel')}
            </ContextMenuItem>
          )}
          {author && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => insert(`@${author.handle} `)}>
                <AtSign />
                {t('council.followUp', 'Ask @{{handle}}', { handle: author.handle })}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={output?.status !== 'completed'}
                onSelect={() => insert(`@@${author.handle} `)}
              >
                <Quote />
                {t('council.quoteReply', 'Quote @@{{handle}}', { handle: author.handle })}
              </ContextMenuItem>
            </>
          )}
          {output && <CouncilParticipantAction turn={turn} output={output} menu />}
          {(turn.status === 'partial' ||
            turn.status === 'failed' ||
            turn.status === 'cancelled') && (
            <ContextMenuItem disabled={locked} onSelect={() => retry(turn.id)}>
              <RotateCcw />
              {t('council.retryTurn', 'Retry turn')}
            </ContextMenuItem>
          )}
          {canHandOff && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => setHandoff(true)}>
                <ArrowUpRight />
                {t('council.handoff', 'Hand off to AI')}
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {handoff && (
        <CouncilHandoffDialog turn={turn} answer={answer} onClose={() => setHandoff(false)} />
      )}
    </>
  )
}
