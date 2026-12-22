import { CouncilSetupJump } from './CouncilSetupJump'
import { useEffect, useState } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { councilAgentOptions } from '@/runtime/council/council-host-discovery'
import { hostRouteForAuthority } from '@/runtime/rpc/targets/runtime-client-target'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { CouncilSelect, useParticipantLocation } from './CouncilSelect'
import { participantLabel } from './council-participant-label'
import {
  councilEfforts,
  multiModelProvider,
  toggleCouncilModel,
  withCouncilParticipants
} from './council-model-selection'

const DEFAULT = '__default__'
type Props = {
  config: CouncilConfiguration
  group: CouncilParticipant[]
  disabled: boolean
  onChange: (value: CouncilConfiguration) => void
}

export function CouncilModelPopover({ config, group, disabled, onChange }: Props) {
  const t = useTranslate()
  const location = useParticipantLocation()
  const [open, setOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [models, setModels] = useState<AgentSessionModelOption[] | null>()
  const base = group[0]
  const { agent, workspace } = base
  const multi = multiModelProvider(agent)
  const enabled = group.filter((p) => p.enabled)
  const active = enabled.length > 0
  const provider = multi?.label ?? participantLabel(config.participants, base.id)
  const label = multi
    ? t('council.multiModels', '{{provider}} · Multi-select', { provider })
    : provider
  const selected = enabled[0] ?? base
  const modelLabel = models?.find((m) => m.id === selected.model)?.label
  const details =
    multi && selected.model && selected.displayName !== provider
      ? selected.displayName.replace(`${provider} · `, '')
      : (modelLabel ?? selected.model)
  const summary =
    enabled.length > 1
      ? `${provider} (${enabled.length})`
      : [provider, details, selected.effort].filter(Boolean).join(' · ')
  const modelDefault = { id: DEFAULT, label: t('council.default', 'Agent default') }
  const effortDefault = { id: DEFAULT, label: t('council.autoEffort', 'Auto') }
  const enabledCount = config.participants.filter((p) => p.enabled).length
  const currentModel =
    models?.find((m) => m.id === base.model) ??
    (!base.model ? models?.find((m) => m.isDefault) : undefined)

  useEffect(() => {
    if (!open) {
      return
    }
    const controller = new AbortController()
    setModels(undefined)
    void councilAgentOptions(
      hostRouteForAuthority(workspace.authority).target,
      workspace.id,
      agent,
      controller.signal
    )
      .catch(() => null)
      .then((value) => {
        if (!controller.signal.aborted) {
          setModels(value)
        }
      })
    return () => controller.abort()
  }, [open, reload, workspace, agent])

  function update(id: string, patch: Partial<CouncilParticipant>) {
    onChange(
      withCouncilParticipants(
        config,
        config.participants.map((p) => (p.id === id ? { ...p, ...patch } : p))
      )
    )
  }
  function effort(p: CouncilParticipant | undefined, model: AgentSessionModelOption | undefined) {
    const items = councilEfforts(model, agent === 'antigravity')
    return (
      <CouncilSelect
        label={t('council.modelEffort', 'Effort for {{model}}', {
          model: model?.label ?? provider
        })}
        disabled={!p || !items.length}
        value={p?.effort ?? DEFAULT}
        items={[effortDefault, ...items]}
        onChange={(value) => {
          if (p) {
            update(p.id, { effort: value === DEFAULT ? undefined : value })
          }
        }}
      />
    )
  }
  const status = active ? <Check /> : <Plus />
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex min-w-0 max-w-full items-center">
        {!multi && (
          <Button
            size="pill"
            variant={active ? 'secondary-pill' : 'ghost-muted'}
            aria-pressed={active}
            className="max-w-full min-w-0"
            title={`${summary} · ${location(base)}`}
            disabled={disabled}
            aria-disabled={disabled || (active && enabledCount === 1)}
            onClick={() => update(base.id, { enabled: !active })}
          >
            {status}
            <span className="max-w-52 truncate">{summary}</span>
          </Button>
        )}
        <PopoverTrigger asChild>
          <Button
            variant={multi && active ? 'secondary-pill' : 'ghost-muted'}
            size={multi ? 'pill' : 'icon-xs-round'}
            disabled={disabled}
            aria-label={t('council.chooseModel', 'Choose model for {{name}}', { name: provider })}
            title={`${summary} · ${location(base)}`}
            className="max-w-full"
          >
            {multi && (
              <>
                {status}
                <span className="max-w-52 truncate">{summary}</span>
              </>
            )}
            <ChevronDown />
          </Button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="start"
        side="top"
        wheelScroll
        className="w-96 max-w-[calc(100vw-2rem)]"
      >
        <div className="scrollbar-sleek max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-3">
          <h3 className="text-sm font-semibold">{label}</h3>
          <p className="mb-3 truncate text-xs text-muted-foreground">{location(base)}</p>
          {multi &&
            group
              .filter((p) => {
                if (!p.model) {
                  return p.enabled || !models?.length || agent !== 'codebuddy'
                }
                return models !== undefined && !models?.some((m) => m.id === p.model)
              })
              .map((p) => (
                <label key={p.id} className="flex items-center gap-2 py-1 text-sm">
                  <Checkbox
                    checked={p.enabled}
                    disabled={p.enabled && enabledCount === 1}
                    onCheckedChange={(value) => update(p.id, { enabled: value === true })}
                  />
                  {p.model ?? modelDefault.label}
                </label>
              ))}
          {models === undefined ? (
            <LoadingSpinner className="size-4" />
          ) : !models?.length ? (
            <div className="space-y-2 text-xs text-muted-foreground">
              <p>{t('council.noModels', 'No models available right now.')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="xs" variant="outline" onClick={() => setReload((n) => n + 1)}>
                  {t('council.retry', 'Retry')}
                </Button>
                <CouncilSetupJump participant={base} onOpen={() => setOpen(false)} />
              </div>
            </div>
          ) : multi ? (
            <div className="scrollbar-sleek max-h-72 space-y-1 overflow-y-auto px-1">
              {models.map((model) => {
                const p = group.find((person) => person.model === model.id)
                const limit =
                  !p && config.participants.length >= 32 && !group.some((person) => !person.model)
                return (
                  <div key={model.id} className="flex min-w-0 items-center gap-2 py-1">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                      <Checkbox
                        checked={p?.enabled ?? false}
                        disabled={limit || (p?.enabled && enabledCount === 1)}
                        onCheckedChange={() =>
                          onChange(
                            toggleCouncilModel(config, group, model, createNonSecureContextUuid)
                          )
                        }
                      />
                      <span className="truncate" title={model.label}>
                        {model.label}
                      </span>
                    </label>
                    <div className="w-28 shrink-0">{effort(p, model)}</div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="grid gap-3 text-xs">
              <div className="grid gap-1.5">
                {t('council.model', 'Model')}
                <CouncilSelect
                  label={t('council.model', 'Model')}
                  value={base.model ?? DEFAULT}
                  items={[
                    modelDefault,
                    ...models,
                    ...(base.model && !currentModel ? [{ id: base.model, label: base.model }] : [])
                  ]}
                  onChange={(value) =>
                    update(base.id, {
                      model: value === DEFAULT ? undefined : value,
                      effort: undefined,
                      enabled: true
                    })
                  }
                />
              </div>
              <div className="grid gap-1.5">
                {t('council.effort', 'Effort')}
                {effort(base, currentModel)}
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
