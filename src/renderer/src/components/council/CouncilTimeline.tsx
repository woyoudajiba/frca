import { councilErrorCopy, councilErrorMessage } from './council-error-copy'
import { CouncilSetupJump } from './CouncilSetupJump'
import { displayCouncilPrompt } from '@/runtime/council/council-attachments'
import { CouncilMessageMenu } from './CouncilMessageMenu'
import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, FileText, MessagesSquare, RotateCcw, Vote } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { CouncilTurnView } from '@/store/slices/council/council-slice-contract'
import { CouncilSynthesis } from './CouncilSynthesis'
import { CouncilResponseCard } from './CouncilResponseCard'
import { CouncilReviewPanel } from './CouncilReviewPanel'
import { CouncilStageProgress } from './CouncilStageProgress'

type Controls = {
  onAction: (id: string, action: 'cancel' | 'retry') => void
  onConfirm?: (summary: string) => Promise<boolean>
  disabled: boolean
  running: boolean
}

function ProcessDrawer({ turn, pending }: { turn: CouncilTurnView; pending: boolean }) {
  const t = useTranslate()
  const [expanded, setExpanded] = useState<boolean>()
  const open = expanded ?? (pending || turn.status === 'failed')
  const drafts = turn.outputs.filter((o) => o.stage === 'drafting')
  const replies = turn.outputs.filter((o) => o.stage === 'discussing')
  const review = turn.anonymousReview && turn.publicReviews
  if (!drafts.length && !replies.length && !review) {
    return null
  }
  if (
    turn.effectiveParticipantIds.length === 1 &&
    drafts.some((o) => o.id === turn.finalOutputId && o.status === 'completed')
  ) {
    return null
  }
  const rounds = [
    {
      id: 'drafting',
      title: t('council.roundOne', 'Round 1 · Model drafts'),
      icon: FileText,
      outputs: drafts
    },
    {
      id: 'discussing',
      title: t('council.roundTwo', 'Round 2 · Direct replies to each other'),
      icon: MessagesSquare,
      outputs: replies
    }
  ]
  return (
    <Collapsible open={open} onOpenChange={setExpanded}>
      <CollapsibleTrigger asChild>
        <Button className="group" size="sm" variant="ghost">
          <ChevronRight className="group-data-[state=open]:rotate-90" />
          {open
            ? t('council.collapse', 'Hide discussion')
            : t('council.evidence', 'View drafts and peer replies')}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 ml-3 space-y-5 border-l pl-3 @lg:pl-5">
          {rounds.map(
            ({ id, title, icon: Icon, outputs }) =>
              outputs.length > 0 && (
                <section key={id} className="space-y-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    {title}
                  </h3>
                  {outputs.map((output) => (
                    <CouncilResponseCard key={output.id} turn={turn} output={output} />
                  ))}
                </section>
              )
          )}
          {review && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Vote className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                {t('council.scores', 'Anonymous review and scores')}
              </h3>
              <CouncilReviewPanel review={review} />
            </section>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Turn({
  turn,
  onAction,
  onConfirm,
  running,
  disabled
}: { turn: CouncilTurnView } & Controls) {
  const t = useTranslate()
  const message = displayCouncilPrompt(turn.prompt)
  const { status } = turn
  const pending = status === 'queued' || status === 'running'
  const synthesis = turn.outputs.find((o) => o.stage === 'synthesizing' && o.status !== 'completed')
  const retrying = turn.outputs.some((o) => o.status === 'running')
  const setupFailures = turn.outputs.filter(
    (o) => o.status === 'failed' && councilErrorCopy(o.error).suggestSetup
  )
  const setupId =
    setupFailures.length === 1
      ? setupFailures[0].participantId
      : turn.effectiveParticipantIds.length === 1
        ? turn.effectiveParticipantIds[0]
        : undefined
  const needsSetup =
    (status === 'partial' && setupFailures.length > 0) ||
    (!!turn.error && councilErrorCopy(turn.error).suggestSetup && !setupFailures.length)
  const outcomes = {
    partial: t('council.partial', 'Partial result'),
    failed: t('council.failed', 'Failed'),
    cancelled: t('council.cancelled', 'Cancelled')
  }
  return (
    <article className="min-w-0 space-y-3 py-4">
      <CouncilMessageMenu turn={turn}>
        <div className="ml-auto w-fit max-w-[88%] space-y-2 rounded-2xl rounded-tr-md bg-secondary px-4 py-2.5 text-secondary-foreground">
          <h2 className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
            {message.text}
          </h2>
          {message.files.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {message.files.map((name, i) => (
                <Badge key={i} variant="outline" className="max-w-full">
                  <span className="truncate">{name}</span>
                </Badge>
              ))}
            </div>
          )}
          {turn.references.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {turn.references.map((ref) => (
                <Badge variant="outline" className="max-w-full" key={ref.participantId}>
                  <span className="truncate">
                    @@{ref.handle}
                    {ref.missing && ` · ${t('council.noQuote', 'No prior answer')}`}
                  </span>
                </Badge>
              ))}
            </div>
          )}
        </div>
      </CouncilMessageMenu>
      {pending ? (
        <CouncilStageProgress
          turn={turn}
          disabled={disabled}
          onCancel={() => onAction(turn.id, 'cancel')}
        />
      ) : (
        status !== 'completed' && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={turn.status === 'failed' ? 'destructive' : 'secondary'}>
              {outcomes[status]}
            </Badge>
            {needsSetup && (
              <CouncilSetupJump
                participant={turn.frozenParticipants.find((p) => p.id === setupId)}
              />
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={running || disabled}
              onClick={() => onAction(turn.id, 'retry')}
            >
              <RotateCcw />
              {t('council.retry', 'Retry')}
            </Button>
          </div>
        )
      )}
      {turn.error && (
        <p role="alert" className="text-sm wrap-anywhere text-destructive">
          {councilErrorMessage(t, turn.error)}
        </p>
      )}
      <CouncilSynthesis turn={turn} disabled={disabled || running} onConfirm={onConfirm} />
      <ProcessDrawer turn={turn} pending={pending || retrying} />
      {synthesis && <CouncilResponseCard turn={turn} output={synthesis} />}
    </article>
  )
}

export function CouncilTimeline({
  turns,
  onConfirm,
  ...controls
}: { turns: CouncilTurnView[] } & Controls) {
  const t = useTranslate()
  const end = useRef<HTMLDivElement>(null)
  const latest = turns.at(-1)?.id
  const active = turns.at(-1)?.status === 'running'
  useLayoutEffect(() => {
    const list = end.current
    const viewport = list?.parentElement
    if (!list || !viewport || !active) {
      list?.lastElementChild?.scrollIntoView({ block: 'start' })
      return
    }
    let following = true
    const follow = () => {
      if (following) {
        viewport.scrollTop = viewport.scrollHeight
      }
    }
    const update = () => {
      following = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 32
    }
    const observer = new ResizeObserver(follow)
    observer.observe(list)
    viewport.addEventListener('scroll', update)
    follow()
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', update)
    }
  }, [latest, active])
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
      {!turns.length ? (
        <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-3 px-6 py-8 text-center">
          <MessagesSquare className="size-7 text-muted-foreground" />
          <h2 className="text-lg font-semibold">
            {t('council.ask', 'What would you like to discuss?')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(
              'council.askHint',
              'Choose who answers below. They’ll compare ideas and give you one clear summary.'
            )}
          </p>
        </div>
      ) : (
        <div ref={end} className="mx-auto max-w-3xl px-4 py-2">
          {turns.map((turn) => (
            <Turn
              key={turn.id}
              turn={turn}
              {...controls}
              onConfirm={turn.id === latest ? onConfirm : undefined}
            />
          ))}
        </div>
      )}
    </div>
  )
}
