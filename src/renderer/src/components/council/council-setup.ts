import type { AgentSessionAgentAvailability } from '../../../../shared/agent-session/agent-discovery/agent-session-agent-availability'
import type { AgentSessionUnavailable } from '../../../../shared/agent-session/failures/agent-session-availability'
import {
  agentSessionInstallCommand,
  agentSessionSetupFor,
  agentSessionSignInCommand
} from '../../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { councilAgentName } from './council-participant-label'

export const councilProviders = [
  'codex',
  'antigravity',
  'dsh',
  'claude',
  'gemini',
  'codebuddy'
] as const
export type CouncilProvider = (typeof councilProviders)[number]
export type SetupStatus = 'installed' | 'needs-login' | 'not-installed' | 'checking' | 'unknown'

export function councilSetupAction(status: SetupStatus, installed: boolean) {
  if (status === 'not-installed') {
    return 'install'
  }
  return status === 'needs-login' || status === 'installed' || installed ? 'login' : null
}

export function councilProviderName(agent: string) {
  return agent === 'dsh' ? 'DeepSeek' : councilAgentName(agent)
}

export function councilSetupStatus(input: {
  availability?: AgentSessionAgentAvailability
  installed?: boolean
  supported?: boolean
  unavailable?: AgentSessionUnavailable
  checking?: boolean
}): SetupStatus {
  const { availability, installed, supported, unavailable, checking } = input
  if (availability?.state === 'refused' || unavailable?.reason === 'agentCommandNotRunnable') {
    return 'unknown'
  }
  if (unavailable?.reason === 'notSignedIn') {
    return 'needs-login'
  }
  // A Windows host's program may differ from the one in the project's WSL runtime.
  const program = availability?.chatProgram
  if (
    unavailable?.reason === 'cliMissing' ||
    installed === false ||
    (installed === undefined && (program === 'missing' || program === 'installable'))
  ) {
    return 'not-installed'
  }
  if (checking) {
    return 'checking'
  }
  if (supported === false) {
    return 'unknown'
  }
  if (
    installed ||
    program === 'available' ||
    (installed === undefined && availability?.state === 'available')
  ) {
    return 'installed'
  }
  return 'unknown'
}

export function councilSetupCommands(
  agent: CouncilProvider,
  options: Parameters<typeof agentSessionSignInCommand>[1]
) {
  const entry = agentSessionSetupFor(agent)
  const install = entry && 'installCommand' in entry ? entry.installCommand : undefined
  const requiresNode = install?.startsWith('npm install -g ') ?? false
  const windows = options.platform === 'win32'
  const login = agentSessionSignInCommand(agent, options)
  return {
    requiresNode,
    installCommand:
      windows && requiresNode && install
        ? install.replace(/^npm /, 'npm.cmd ')
        : agentSessionInstallCommand(agent, options.platform),
    loginCommand:
      windows && login ? login.replace(/^(codebuddy|dsh|gemini)(?= |$)/, '$1.cmd') : login,
    slashCommand: entry && 'slashCommand' in entry ? entry.slashCommand : undefined
  }
}
