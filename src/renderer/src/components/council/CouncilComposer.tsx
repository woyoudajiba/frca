import { useImperativeHandle, type Ref, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Plus, Paperclip } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import type { CouncilTurn } from '../../../../shared/council/council-types'
import { parseCouncilMentions } from '../../../../shared/council/council-mentions'
import { resolveCouncilReferences } from '../../../../shared/council/council-reference-resolution'
import { toast } from 'sonner'
import type { CouncilMessage } from '@/runtime/council/council-attachments'
import type { QueuedMessage, StagedAttachment } from '@/store/slices/council/council-queue-storage'
import type { usePersistedCouncilQueue } from '@/store/slices/council/use-persisted-council-queue'
import { CouncilQueueBar } from './CouncilQueueBar'
import { CouncilAttachmentBar } from './CouncilAttachmentBar'
import { CouncilSlashMenu, useSlashCommands } from './CouncilSlashMenu'
import { CouncilMentionMenu, mentionSuggestions, type Suggestion } from './CouncilMentionMenu'

export type CouncilComposerHandle = { insert: (value: string) => void }

export function CouncilComposer({
  ref,
  session,
  children,
  turns,
  disabled,
  running,
  followUps,
  onEditQueued,
  onSubmit
}: {
  ref: Ref<CouncilComposerHandle>
  session?: CouncilConfiguration
  children: ReactNode
  turns: CouncilTurn[]
  disabled: boolean
  running: boolean
  onEditQueued: (item: QueuedMessage) => void
  followUps: ReturnType<typeof usePersistedCouncilQueue>
  onSubmit: (message: CouncilMessage & Pick<QueuedMessage, 'stagedAttachments'>) => Promise<boolean>
}) {
  const t = useTranslate()
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [staged, setStaged] = useState<StagedAttachment[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [dragging, setDragging] = useState(false)
  const sending = useRef(false)
  function addFiles(incoming: File[]) {
    setFiles((previous) => [...previous, ...incoming])
  }
  const menuId = useId()
  const [text, setText] = useState('')
  const [caret, setCaret] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  const composing = useRef(false)
  const participants = session?.participants ?? []
  const parsed = parseCouncilMentions(text, participants)
  const ambiguous = parsed.ambiguous[0]
  const refs = resolveCouncilReferences(parsed.referenceParticipantIds, turns, participants)
  const { items, quote, match } = mentionSuggestions(text, caret, participants, turns)
  const commands = useSlashCommands()
  const slash = caret === null ? null : text.slice(0, caret).match(/(?<!\S)\/([\p{L}\d-]*)$/u)
  const starters = slash
    ? commands.filter((command) => command.label.toLowerCase().startsWith(slash[1].toLowerCase()))
    : []
  const count = items.length + starters.length
  const active = index < count ? index : 0
  const blocked =
    !session ||
    disabled ||
    !!ambiguous ||
    (!text.trim() && !files.length && !staged.length) ||
    text.length > 60000
  function refresh(el: HTMLTextAreaElement) {
    setCaret(!composing.current && el.selectionStart === el.selectionEnd ? el.selectionStart : null)
    setIndex(0)
  }
  function insert(value: string, replace = false) {
    const el = input.current
    if (!el) {
      return
    }
    const start = replace ? (match?.index ?? slash?.index ?? el.selectionStart) : el.selectionStart
    const before = text.slice(0, start)
    const replacement = !replace && before && !/\s$/.test(before) ? ` ${value}` : value
    const next = before + replacement + text.slice(el.selectionEnd)
    const position = start + replacement.length
    setText(next)
    setCaret(replace ? null : position)
    setIndex(0)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(position, position)
    })
  }
  useImperativeHandle(ref, () => ({ insert }))
  function pick(item: Suggestion) {
    insert(`${quote ? '@@' : '@'}${item.participant.handle} `, true)
  }
  function start(command: (typeof commands)[number]) {
    insert(`${command.prompt}\n`, true)
  }
  async function send() {
    if (blocked || composing.current || sending.current) {
      return
    }
    sending.current = true
    setCaret(null)
    try {
      if (await onSubmit({ text, files, stagedAttachments: staged })) {
        setStaged((old) => old.filter((file) => !staged.includes(file)))
        setText((previous) => (previous === text ? '' : previous))
        setFiles((previous) => previous.filter((file) => !files.includes(file)))
      }
    } finally {
      sending.current = false
    }
  }
  return (
    <div
      className="relative mx-auto w-full max-w-3xl space-y-3 px-4 pb-4 pt-2"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) {
          setDragging(false)
        }
      }}
      onDrop={(e) => {
        setDragging(false)
        if (!e.dataTransfer.types.includes('Files')) {
          return
        }
        e.preventDefault()
        e.stopPropagation()
        if (
          Array.from(e.dataTransfer.items).some((item) => item.webkitGetAsEntry?.()?.isDirectory)
        ) {
          toast.error(t('council.filesOnly', 'Attach individual files instead of folders.'))
          return
        }
        addFiles(Array.from(e.dataTransfer.files))
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-ring bg-background/95 text-sm">
          <Paperclip className="size-4" />
          {t('council.drop', 'Drop to attach files')}
        </div>
      )}
      {followUps.state.items.length > 0 && (
        <CouncilQueueBar
          {...followUps}
          onEdit={(item) => {
            onEditQueued(item)
            setStaged((old) => [...(item.stagedAttachments ?? []), ...old])
            setText((previous) => [item.text, previous].filter(Boolean).join('\n'))
            setFiles((previous) => [...item.files, ...previous])
            setCaret(null)
            input.current?.focus()
          }}
        />
      )}
      {children}
      <div className="relative space-y-2">
        {!!starters.length && (
          <CouncilSlashMenu id={menuId} items={starters} index={active} onPick={start} />
        )}
        {!!items.length && (
          <CouncilMentionMenu
            id={menuId}
            items={items}
            index={active}
            quote={quote}
            onPick={pick}
          />
        )}
        {!!refs.length && (
          <div className="flex flex-wrap gap-1">
            {refs.map((r) => (
              <Badge key={r.participantId} variant="outline" title={r.content ?? undefined}>
                @@{r.handle} ·{' '}
                {r.missing ? t('council.noQuote', 'No prior answer') : r.content?.slice(0, 40)}
              </Badge>
            ))}
          </div>
        )}
        {ambiguous && (
          <p role="alert" className="text-xs text-destructive">
            {t(
              'council.ambiguous',
              '{{token}} matches several participants. Choose a unique handle.',
              { token: ambiguous.token }
            )}{' '}
            {participants
              .filter((p) => ambiguous.candidateIds.includes(p.id))
              .map((p) => ambiguous.kind + p.handle)
              .join(', ')}
          </p>
        )}
        {(files.length > 0 || staged.length > 0) && (
          <CouncilAttachmentBar
            staged={staged}
            removeStaged={(index) => setStaged((old) => old.filter((_, i) => i !== index))}
            files={files}
            onRemove={(index) => setFiles((previous) => previous.filter((_, i) => i !== index))}
          />
        )}
        <Textarea
          onPaste={(e) => {
            const incoming = Array.from(e.clipboardData.files)
            if (incoming.length) {
              e.preventDefault()
              e.stopPropagation()
              addFiles(incoming)
            }
          }}
          ref={input}
          value={text}
          rows={3}
          maxLength={60000}
          aria-label={t('council.question', 'Meeting question')}
          placeholder={t(
            'council.placeholder',
            'Ask the council… Use @ to address someone or @@ to quote a reply.'
          )}
          aria-invalid={!!ambiguous}
          aria-autocomplete="list"
          aria-controls={count ? menuId : undefined}
          aria-activedescendant={count ? `${menuId}-${active}` : undefined}
          onChange={(e) => {
            setText(e.target.value)
            refresh(e.target)
          }}
          onClick={(e) => refresh(e.currentTarget)}
          onBlur={() => setCaret(null)}
          onCompositionStart={() => {
            composing.current = true
            setCaret(null)
          }}
          onCompositionEnd={(e) => {
            composing.current = false
            refresh(e.currentTarget)
          }}
          onKeyUp={(e) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
              refresh(e.currentTarget)
            }
          }}
          onKeyDown={(e) => {
            if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey) {
              return
            }
            if (count && ['ArrowUp', 'ArrowDown', 'Escape', 'Tab', 'Enter'].includes(e.key)) {
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Escape') {
                setCaret(null)
              } else if (e.key === 'Tab' || e.key === 'Enter') {
                if (starters.length) {
                  start(starters[active])
                } else {
                  pick(items[active])
                }
              } else {
                setIndex((active + count + (e.key === 'ArrowDown' ? 1 : -1)) % count)
              }
            } else if (e.key === 'Enter') {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-1">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
              input.current?.focus()
            }}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('council.attach', 'Attach files')}
            title={t('council.attach', 'Attach files')}
            onClick={() => picker.current?.click()}
          >
            <Plus />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => insert('@')}>
            <span aria-hidden>@</span>
            {t('council.address', 'Mention')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => insert('@@')}>
            <span aria-hidden>@@</span>
            {t('council.reference', 'Quote')}
          </Button>
          <Button className="ml-auto" size="sm" disabled={blocked} onClick={() => void send()}>
            <ArrowUp />
            {running ? t('council.queueSend', 'Queue') : t('council.send', 'Send')}
          </Button>
        </div>
      </div>
    </div>
  )
}
