import { useCouncilShortcuts, cancelCouncilActivity } from './use-council-shortcuts'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreEntry, useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import { appStoreActions } from '@/store/actions'
import { toast } from 'sonner'
import { stageCouncilMessage, type CouncilMessage } from '@/runtime/council/council-attachments'
import {
  queuedPrompt,
  stagedAttachments,
  type QueuedMessage
} from '@/store/slices/council/council-queue-storage'
import { usePersistedCouncilQueue } from '@/store/slices/council/use-persisted-council-queue'
import { councilClient } from '@/runtime/council/council-client'
import type { CouncilSession } from '../../../../shared/council/council-types'
import { CouncilSessionsFrame, CouncilWorkbench, type CouncilNavigation } from './CouncilWorkbench'
import { CouncilParticipantPicker } from './CouncilParticipantPicker'
import { CouncilTimeline } from './CouncilTimeline'
import { CouncilComposer, type CouncilComposerHandle } from './CouncilComposer'
import { CouncilModelBar } from './CouncilModelBar'
import { CouncilSetupDialog, CouncilSetupButton } from './CouncilSetupDialog'
import { CouncilSetupContext, useCouncilSetup } from './use-council-setup'
import { quickMeeting } from './council-quick-meeting'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'

type MeetingProps = {
  connected?: boolean
  session?: CouncilSession
  loading: boolean
  onNew: () => void
}

export function Meeting({ session, loading, onNew, connected = false }: MeetingProps) {
  const [draftId, setDraftId] = useState(0)
  return (
    <CouncilSessionsFrame
      onNew={() => {
        setDraftId((id) => id + 1)
        onNew()
      }}
    >
      {(nav) => (
        <MeetingBody
          key={session?.id ?? draftId}
          session={session}
          loading={loading}
          nav={nav}
          connected={connected}
        />
      )}
    </CouncilSessionsFrame>
  )
}

