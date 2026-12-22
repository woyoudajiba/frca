import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { councilClient, openCouncilDraft } from '@/runtime/council/council-client'
import type { CouncilTurn, CouncilOutput } from '../../../../shared/council/council-types'
import { createStructuredAgentSessionOperationId } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { CouncilSelect, useParticipantLocation } from './CouncilSelect'

export function CouncilHandoffDialog({
  turn,
  answer,
  onClose
}: {
  turn: CouncilTurn
  answer: Pick<CouncilOutput, 'participantId' | 'content'>
  onClose: () => void
}) {
  const t = useTranslate()
  const [text, setText] = useState(answer.content)
  const [id, setId] = useState(answer.participantId)
  const target = turn.frozenParticipants.find((p) => p.id === id)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const operation = useRef<string | null>(null)
  const location = useParticipantLocation()
  async function handoff() {
    if (!target || busy || !text.trim()) {
      return
    }
    setBusy(true)
    setFailed(false)
    operation.current ??= createStructuredAgentSessionOperationId(createNonSecureContextUuid)
    try {
      const result = await councilClient.handoff({
        councilId: turn.councilId,
        turnId: turn.id,
        participantId: id,
        operationId: operation.current
      })
      await openCouncilDraft(result, target, text)
      onClose()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent surface="security" scrollable>
        <DialogHeader>
          <DialogTitle>{t('council.handoff', 'Hand off to AI')}</DialogTitle>
          <DialogDescription>
            {t(
              'council.confirm',
              'Open a new chat with an editable draft. Nothing is sent until you review and send it in chat.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          {t('council.target', 'Target agent and workspace')}
          <CouncilSelect
            label={t('council.target', 'Target agent and workspace')}
            value={id}
            disabled={busy || failed}
            items={turn.frozenParticipants.map((p) => ({
              id: p.id,
              label: `@${p.handle} · ${p.displayName}`,
              disabled: p.workspace.authority.at !== 'local'
            }))}
            onChange={setId}
          />
          {target && (
            <p className="text-xs wrap-anywhere">
              {location(target)} · {target.model ?? target.agent}
            </p>
          )}
        </div>
        <label className="grid gap-2 text-sm">
          {t('council.draft', 'Editable draft')}
          <Textarea
            disabled={busy || failed}
            rows={9}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              'council.handoffError',
              'Could not confirm the chat opened. Retry uses the same launch request.'
            )}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('council.cancel', 'Cancel')}
          </Button>
          <Button disabled={!target || busy || !text.trim()} onClick={() => void handoff()}>
            {busy ? t('council.opening', 'Opening…') : t('council.openDraft', 'Open draft in chat')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
