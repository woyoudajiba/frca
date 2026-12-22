import { useEffect, useRef, useState } from 'react'
import { Copy, MessageSquare, Pencil, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import { appStoreActions } from '@/store/actions'
import { councilKey } from '@/store/slices/council/council-slice-contract'
import type { CouncilSession } from '../../../../shared/council/council-types'
import { useCouncilCopy } from './use-council-copy'

function SessionRow({
  session,
  pinned,
  onSelect
}: {
  session: CouncilSession
  pinned: boolean
  onSelect: () => void
}) {
  const t = useTranslate()
  const copy = useCouncilCopy()
  const { id, title } = session
  const key = councilKey(id)
  const current = useAppStoreKey('activeCouncilKey', (active) => active === key)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) {
      input.current?.select()
    }
  }, [editing])

  async function remove() {
    setBusy(true)
    try {
      await appStoreActions.deleteCouncil(id)
      setConfirm(false)
    } catch {
      toast.error(t('council.deleteFailed', 'Could not delete the meeting.'))
    } finally {
      setBusy(false)
    }
  }
  function rename(value: string) {
    setEditing(false)
    void appStoreActions
      .renameCouncil(id, value)
      .catch(() =>
        toast.error(
          t(
            'council.renameFailed',
            'Could not rename the meeting. Check for an active turn or a newer title.'
          )
        )
      )
  }
  if (editing) {
    return (
      <Input
        ref={input}
        defaultValue={title}
        maxLength={256}
        aria-label={t('council.rename', 'Rename')}
        onBlur={(event) => rename(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') {
              event.currentTarget.value = title
            }
            event.currentTarget.blur()
          }
        }}
      />
    )
  }
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Button
            size="sm"
            variant={current ? 'secondary' : 'ghost'}
            className="w-full justify-start"
            title={title}
            aria-current={current ? 'page' : undefined}
            onClick={() => {
              if (!current) {
                appStoreActions.selectCouncil(key)
              }
              onSelect()
            }}
          >
            {pinned ? <Pin /> : <MessageSquare />}
            <span className="truncate">{title}</span>
          </Button>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => appStoreActions.toggleCouncilPin(id)}>
            {pinned ? <PinOff /> : <Pin />}
            {pinned ? t('council.unpin', 'Unpin') : t('council.pin', 'Pin')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => setEditing(true)}>
            <Pencil />
            {t('council.rename', 'Rename')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void copy(title)}>
            <Copy />
            {t('council.copyTitle', 'Copy title')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
            <Trash2 />
            {t('council.delete', 'Delete')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {confirm && (
        <Dialog open onOpenChange={setConfirm}>
          <DialogContent surface="security" size="compact" busy={busy}>
            <DialogHeader>
              <DialogTitle>
                {t('council.deleteTitle', 'Delete “{{title}}”?', { title })}
              </DialogTitle>
              <DialogDescription>
                {t(
                  'council.deleteHint',
                  'This stops any active turn and permanently removes the meeting history. Workspace files are kept.'
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(false)}>
                {t('council.cancel', 'Cancel')}
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
                {t('council.delete', 'Delete')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

export function CouncilSessionSidebar({
  searchRequest,
  onNew,
  onSelect
}: {
  searchRequest: number
  onNew: () => void
  onSelect: () => void
}) {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (searchRequest) {
      search.current?.focus()
      search.current?.select()
    }
  }, [searchRequest])
  const sessions = useAppStoreFields(
    ['councilOrder', 'councilsByKey'],
    useShallow((state) => state.councilOrder.map((key) => state.councilsByKey[key]))
  )
  const pins = useAppStoreKey('pinnedCouncilIds')
  const filter = query.trim().toLowerCase()
  const shown = sessions.filter((session) => session.title.toLowerCase().includes(filter))
  const pinned = new Set(pins)
  const groups = [
    { label: t('council.pinned', 'Pinned'), rows: shown.filter((s) => pinned.has(s.id)) },
    { label: t('council.recent', 'Recent'), rows: shown.filter((s) => !pinned.has(s.id)) }
  ]
  return (
    <nav
      className="flex h-full min-h-0 flex-col gap-3 px-3 py-4"
      aria-label={t('council.history', 'History')}
    >
      <Button variant="outline" size="sm" className="w-full justify-start" onClick={onNew}>
        <Plus />
        {t('council.new', 'New meeting')}
      </Button>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={search}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('council.search', 'Search meetings')}
          placeholder={t('council.search', 'Search meetings')}
          inset="leadingIcon"
        />
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 space-y-4 overflow-y-auto">
        {groups.map(
          ({ label, rows }) =>
            rows.length > 0 && (
              <section key={label} className="space-y-1">
                <h2 className="px-2 text-xs font-medium text-muted-foreground">{label}</h2>
                {rows.map((session) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    pinned={pinned.has(session.id)}
                    onSelect={onSelect}
                  />
                ))}
              </section>
            )
        )}
        {!shown.length && (
          <p className="px-2 text-xs text-muted-foreground">
            {filter
              ? t('council.noMatches', 'No matching meetings')
              : t('council.noHistory', 'Meetings appear here after you send a question.')}
          </p>
        )}
      </div>
    </nav>
  )
}