function MeetingBody({
  session,
  loading,
  nav,
  connected
}: {
  connected: boolean
  session?: CouncilSession
  loading: boolean
  nav: CouncilNavigation
}) {
  const t = useTranslate()
  const composer = useRef<CouncilComposerHandle>(null)
  const [picker, setPicker] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [draft, setDraft] = useState<CouncilConfiguration | null>()
  const created = useRef<CouncilSession | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const config = draft && session ? { ...draft, title: session.title } : (draft ?? session)
  const setup = useCouncilSetup(config?.participants, async (participants) => {
    if (config) {
      await save({ ...config, participants })
    } else {
      setDraft(undefined)
    }
  })
  const inventory = setup.inventory
  useEffect(() => {
    if (!session && !draft && inventory !== undefined) {
      setDraft(inventory ? quickMeeting(inventory) : null)
    }
  }, [session, draft, inventory])
  const request = useRef<{ input: string; id: string } | null>(null)
  const turns = useAppStoreFields(
    ['activeCouncilKey', 'councilTurnKeys', 'councilTurnsByKey'],
    useShallow((state) =>
      (state.councilTurnKeys[state.activeCouncilKey ?? ''] ?? []).map(
        (id) => state.councilTurnsByKey[id]
      )
    )
  )
  const latest = turns.at(-1)
  const running = latest?.status === 'running' || latest?.status === 'queued'
  const followUps = usePersistedCouncilQueue(connected ? session?.id : undefined)
  const standalone = turns.find(
    (turn) => !turn.currentStage && turn.outputs.some((o) => o.status === 'running')
  )
  const queueing = running || !!standalone || followUps.state.items.length > 0
  const disabled = loading || busy || setup.switchingWorkspace
  const locked = disabled || queueing
  const activity = standalone ?? (running ? latest : undefined)
  useCouncilShortcuts(
    nav.onNew,
    nav.focusSearch,
    session && !disabled && activity
      ? () => void perform(() => cancelCouncilActivity(activity))
      : undefined
  )
  async function send(message: CouncilMessage & Pick<QueuedMessage, 'stagedAttachments'>) {
    if (!config || disabled) {
      return false
    }
    const files = [...(message.stagedAttachments ?? [])]
    let prompt: string
    try {
      if (message.files.length) {
        setBusy(true)
        files.push(...stagedAttachments(await stageCouncilMessage(message, config)))
      }
      prompt = queuedPrompt({ text: message.text, stagedAttachments: files })
    } catch {
      toast.error(
        t(
          'council.attachFailed',
          'Could not prepare the attachments. Check file access and message length.'
        )
      )
      return false
    } finally {
      setBusy(false)
    }
    if (!mounted.current) {
      return false
    }
    if (session && queueing) {
      const item: QueuedMessage = {
        id: createNonSecureContextUuid(),
        text: message.text,
        files: [],
        stagedAttachments: files,
        revision: session.revision,
        selection: { participants: config.participants, synthesizerId: config.synthesizerId }
      }
      followUps.queue.add(item)
      void followUps.queue.resume()
      return true
    }
    return submit({ prompt }, message.text.trim() || files[0]?.name)
  }
  async function save(next: CouncilConfiguration) {
    const current = session ?? created.current
    if (!current) {
      setDraft(next)
      return
    }
    const { title, mode, participants, synthesizerId } = next
    const updated = await councilClient.update(current.id, current.revision, {
      title: title || current.title,
      mode,
      participants,
      synthesizerId,
      anonymousReview: false
    })
    if (mounted.current) {
      if (session) {
        appStoreActions.councilSaved(updated)
        setDraft(undefined)
      } else {
        created.current = updated
        setDraft(updated)
      }
    }
    return updated
  }
  async function perform(action: () => Promise<unknown>) {
    if (disabled) {
      return false
    }
    setBusy(true)
    setError(false)
    try {
      await action()
      return true
    } catch {
      setError(true)
      return false
    } finally {
      setBusy(false)
    }
  }
  function submit(input: { prompt: string } | { turnId: string }, titleHint?: string) {
    return perform(async () => {
      if (!config) {
        return
      }
      let current = session ?? created.current
      if ('prompt' in input) {
        if (!current) {
          const title =
            config.title || (titleHint ?? input.prompt).trim().split('\n')[0].slice(0, 64).trim()
          current = await councilClient.create({ ...config, title, anonymousReview: false })
          created.current = current
          setDraft(current)
        } else if (config !== current || current.anonymousReview) {
          current = (await save(config)) ?? current
        }
      }
      if (!current) {
        return
      }
      const identity = JSON.stringify([current.id, input])
      if (request.current?.input !== identity) {
        request.current = { input: identity, id: createNonSecureContextUuid() }
      }
      const base = { councilId: current.id, idempotencyKey: request.current.id }
      await ('prompt' in input
        ? councilClient.submit({ ...base, ...input, revision: current.revision })
        : councilClient.retry({ ...base, ...input }))
      request.current = null
      if (!session && mounted.current) {
        appStoreActions.councilSaved(current)
      }
    })
  }
  return (
    <CouncilSetupContext.Provider value={setup}>
      <CouncilWorkbench
        nav={nav}
        turns={turns}
        participants={config?.participants ?? []}
        insert={(value) => composer.current?.insert(value)}
        retry={(turnId) => void submit({ turnId })}
        title={config?.title}
        locked={locked}
        onManage={() => setPicker(true)}
      >
        {error && (
          <p role="alert" className="border-b px-5 py-2 text-sm text-destructive">
            {t('council.actionError', 'Could not confirm the change. Check the meeting and retry.')}
          </p>
        )}
        <CouncilTimeline
          turns={turns}
          disabled={disabled}
          running={queueing}
          onConfirm={async (summary) => {
            if (!latest || !config || locked) {
              return false
            }
            const targets =
              latest.mentionedParticipantIds.length || latest.references.length
                ? latest.effectiveParticipantIds.map(
                    (id) => config.participants.find((p) => p.id === id)?.handle
                  )
                : []
            if (targets.some((handle) => !handle)) {
              setError(true)
              return false
            }
            const address = targets.map((handle) => `@${handle}`).join(' ')
            return submit({ prompt: address ? `${address}\n${summary}` : summary })
          }}
          onAction={(turnId, action) => {
            if (session) {
              void (action === 'cancel'
                ? perform(() => councilClient.cancel(session.id, turnId))
                : submit({ turnId }))
            }
          }}
        />
        <CouncilComposer
          ref={composer}
          session={config}
          turns={turns}
          disabled={disabled}
          running={queueing}
          followUps={followUps}
          onEditQueued={(item) => {
            if (session && item.revision === session.revision) {
              setDraft({ ...session, ...item.selection })
            }
          }}
          onSubmit={send}
        >
          {config ? (
            <CouncilModelBar config={config} disabled={disabled} onChange={setDraft} />
          ) : draft === null ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="min-w-40 flex-1">
                {t(
                  'council.noLocal',
                  'No local models ready. Open a project or choose a location in Advanced.'
                )}
              </span>
              <CouncilSetupButton />
              <Button variant="outline" size="sm" onClick={() => setPicker(true)}>
                {t('council.advanced', 'Advanced')}
              </Button>
            </div>
          ) : (
            <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoadingSpinner className="size-4" />
              {t('council.finding', 'Finding models on this computer…')}
            </div>
          )}
        </CouncilComposer>
        {picker && (
          <CouncilParticipantPicker
            configuration={config}
            existing={!!session}
            onSave={async (next) => {
              await save(next)
            }}
            onClose={() => setPicker(false)}
          />
        )}
      </CouncilWorkbench>
      {setup.dialog && <CouncilSetupDialog councilId={session?.id} />}
    </CouncilSetupContext.Provider>
  )
}

export default function CouncilPage() {
  const t = useTranslate()
  const key = useAppStoreKey('activeCouncilKey')
  const session = useAppStoreEntry('councilsByKey', key)
  const loading = useAppStoreKey('councilLoading')
  const error = useAppStoreKey('councilError')
  const [reload, setReload] = useState(0)
  const [initialized, setInitialized] = useState(false)
  const restoreHistory = useEffectEvent((list: CouncilSession[]) => {
    appStoreActions.setCouncilList(list)
    // A history refresh must not replace the question being typed in a new meeting.
    if (!key) {
      appStoreActions.selectCouncil(null)
    }
    setInitialized(true)
  })
  useEffect(() => {
    let active = true
    appStoreActions.setCouncilLoading(true)
    void councilClient
      .list()
      .then((list) => {
        if (active) {
          restoreHistory(list)
        }
      })
      .catch(() => {
        if (active) {
          appStoreActions.setCouncilError('history')
        }
      })
    return () => {
      active = false
    }
  }, [reload])
  return (
    <main className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b px-5 py-2 text-sm"
        >
          {error === 'connection'
            ? t('council.disconnected', 'Connection lost. Reconnecting…')
            : t('council.historyError', 'Could not load meetings.')}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setInitialized(false)
              setReload((n) => n + 1)
            }}
          >
            {t('council.retry', 'Retry')}
          </Button>
        </div>
      )}
      <Meeting
        connected={initialized}
        session={session}
        loading={loading || !!error || !initialized}
        onNew={() => {
          appStoreActions.selectCouncil(null)
        }}
      />
    </main>
  )
}
