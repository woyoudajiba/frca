import { councilErrorMessage } from './council-error-copy'
import { Check, CircleAlert, Clock, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilTurnView } from '@/store/slices/council/council-slice-contract'
import { isCompletedCouncilOutput } from '../../../../shared/council/council-reference-resolution'
import { participantLabel } from './council-participant-label'

function currentParticipants(turn: CouncilTurnView) {
  switch (turn.currentStage) {
    case 'drafting':
      return turn.effectiveParticipantIds
    case 'discussing':
      return turn.outputs
        .filter((o) => o.stage === 'drafting' && isCompletedCouncilOutput(o))
        .map((o) => o.participantId)
    case 'synthesizing':
      return [turn.effectiveSynthesizerId]
    // Individual ballots are private and the runtime only signals completion in aggregate.
    case 'reviewing':
    case null:
      return []
  }
}

export function CouncilStageProgress({
  turn,
  disabled,
  onCancel
}: {
  turn: CouncilTurnView
  disabled: boolean
  onCancel: () => void
}) {
  const t = useTranslate()
  const stage = turn.currentStage
  const stages = {
    drafting: t('council.drafts', 'Round 1 · Writing independent answers…'),
    discussing: t('council.discussion', 'Round 2 · Reading and replying to each other…'),
    reviewing: t('council.review', 'Reviewing anonymously…'),
    synthesizing: t('council.synthesis', 'Bringing the answers together…')
  }
  const statuses = {
    running: t('council.running', 'Running'),
    completed: t('council.completed', 'Completed'),
    pending: t('council.waiting', 'Waiting for an answer'),
    failed: t('council.failed', 'Failed'),
    cancelled: t('council.cancelled', 'Cancelled')
  }
  const ids = currentParticipants(turn)
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card px-3 py-2 text-card-foreground">
      <div className="min-w-0 flex-1 space-y-1.5 py-1" role="status">
        <div className="flex items-center gap-2 text-sm font-medium">
          <LoadingSpinner className="size-3.5 shrink-0" />
          {stage ? stages[stage] : t('council.queued', 'Queued')}
        </div>
        {ids.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {ids.map((id) => {
              const output = turn.outputs.find((o) => o.stage === stage && o.participantId === id)
              const live = turn.live?.[id]
              const status = live?.status ?? output?.status ?? 'pending'
              const error = live?.error ?? output?.error
              const name = participantLabel(turn.frozenParticipants, id)
              const Icon =
                status === 'completed'
                  ? Check
                  : status === 'running'
                    ? LoadingSpinner
                    : status === 'pending'
                      ? Clock
                      : CircleAlert
              return (
                <li
                  key={id}
                  className="flex min-w-0 items-center gap-1"
                  title={error ? councilErrorMessage(t, error) : statuses[status]}
                >
                  <Icon className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{name}</span>
                  <span className="sr-only">{statuses[status]}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <Button size="sm" variant="ghost" disabled={disabled} onClick={onCancel}>
        <Square />
        {t('council.cancel', 'Cancel')}
      </Button>
    </div>
  )
}
