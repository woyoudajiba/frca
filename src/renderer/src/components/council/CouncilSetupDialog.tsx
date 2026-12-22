import { useRef } from 'react'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { revealFloatingWorkspacePanel } from '@/components/floating-terminal/workspace/floating-workspace-panel-reveal'
import { activeManagedSignInAccountId } from '@/components/native-chat/host-access/native-chat-sign-in-account'
import { cn } from '@/lib/class-names'
import { CouncilDiagnosticsBar } from './CouncilDiagnosticsBar'
import { Check, Copy, Download, ExternalLink, LogIn, RefreshCw, ScanLine } from 'lucide-react'
import { toast } from 'sonner'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useNativeChatHostCommandTerminal } from '@/components/native-chat/host-access/native-chat-host-command-terminal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { readLocalGitBashAvailability } from '@/runtime/hosts/capabilities/local-git-bash-availability'
import {
  getGlobalWindowsExecutionRuntimeContext,
  getLocalProjectExecutionRuntimeContext
} from '@/runtime/hosts/preflight/local-preflight-context'
import { resolveStructuredAgentSessionOwner } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { worktreeUsesWslPath } from '@/store/terminals/tabs/creation/terminal-workspace-routing'
import { agentSessionSignInEnv } from '../../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { lastVerifiedRuntimeStatus } from '../../../../shared/remote-runtime/host-status/runtime-host-status'
import {
  isWslShellName,
  resolveLocalWindowsTerminalShellOverrideForTab
} from '../../../../shared/shell/launch/local-windows-terminal-runtime'
import { resolveHostAgentStartupShell } from '../../../../shared/shell/launch/windows-terminal-shell'
import { CouncilSelect, useParticipantLocation } from './CouncilSelect'
import {
  councilProviderName,
  councilSetupCommands,
  type CouncilProvider,
  type SetupStatus
} from './council-setup'
import { useMeetingSetup } from './use-council-setup'
import { useCouncilCopy } from './use-council-copy'

export function CouncilSetupButton() {
  const t = useTranslate()
  const { needsSetup, setDialog } = useMeetingSetup()
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => setDialog('all')}
      title={t('council.setup', 'Model setup')}
    >
      <ScanLine />
      <span className="sr-only @md:not-sr-only">{t('council.setup', 'Model setup')}</span>
      {needsSetup.length > 0 && <Badge variant="compactOutline">{needsSetup.length}</Badge>}
    </Button>
  )
}

function useSetupShell() {
  const { target, workspace, platform } = useMeetingSetup()
  const remote = target.kind === 'environment'
  const status = useRuntimeHostStatusViewSelector(runtimeTargetEnvironmentId(target), (entry) =>
    lastVerifiedRuntimeStatus(entry)
  )
  const windowsShell = useAppStoreFields(
    [
      'activeRepoId',
      'activeWorktreeId',
      'projects',
      'repos',
      'settings',
      'folderWorkspaces',
      'projectGroups',
      'worktreesByRepo'
    ],
    (state) => {
      if (platform !== 'win32') {
        return undefined
      }
      const isWslWorktree = !!workspace && worktreeUsesWslPath(state, workspace.id)
      if (remote) {
        return isWslWorktree ? 'wsl.exe' : status?.terminalWindowsShell
      }
      return resolveLocalWindowsTerminalShellOverrideForTab({
        defaultWindowsShell: state.settings?.terminalWindowsShell,
        explicitShellOverride: undefined,
        isWslWorktree,
        projectRuntime: workspace
          ? getLocalProjectExecutionRuntimeContext(state, workspace.id)
          : getGlobalWindowsExecutionRuntimeContext(state)
      })
    }
  )
  const destination = isWslShellName(windowsShell ?? undefined) ? 'linux' : platform
  const shell =
    resolveHostAgentStartupShell({
      platform: destination,
      isRemote: remote,
      hostTerminalWindowsShell: windowsShell,
      gitBashAvailable: remote ? status?.gitBashAvailable : readLocalGitBashAvailability()
    }) ?? (destination === 'win32' ? null : 'posix')
  return { remote, platform: destination ?? undefined, shell }
}

