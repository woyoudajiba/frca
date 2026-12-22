import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type {
  CouncilParticipant,
  CouncilRolePresetId
} from '../../../../shared/council/council-types'

export function CouncilSelect({
  label,
  value,
  items,
  disabled,
  onChange
}: {
  label: string
  value: string
  items: readonly { id: string; label: string; disabled?: boolean }[]
  disabled?: boolean
  onChange: (id: string) => void
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled || !items.length}>
      <SelectTrigger size="sm" className="w-full min-w-0" aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem value={item.id} key={item.id} disabled={item.disabled}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function useCouncilRoles(): Record<CouncilRolePresetId, string> {
  const t = useTranslate()
  return {
    architect: t('council.architect', 'Architect'),
    engineer: t('council.engineer', 'Engineer'),
    product: t('council.product', 'Product designer'),
    'risk-reviewer': t('council.risk', 'Risk reviewer'),
    'devil-advocate': t('council.critic', 'Challenger'),
    synthesizer: t('council.synthesizer', 'Synthesizer'),
    custom: t('council.custom', 'Custom')
  }
}

export function useCouncilHosts() {
  const t = useTranslate()
  const environments = useAppStoreKey('runtimeEnvironments')
  return [
    { id: 'local', label: t('council.local', 'This computer') },
    ...environments.map((env) => ({ id: `runtime:${env.id}`, label: env.name }))
  ]
}

export function participantHost(p: CouncilParticipant): string {
  const { endpoint } = p.workspace.authority
  return endpoint.kind === 'environment' ? `runtime:${endpoint.environmentId}` : 'local'
}

export function useParticipantLocation() {
  const hosts = useCouncilHosts()
  return (p: CouncilParticipant) =>
    [
      hosts.find((h) => h.id === participantHost(p))?.label ?? participantHost(p),
      p.workspaceLabel || p.workspace.id
    ]
      .filter(Boolean)
      .join(' · ')
}
