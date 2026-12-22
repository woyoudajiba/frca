import { councilErrorMessage } from './council-error-copy'
import { CouncilParticipantAction } from './CouncilParticipantActivity'
import { CouncilMessageMenu } from './CouncilMessageMenu'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatCouncilNames } from './council-participant-label'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { CouncilMarkdown } from './CouncilMarkdown'
import { CouncilClarificationCard } from './CouncilClarificationCard'
import { extractCouncilClarification } from '../../../../shared/council/council-clarification'
import { CouncilHandoffDialog } from './CouncilHandoffDialog'
import type { CouncilTurn } from '../../../../shared/council/council-types'

export function CouncilSynthesis({
  turn,
  disabled,
  onConfirm
}: {
  turn: CouncilTurn
  disabled: boolean
  onConfirm?: (summary: string) => Promise<boolean>
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [open, setOpen] = useState(false)
  const answer = turn.outputs.find((o) => o.id === (turn.finalOutputId ?? turn.fallbackOutputId))
  if (answer?.status !== 'completed') {
    return null
  }
  const author = turn.frozenParticipants.find((p) => p.id === answer.participantId)
  const { clarification, proseWithoutClarify } = extractCouncilClarification(answer.content)
  const handle = author?.handle ?? answer.participantId
  const quotes = formatCouncilNames(
    turn.references.filter((ref) => !ref.missing).map((ref) => `@@${ref.handle}`),
    locale
  )
  const attribution = turn.fallbackOutputId
    ? t('council.fallbackAuthor', 'Original draft · @{{handle}}', { handle })
    : answer.stage === 'synthesizing'
      ? t('council.final', 'Combined answer · @{{handle}}', { handle })
      : quotes
        ? t('council.quoteAnswer', '@{{handle}} replying to {{quotes}}', { handle, quotes })
        : t('council.answer', 'Direct reply · @{{handle}}', { handle })
  return (
    <CouncilMessageMenu turn={turn} output={answer}>
      <section className="w-fit max-w-full min-w-0 space-y-3 rounded-xl rounded-tl-md border bg-card p-4 text-card-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="max-w-full" title={attribution}>
            <span className="truncate">{attribution}</span>
          </Badge>
          <CouncilParticipantAction turn={turn} output={answer} />
        </div>
        {turn.fallbackOutputId && (
          <p className="rounded-md border p-3 text-sm">
            {t(
              'council.fallback',
              'Synthesis failed. Showing the original draft from @{{handle}}.',
              {
                handle
              }
            )}{' '}
            {turn.synthesisError && councilErrorMessage(t, turn.synthesisError)}
          </p>
        )}
        {proseWithoutClarify && (
          <CouncilMarkdown text={proseWithoutClarify} author={author} outputId={answer.id} />
        )}
        {clarification ? (
          <CouncilClarificationCard
            key={answer.id}
            card={clarification}
            disabled={disabled}
            onConfirm={onConfirm}
          />
        ) : (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            {t('council.handoff', 'Hand off to AI')}
            <ArrowUpRight />
          </Button>
        )}
        {open && (
          <CouncilHandoffDialog turn={turn} answer={answer} onClose={() => setOpen(false)} />
        )}
      </section>
    </CouncilMessageMenu>
  )
}
