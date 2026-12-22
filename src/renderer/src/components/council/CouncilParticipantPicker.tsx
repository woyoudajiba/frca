import { useMeetingSetup } from './use-council-setup'
import { quickParticipant } from './council-quick-meeting'
import type { CouncilWorkspace } from '@/runtime/council/council-host-discovery'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useCallback, useState } from 'react'
import { Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetHeader
} from '@/components/ui/sheet'
import { ensureUniqueParticipantHandles } from '../../../../shared/council/council-participant-identity'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import { CouncilParticipantRow } from './CouncilParticipantRow'
import { CouncilSelect, participantHost } from './CouncilSelect'

function makeParticipant(
  agent: 'codex' | 'claude',
  workspace?: CouncilWorkspace
): CouncilParticipant {
  if (workspace) {
    return quickParticipant(agent, workspace, true)
  }
  return {
    id: createNonSecureContextUuid(),
    agent,
    handle: agent,
    displayName: agent === 'codex' ? 'Codex' : 'Claude',
    workspace: { authority: { endpoint: { kind: 'self' }, at: 'local' }, id: '' },
    workspaceKind: 'git-worktree',
    role: { preset: 'custom', instruction: '' },
    enabled: true
  }
}

export function CouncilParticipantPicker({
  configuration,
  existing,
  onSave,
  onClose
}: {
  configuration?: CouncilConfiguration
  existing: boolean
  onSave: (config: CouncilConfiguration) => Promise<void>
  onClose: () => void
}) {
  const t = useTranslate()
  const { defaultWorkspace } = useMeetingSetup()
  const [title, setTitle] = useState(configuration?.title ?? '')
  const [participants, setParticipants] = useState(
    () =>
      configuration?.participants ?? [
        makeParticipant('codex', defaultWorkspace),
        makeParticipant('claude', defaultWorkspace)
      ]
  )
  const [selected, setSelected] = useState(configuration?.synthesizerId ?? participants[0].id)
  const [expanded, setExpanded] = useState(participants[0].id)
  const [ready, setReady] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const markReady = useCallback(
    (id: string, value: boolean) =>
      setReady((prev) => (prev[id] === value ? prev : { ...prev, [id]: value })),
    []
  )
  const normalized = ensureUniqueParticipantHandles(participants)
  const enabled = normalized.filter((p) => p.enabled)
  const synthesizerId = enabled.find((p) => p.id === selected)?.id ?? enabled[0]?.id ?? ''
  const valid =
    (!existing || title.trim()) &&
    enabled.length &&
    enabled.every((p) => ready[p.id]) &&
    normalized.every((p) => p.workspace.id)
  async function save() {
    if (!valid || saving) {
      return
    }
    setError(false)
    setSaving(true)
    const config: CouncilConfiguration = {
      title: title.trim(),
      mode: 'discussion',
      participants: normalized,
      synthesizerId,
      anonymousReview: false
    }
    try {
      await onSave(config)
      onClose()
    } catch {
      setError(true)
      setSaving(false)
    }
  }
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose()
        }
      }}
    >
      <SheetContent className="flex min-h-0 w-full flex-col sm:max-w-lg" showCloseButton={!saving}>
        <SheetHeader>
          <SheetTitle>{t('council.advanced', 'Advanced')}</SheetTitle>
          <SheetDescription>
            {t(
              'council.privacy',
              'Each selected host receives the question and discussion. Models can use tools and edit files as allowed by their workspace permissions.'
            )}
          </SheetDescription>
        </SheetHeader>
        <fieldset
          disabled={saving}
          className="scrollbar-sleek min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pb-4"
        >
          <label className="grid gap-1.5 text-sm font-medium">
            {t('council.title', 'Meeting title')}
            <Input
              maxLength={256}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('council.titleHint', 'What are you deciding?')}
            />
          </label>
          <h3 className="mt-5 border-b pb-2 text-sm font-medium">
            {t('council.participants', 'Participants')}
          </h3>
          {participants.map((p) => (
            <CouncilParticipantRow
              key={`${p.id}:${participantHost(p)}`}
              participant={p}
              expanded={expanded === p.id}
              onToggle={() => setExpanded(expanded === p.id ? '' : p.id)}
              onReady={markReady}
              onRemove={
                participants.length > 1
                  ? () => setParticipants((prev) => prev.filter((item) => item.id !== p.id))
                  : undefined
              }
              onChange={(change) =>
                setParticipants((prev) =>
                  prev.map((item) => (item.id === p.id ? { ...item, ...change } : item))
                )
              }
            />
          ))}
          <div className="mt-3">
            <Button
              variant="outline"
              size="sm"
              disabled={participants.length >= 32}
              onClick={() => {
                const next = makeParticipant('codex', defaultWorkspace)
                setParticipants((prev) => ensureUniqueParticipantHandles([...prev, next]))
                setExpanded(next.id)
              }}
            >
              <Plus />
              {t('council.add', 'Add participant')}
            </Button>
          </div>
          {normalized.some((p, i) => p.handle !== participants[i].handle) && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t('council.unique', 'Handles on save')} ·{' '}
              {normalized.map((p) => `@${p.handle}`).join(', ')}
            </p>
          )}
          <div className="mt-5 grid gap-2 text-sm">
            {t('council.synthesizer', 'Synthesizer')}
            <CouncilSelect
              label={t('council.synthesizer', 'Synthesizer')}
              value={synthesizerId}
              items={enabled.map((p) => ({ id: p.id, label: `@${p.handle}` }))}
              onChange={setSelected}
            />
          </div>
        </fieldset>
        <div className="border-t p-4">
          {error && (
            <p role="alert" className="mb-2 text-sm text-destructive">
              {t('council.saveError', 'Could not save. Reopen settings to check for changes.')}
            </p>
          )}
          {!enabled.length && (
            <p className="mb-2 text-sm text-muted-foreground">
              {t('council.enableOne', 'Include at least one participant.')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={saving} onClick={onClose}>
              {t('council.cancel', 'Cancel')}
            </Button>
            <Button disabled={!valid || saving} onClick={() => void save()}>
              {t('council.save', 'Save changes')}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