export function CouncilSetupDialog({ councilId }: { councilId?: string }) {
  const t = useTranslate()
  const setup = useMeetingSetup()
  const { target, host, workspace, rows, dialog, setDialog, location, locations } = setup
  const copy = useCouncilCopy()
  const label = useParticipantLocation()
  const options = useSetupShell()
  const focusedRow = useRef<HTMLElement>(null)
  const floating =
    !location &&
    !workspace &&
    !!setup.inventory &&
    target.kind === 'local' &&
    !isWebClientLocation()
  const worktreeId = workspace?.id ?? (floating ? FLOATING_TERMINAL_WORKTREE_ID : null)
  const managedCodex = useAppStoreKey(
    'settings',
    (settings) =>
      !!activeManagedSignInAccountId(settings, { agent: 'codex', account: 'managed', target })
  )
  const managedClaude = useAppStoreKey(
    'settings',
    (settings) =>
      !!activeManagedSignInAccountId(settings, { agent: 'claude', account: 'managed', target })
  )
  const terminal = useNativeChatHostCommandTerminal({ target, worktreeId })
  const close = () => setDialog(null)
  const statuses: Record<SetupStatus, string> = {
    installed: t('council.installed', 'Installed'),
    'not-installed': t('council.notInstalled', 'Not installed'),
    'needs-login': t('council.needsLogin', 'Sign-in needed'),
    checking: t('council.checking', 'Checking…'),
    unknown: t('council.unconfirmed', 'Unconfirmed')
  }
  const checking = rows.some((row) => row.status === 'checking')
  function signIn(agent: CouncilProvider) {
    close()
    appStoreActions.openSettingsTarget({
      pane: 'accounts',
      repoId: null,
      sectionId: `accounts-${agent}`,
      hostScope: target,
      intent: 'native-accounts'
    })
    appStoreActions.openSettingsPage()
  }
  async function run(agent: CouncilProvider, command: string, login: boolean) {
    if (!terminal || !worktreeId || terminal.opening) {
      return
    }
    const state = useAppStore.getState()
    const opened =
      resolveStructuredAgentSessionOwner(state, worktreeId) === host &&
      (floating
        ? revealFloatingWorkspacePanel(state, {
            openForWindow: appStoreActions.openFloatingWorkspaceForWindow
          })
        : activateAndRevealWorkspace(worktreeId, {
            executionHostId: host,
            providesInitialSurface: true
          }))
    if (!opened) {
      toast.error(
        t(
          'council.setupUnavailable',
          'Could not open this workspace. Copy the command to its terminal.'
        )
      )
      return
    }
    close()
    if (
      !(await terminal.open(command, login ? async () => agentSessionSignInEnv(agent) : undefined))
    ) {
      toast.error(
        t(
          'council.setupUnavailable',
          'Could not open this workspace. Copy the command to its terminal.'
        )
      )
    }
  }
  const ordered = [...rows].sort((a, b) => Number(b.agent === dialog) - Number(a.agent === dialog))
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent
        surface="security"
        size="list"
        showCloseButton
        scrollable
        onOpenAutoFocus={(event) => {
          if (focusedRow.current) {
            event.preventDefault()
            focusedRow.current.focus({ preventScroll: true })
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('council.setup', 'Model setup')}</DialogTitle>
          <DialogDescription>
            {terminal
              ? t(
                  'council.setupHint',
                  'Review the commands below. Each one opens in a new terminal when you run it.'
                )
              : t(
                  'council.setupCopyHint',
                  'Open a project to run commands here, or copy a command to your terminal.'
                )}{' '}
            {t(
              'council.signInHint',
              'An installed model may still need a one-time sign-in. Follow the instructions in the terminal.'
            )}
          </DialogDescription>
        </DialogHeader>
        {!setup.pinnedLocation && location && locations.length > 1 ? (
          <CouncilSelect
            label={t('council.workspace', 'Workspace')}
            value={location.id}
            items={locations.map((p) => ({ id: p.id, label: label(p) }))}
            onChange={setup.select}
          />
        ) : (
          <div className="truncate text-xs text-muted-foreground">
            {location
              ? label(location)
              : [t('council.local', 'This computer'), workspace?.label].filter(Boolean).join(' · ')}
          </div>
        )}
        <div className="divide-y border-y" aria-live="polite">
          {ordered.map(({ agent, status, account, action }) => {
            const focused = dialog === agent
            const login = action === 'login'
            const install = action === 'install'
            const managed =
              account !== 'system' &&
              ((agent === 'codex' && managedCodex) || (agent === 'claude' && managedClaude))
            const { installCommand, loginCommand, slashCommand, requiresNode } =
              councilSetupCommands(agent, { ...options, account })
            const command = install ? installCommand : login && !managed ? loginCommand : null
            const homepage =
              install && !command
                ? getAgentCatalog().find((entry) => entry.id === agent)?.homepageUrl
                : undefined
            const note =
              login && slashCommand
                ? t(
                    'council.setupSlash',
                    'When the terminal opens, enter {{command}} to sign in.',
                    {
                      command: slashCommand
                    }
                  )
                : requiresNode && install
                  ? t('council.setupNode', 'Requires Node.js and npm.')
                  : agent === 'codex'
                    ? t(
                        'council.setupCodex',
                        'Orca reuses the Codex desktop app’s CLI when available.'
                      )
                    : null
            return (
              <section
                key={agent}
                ref={focused ? focusedRow : undefined}
                tabIndex={focused ? -1 : undefined}
                aria-label={councilProviderName(agent)}
                data-current={focused || undefined}
                className={cn(
                  'flex min-w-0 flex-col gap-1.5 px-2 py-3',
                  focused &&
                    'rounded-md bg-accent text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring'
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <AgentIcon agent={agent} size={16} />
                  <span className="text-sm font-medium">{councilProviderName(agent)}</span>
                  <Badge variant={status === 'installed' ? 'compactMuted' : 'compactOutline'}>
                    {status === 'installed' && <Check />}
                    {statuses[status]}
                  </Badge>
                  <div className="ml-auto flex flex-wrap items-center gap-1">
                    {command && (
                      <Button size="xs" variant="ghost" onClick={() => void copy(command)}>
                        <Copy />
                        {t('council.copyCommand', 'Copy command')}
                      </Button>
                    )}
                    {command && terminal && (
                      <Button
                        size="xs"
                        variant={status === 'installed' ? 'ghost' : 'outline'}
                        disabled={terminal.opening}
                        onClick={() => void run(agent, command, login)}
                      >
                        {login ? <LogIn /> : <Download />}
                        {login ? t('council.signIn', 'Sign in') : t('council.install', 'Install')}
                      </Button>
                    )}
                    {!command && login && (
                      <Button size="xs" variant="outline" onClick={() => signIn(agent)}>
                        <LogIn />
                        {t('council.signIn', 'Sign in')}
                      </Button>
                    )}
                    {homepage && (
                      <Button asChild size="xs" variant="outline">
                        <a
                          href={homepage}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={openAppHttpLinkFromAnchor}
                        >
                          {t('council.setupGuide', 'Install guide')}
                          <ExternalLink />
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
                {note && <p className="text-xs text-muted-foreground">{note}</p>}
                {agent === 'gemini' && (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'council.geminiTip',
                      'You can also select multiple Gemini models in Antigravity.'
                    )}
                  </p>
                )}
                {command && (
                  <code
                    dir="ltr"
                    className="scrollbar-sleek max-h-24 overflow-auto select-text rounded-md bg-muted px-2 py-1.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere"
                  >
                    {command}
                  </code>
                )}
              </section>
            )
          })}
        </div>
        <CouncilDiagnosticsBar councilId={councilId} statuses={statuses} />
        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void setup.refresh()}
            disabled={checking}
          >
            <RefreshCw />
            {t('council.recheck', 'Check again')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
