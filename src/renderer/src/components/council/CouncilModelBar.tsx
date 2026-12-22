import { Download, LogIn, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ensureUniqueParticipantHandles } from '../../../../shared/council/council-participant-identity'
import { useMeetingSetup } from './use-council-setup'
import { quickParticipant } from './council-quick-meeting'
import { councilProviderName, councilSetupCommands } from './council-setup'
import { CouncilSetupButton } from './CouncilSetupDialog'
import { CouncilModelPopover } from './CouncilModelPopover'
import { councilModelGroups, withCouncilParticipants } from './council-model-selection'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import { participantLabel } from './council-participant-label'
import { CouncilSelect, participantHost } from './CouncilSelect'

export function CouncilModelBar({
  config,
  disabled,
  onChange
}: {
  config: CouncilConfiguration
  disabled: boolean
  onChange: (config: CouncilConfiguration) => void
}) {
  const t = useTranslate()
  const { participants, synthesizerId } = config
  const enabled = participants.filter((p) => p.enabled)
  const setup = useMeetingSetup()
  const { workspace, host, location, needsSetup, rows } = setup
  const here = participants.filter(
    (p) => participantHost(p) === host && p.workspace.id === workspace?.id
  )
  const absent = rows.filter((row) => !here.some((p) => p.agent === row.agent))
  function offer(row: (typeof rows)[number]) {
    const login = row.status === 'needs-login'
    const add = row.status === 'installed'
    const name = councilProviderName(row.agent)
    const install = councilSetupCommands(row.agent, {
      platform: setup.platform ?? undefined,
      remote: setup.target.kind === 'environment'
    }).installCommand
    return (
      <Button
        key={row.agent}
        size="pill"
        variant="ghost-muted"
        disabled={disabled || (add && participants.length >= 32)}
        onClick={() => {
          if (add && workspace && (location || host === 'local')) {
            const extra = {
              ...quickParticipant(row.agent, workspace, true),
              ...(location && { workspace: location.workspace })
            }
            onChange(
              withCouncilParticipants(
                config,
                ensureUniqueParticipantHandles([...participants, extra])
              )
            )
          } else {
            setup.setDialog(row.agent)
          }
        }}
      >
        {add ? <Plus /> : login ? <LogIn /> : <Download />}
        <span>{name}</span>
        {!add && (
          <span className="text-muted-foreground">
            {login
              ? t('council.signIn', 'Sign in')
              : install
                ? t('council.installShortcut', 'Install')
                : t('council.setupGuide', 'Install guide')}
          </span>
        )}
      </Button>
    )
  }
  return (
    <>
      {needsSetup.length > 0 &&
        rows.every((row) => row.status !== 'installed' && row.status !== 'checking') &&
        here.length === participants.length &&
        here.every((p) => rows.some((row) => row.agent === p.agent)) && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
          >
            <span>{t('council.setupEmpty', 'Install or sign in to a model to get started.')}</span>
            <CouncilSetupButton />
          </div>
        )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div
          role="group"
          aria-label={t('council.participants', 'Participants')}
          className="scrollbar-sleek flex max-h-24 min-w-0 flex-wrap gap-1.5 overflow-y-auto p-1"
        >
          {councilModelGroups(participants).map((group) => {
            const issue =
              here.includes(group[0]) && needsSetup.find((row) => row.agent === group[0].agent)
            if (issue) {
              const active = group.some((p) => p.enabled)
              return (
                <div key={group[0].id} className="flex items-center">
                  {offer(issue)}
                  {active && enabled.some((p) => !group.includes(p)) && (
                    <Button
                      size="icon-xs-round"
                      variant="ghost-muted"
                      disabled={disabled}
                      aria-label={t('council.disableProvider', 'Disable {{name}}', {
                        name: councilProviderName(issue.agent)
                      })}
                      onClick={() =>
                        onChange(
                          withCouncilParticipants(
                            config,
                            participants.map((p) =>
                              group.includes(p) ? { ...p, enabled: false } : p
                            )
                          )
                        )
                      }
                    >
                      <X />
                    </Button>
                  )}
                </div>
              )
            }
            return (
              <CouncilModelPopover
                key={group[0].id}
                group={group}
                config={config}
                disabled={disabled}
                onChange={onChange}
              />
            )
          })}
          {absent
            .filter((row) => row.status === 'installed' || needsSetup.includes(row))
            .map(offer)}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="shrink-0 text-muted-foreground">
            {t('council.summaryBy', 'Summary by')}
          </span>
          <div className="min-w-0 max-w-40">
            <CouncilSelect
              label={t('council.summaryBy', 'Summary by')}
              disabled={disabled || enabled.length < 2}
              value={synthesizerId}
              items={enabled.map((p) => ({
                id: p.id,
                label: participantLabel(participants, p.id)
              }))}
              onChange={(id) => onChange({ ...config, synthesizerId: id })}
            />
          </div>
        </div>
      </div>
    </>
  )
}
