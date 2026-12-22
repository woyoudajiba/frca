import { useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { progressKey } from '@/store/slices/council/council-slice-contract'
import type { CouncilOutput, CouncilTurn } from '../../../../shared/council/council-types'
import { useCouncilActions } from './CouncilWorkbench'

type Props = { turn: CouncilTurn; output: CouncilOutput }

export function CouncilParticipantAction({ turn, output, menu }: Props & { menu?: boolean }) {
  const t = useTranslate()
  const { locked } = useCouncilActions()
  const [busy, setBusy] = useState(false)
  const stop = output.status === 'running' || output.status === 'pending'
  const live = turn.status === 'running'
  if (output.stage === 'reviewing' || (!stop && live && output.stage !== turn.currentStage)) {
    return null
  }
  const disabled = busy || (!stop && !live && locked)
  async function act() {
    setBusy(true)
    try {
      await appStoreActions.controlCouncilParticipant(turn, output, stop ? 'cancel' : 'retry')
    } catch {
      toast.error(
        t('council.actionError', 'Could not confirm the change. Check the meeting and retry.')
      )
    } finally {
      setBusy(false)
    }
  }
  const contents = stop ? (
    <>
      <Square />
      {t('council.stopModel', 'Stop')}
    </>
  ) : (
    <>
      <RotateCcw />
      {t('council.rerunModel', 'Rerun model')}
    </>
  )
  return menu ? (
    <ContextMenuItem disabled={disabled} onSelect={() => void act()}>
      {contents}
    </ContextMenuItem>
  ) : (
    <Button variant="ghost-muted" size="xs" disabled={disabled} onClick={() => void act()}>
      {contents}
    </Button>
  )
}

export function CouncilParticipantActivity({ turn, output }: Props) {
  const t = useTranslate()
  const preview = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const progress = useAppStoreEntry(
    'councilProgressByKey',
    progressKey(turn.councilId, turn.id, output.stage, output.participantId)
  )
  useLayoutEffect(() => {
    if (preview.current && following.current) {
      preview.current.scrollTop = preview.current.scrollHeight
    }
  }, [progress?.textPreview])
  return (
    <div className="min-w-0 space-y-2">
      <Badge variant="compactMuted" className="max-w-full">
        <LoadingSpinner className="size-3" />
        <span className="truncate">
          {progress?.toolLabel
            ? t('council.usingTool', 'Using {{tool}}', { tool: progress.toolLabel })
            : t('council.running', 'Running')}
        </span>
      </Badge>
      {progress?.textPreview && (
        <div
          ref={preview}
          onScroll={(event) => {
            const el = event.currentTarget
            following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 20
          }}
          className="scrollbar-sleek max-h-64 overflow-auto text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere"
        >
          {progress.textPreview}
        </div>
      )}
    </div>
  )
}
