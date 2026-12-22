import { useMeetingSetup } from './use-council-setup'
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { councilAgentName, councilAgentHandle } from './council-participant-label'
import { councilModelIdentity } from './council-model-selection'
import {
  COUNCIL_ROLE_PRESETS,
  type CouncilParticipant
} from '../../../../shared/council/council-types'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { hostRouteForAuthority } from '@/runtime/rpc/targets/runtime-client-target'
import {
  discoverCouncilHost,
  councilAgentOptions,
  type CouncilHostCatalog
} from '@/runtime/council/council-host-discovery'
import {
  CouncilSelect,
  participantHost,
  useCouncilHosts,
  useCouncilRoles,
  useParticipantLocation
} from './CouncilSelect'

export function CouncilParticipantRow({
  participant: p,
  expanded,
  onToggle,
  onRemove,
  onChange,
  onReady
}: {
  participant: CouncilParticipant
  expanded: boolean
  onToggle: () => void
  onRemove?: () => void
  onChange: (change: Partial<CouncilParticipant>) => void
  onReady: (id: string, ready: boolean) => void
}) {
  const t = useTranslate()
  const roles = useCouncilRoles()
  const hosts = useCouncilHosts()
  const location = useParticipantLocation()
  const { defaultWorkspace } = useMeetingSetup()
  const activeWorkspace = useAppStoreKey('activeWorktreeId')
  const [catalog, setCatalog] = useState<CouncilHostCatalog | null>()
  const [models, setModels] = useState<AgentSessionModelOption[] | null>()
  const [reload, setReload] = useState(0)
  const host = participantHost(p)
  const workspaceId = p.workspace.id
  const workspace = catalog?.workspaces.find((w) => w.id === workspaceId)
  const available = !!workspace && catalog?.agents.includes(p.agent)
  const ready = !!(
    available &&
    models &&
    (!p.model || !models.length || models.some((m) => m.id === p.model))
  )
  useEffect(() => onReady(p.id, ready), [onReady, p.id, ready])
  useEffect(() => {
    const controller = new AbortController()
    setCatalog(undefined)
    void discoverCouncilHost(hostRouteForAuthority(p.workspace.authority).target, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setCatalog(value)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalog(null)
        }
      })
    return () => controller.abort()
  }, [p.workspace.authority, reload])
  useEffect(() => {
    if (!catalog || workspaceId || !catalog.workspaces.length) {
      return
    }
    const desired = host === 'local' ? (defaultWorkspace?.id ?? activeWorkspace) : undefined
    const first = catalog.workspaces.find((w) => w.id === desired) ?? catalog.workspaces[0]
    onChange({
      workspace: { ...p.workspace, id: first.id },
      workspaceKind: first.kind,
      workspaceLabel: first.label
    })
  }, [catalog, workspaceId, p.workspace, activeWorkspace, defaultWorkspace?.id, host, onChange])
  useEffect(() => {
    const controller = new AbortController()
    setModels(undefined)
    if (available) {
      void councilAgentOptions(
        hostRouteForAuthority(p.workspace.authority).target,
        workspaceId,
        p.agent,
        controller.signal
      )
        .then((result) => {
          if (!controller.signal.aborted) {
            setModels(result)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setModels(null)
          }
        })
    }
    return () => controller.abort()
  }, [p.workspace.authority, workspaceId, p.agent, available, reload])
  const model = models?.find((m) => m.id === p.model)
  const efforts = model?.chatEfforts ?? model?.efforts ?? []
  const unavailable =
    catalog === null || !!(catalog && (!available || (models !== undefined && !ready)))
  const status =
    catalog === null
      ? t('council.hostUnavailable', 'Host unavailable')
      : catalog && !catalog.workspaces.length
        ? t('council.noWorkspaces', 'No eligible workspaces')
        : unavailable
          ? t('council.unavailable', 'Unavailable')
          : ready
            ? t('council.configured', 'Configured')
            : t('council.checking', 'Checking…')
  function selectModel(next?: AgentSessionModelOption) {
    const selection = { model: next?.id, effort: undefined }
    if (p.agent !== 'codebuddy') {
      return selection
    }
    const generated = model && p.handle === councilModelIdentity(p, model, false).handle
    const identity = next
      ? councilModelIdentity(p, next, !generated)
      : {
          displayName: councilAgentName(p.agent),
          handle: generated ? councilAgentHandle(p.agent) : p.handle
        }
    return { ...selection, ...identity }
  }
  const defaultOption = { id: '__default__', label: t('council.default', 'Agent default') }
  const fields = {
    host: t('council.environment', 'Environment'),
    workspace: t('council.workspace', 'Workspace'),
    agent: t('council.agent', 'Agent'),
    model: t('council.model', 'Model'),
    effort: t('council.effort', 'Effort'),
    role: t('council.role', 'Role')
  }
  return (
    <section className="border-b py-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? (
            <ChevronDown className="size-4 shrink-0" />
          ) : (
            <ChevronRight className="size-4 shrink-0" />
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">@{p.handle}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {roles[p.role.preset]} · {location(p)}
            </span>
          </span>
        </button>
        <Badge variant={unavailable ? 'outline' : 'secondary'}>{status}</Badge>
        <Switch
          checked={p.enabled}
          onCheckedChange={(enabled) => onChange({ enabled })}
          aria-label={t('council.enable', 'Include participant')}
        />
        {onRemove && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t('council.remove', 'Remove participant')}
            onClick={onRemove}
          >
            <X />
          </Button>
        )}
      </div>
      {expanded && (
        <div className="mt-4 grid min-w-0 gap-3 text-xs">
          <div className="grid min-w-0 gap-1.5">
            {fields.host}
            <CouncilSelect
              label={fields.host}
              value={host}
              items={hosts}
              onChange={(id) =>
                onChange({
                  workspace: {
                    id: '',
                    authority: {
                      at: 'local',
                      endpoint:
                        id === 'local'
                          ? { kind: 'self' }
                          : { kind: 'environment', environmentId: id.slice(8) }
                    }
                  },
                  workspaceLabel: undefined,
                  ...selectModel()
                })
              }
            />
          </div>
          <div className="grid min-w-0 gap-1.5">
            {fields.workspace}
            <CouncilSelect
              label={fields.workspace}
              value={workspaceId}
              items={
                catalog?.workspaces.map((w) => ({
                  id: w.id,
                  label: `${w.label} · ${w.kind === 'folder' ? t('council.folder', 'Folder') : t('council.worktree', 'Worktree')}`
                })) ?? []
              }
              onChange={(id) => {
                const next = catalog?.workspaces.find((w) => w.id === id)
                if (next) {
                  onChange({
                    workspace: { ...p.workspace, id },
                    workspaceLabel: next.label,
                    workspaceKind: next.kind,
                    ...selectModel()
                  })
                }
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid min-w-0 gap-1.5">
              {fields.agent}
              <CouncilSelect
                label={fields.agent}
                value={p.agent}
                items={catalog?.agents.map((id) => ({ id, label: councilAgentName(id) })) ?? []}
                onChange={(agent) =>
                  onChange({
                    agent,
                    displayName: councilAgentName(agent),
                    handle: councilAgentHandle(agent),
                    model: undefined,
                    effort: undefined
                  })
                }
              />
            </div>
            <label className="grid min-w-0 gap-1.5">
              {t('council.handle', 'Mention handle')}
              <Input
                value={p.handle}
                maxLength={100}
                onChange={(e) => onChange({ handle: e.target.value })}
              />
            </label>
          </div>
          {unavailable && (
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              {status}
              <Button variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
                {t('council.retry', 'Retry')}
              </Button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="grid min-w-0 gap-1.5">
              {fields.model}
              <CouncilSelect
                label={fields.model}
                disabled={!models}
                value={p.model ?? defaultOption.id}
                items={[
                  defaultOption,
                  ...(models ?? []),
                  ...(p.model && !model ? [{ id: p.model, label: p.model }] : [])
                ]}
                onChange={(id) => onChange(selectModel(models?.find((row) => row.id === id)))}
              />
            </div>
            <div className="grid min-w-0 gap-1.5">
              {fields.effort}
              <CouncilSelect
                label={fields.effort}
                disabled={!efforts.length}
                value={p.effort ?? defaultOption.id}
                items={[defaultOption, ...efforts.map((e) => ({ id: e.value, label: e.label }))]}
                onChange={(id) => onChange({ effort: id === defaultOption.id ? undefined : id })}
              />
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            {fields.role}
            <CouncilSelect
              label={fields.role}
              value={p.role.preset}
              items={COUNCIL_ROLE_PRESETS.map((r) => ({ id: r.id, label: roles[r.id] }))}
              onChange={(id) => {
                const role = COUNCIL_ROLE_PRESETS.find((r) => r.id === id)
                if (role) {
                  onChange({ role: { preset: role.id, instruction: p.role.instruction } })
                }
              }}
            />
          </div>
          <label className="grid min-w-0 gap-1.5">
            {t('council.instructions', 'Role instructions')}
            <Textarea
              rows={2}
              maxLength={6000}
              value={p.role.instruction}
              placeholder={t('council.override', 'Optional override for this role')}
              onChange={(e) => onChange({ role: { ...p.role, instruction: e.target.value } })}
            />
          </label>
        </div>
      )}
    </section>
  )
}
