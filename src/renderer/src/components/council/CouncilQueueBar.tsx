import type { QueuedMessage } from '@/store/slices/council/council-queue-storage'
import { ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import type { FollowUpState, CouncilFollowUps } from '@/runtime/council/council-follow-ups'

export function CouncilQueueBar({
  queue,
  state,
  onEdit,
  persisted
}: {
  queue: CouncilFollowUps
  state: FollowUpState
  persisted: boolean
  onEdit: (item: QueuedMessage) => void
}) {
  const t = useTranslate()
  return (
    <section className="space-y-1 rounded-xl border bg-card px-3 py-2 text-card-foreground">
      {!persisted && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            'council.queueVolatile',
            'Storage unavailable. Queued messages will be lost on restart.'
          )}
        </p>
      )}
      <h3 className="text-xs font-medium">
        {t('council.queuedItems', 'Queued ({{number}})', { number: state.items.length })}
      </h3>
      <div className="scrollbar-sleek max-h-32 overflow-y-auto">
        {state.items.map((item: QueuedMessage) => {
          const count = item.files.length + (item.stagedAttachments?.length ?? 0)
          const sending = state.sending === item.id
          return (
            <div className="border-t py-1 first:border-0" key={item.id}>
              <div className="flex items-center gap-1.5">
                {sending && <LoadingSpinner className="size-3.5" />}
                <span className="min-w-0 flex-1 truncate text-sm" title={item.text}>
                  {item.text || item.stagedAttachments?.[0]?.name || item.files[0]?.name}
                </span>
                {!!count && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {t('council.attachedCount', '{{number}} attached', {
                      number: count
                    })}
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={sending}
                  title={t('council.editQueue', 'Edit')}
                  aria-label={t('council.editQueue', 'Edit')}
                  onClick={() => {
                    queue.remove(item.id)
                    onEdit(item)
                  }}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={!!state.sending}
                  title={t('council.interrupt', 'Stop the current turn and send this now')}
                  onClick={() => queue.sendNow(item.id)}
                >
                  <ArrowUp />
                  {t('council.sendNow', 'Send now')}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={sending}
                  aria-label={t('council.delete', 'Delete')}
                  title={t('council.delete', 'Delete')}
                  onClick={() => queue.remove(item.id)}
                >
                  <Trash2 />
                </Button>
              </div>
              {state.failed === item.id && (
                <p role="alert" className="text-xs text-destructive">
                  {t(
                    'council.queueError',
                    'Queue paused. Check the meeting and attachments, then edit or retry.'
                  )}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
